'use strict'
const { crc32, inflateSync } = require('node:zlib')

function check(ok) {
  if (!ok) throw Error('图片格式错误或数据不完整')
}
const signature = Buffer.from('89504e470d0a1a0a', 'hex')
function identify(b) {
  if (b.subarray(0,8).equals(signature)) return 'png'
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'jpg'
  if (b.toString('latin1',0,4) === 'RIFF' && b.toString('latin1',8,12) === 'WEBP') return 'webp'
}

function orientation(tiff) {
  const order = tiff.toString('latin1',0,2)
  check(order === 'II' || order === 'MM')
  const u16 = (order === 'II' ? tiff.readUInt16LE : tiff.readUInt16BE).bind(tiff)
  const u32 = (order === 'II' ? tiff.readUInt32LE : tiff.readUInt32BE).bind(tiff)
  const start = u32(4)
  check(u16(2) === 42 && start >= 8)
  const count = u16(start)
  check(start + 6 + count * 12 <= tiff.length)
  for (let i = 0; i < count; i++) {
    const p = start + 2 + i * 12
    if (u16(p) !== 0x112) continue
    const value = u16(p+8)
    check(u16(p+2) === 3 && u32(p+4) === 1 && value >= 1 && value <= 8)
    // 重建 IFD，避免原有偏移仍指向 GPS 或缩略图。
    const out = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000100000000000000','hex')
    out[28] = value
    return out
  }
}

function jpeg(b) {
  const parts = [b.subarray(0,2)]
  let p = 2, frame = false, scanned = false, rotated = false
  while (p < b.length) {
    const start = p
    check(b[p++] === 255)
    while (b[p] === 255) p++
    const marker = b[p++]
    if (marker === 0xd9) {
      check(scanned)
      return Buffer.concat([...parts,b.subarray(p-2,p)])
    }
    check(marker >= 0xc0 && marker < 0xff && !(marker >= 0xd0 && marker <= 0xd8))
    const size = b.readUInt16BE(p)
    const end = p + size
    check(size >= 2 && end <= b.length)
    const data = b.subarray(p+2,end)
    if (marker === 0xe1 && data.toString('latin1',0,4) === 'Exif') {
      check(data[4] === 0 && data[5] === 0)
      const tag = orientation(data.subarray(6))
      if (tag && !rotated) parts.push(tag)
      rotated ||= !!tag
    } else if (marker < 0xe0 ||
      (marker === 0xe2 && data.toString('latin1',0,12) === 'ICC_PROFILE\0') ||
      (marker === 0xee && data.toString('latin1',0,5) === 'Adobe' && data.length === 12) ||
      (marker === 0xe0 && data.toString('latin1',0,5) === 'JFIF\0' && data.length === 14)) {
      parts.push(b.subarray(start,end))
    }
    p = end
    if (marker < 0xd0 && ![0xc4,0xc8,0xcc].includes(marker)) {
      check(size >= 11 && size === 8 + 3*data[5] && data.readUInt16BE(1) && data.readUInt16BE(3))
      frame = true
    }
    if (marker !== 0xda) continue
    check(frame && size >= 8 && size === 6 + 2*data[0])
    // 渐进 JPEG 可在扫描之间再插入 APP 段。
    while (p < b.length) {
      if (b[p] !== 255) { p++; continue }
      if (b[p+1] !== 0 && !(b[p+1] >= 0xd0 && b[p+1] <= 0xd7)) break
      p += 2
    }
    check(p > end)
    parts.push(b.subarray(end,p))
    scanned = true
  }
  check(false)
}

function checkPixels(header, blocks) {
  const w = header.readUInt32BE(0), h = header.readUInt32BE(4)
  const depth = header[8], color = header[9]
  const channels = [1,0,3,1,2,0,4][color]
  check(channels && [1,2,4,8,16].includes(depth) && (color !== 3 || depth <= 8))
  check((channels === 1 || depth >= 8) && !header[10] && !header[11] && header[12] <= 1)
  // Adam7 的每个子图独立按行填充，每行另有一个过滤器字节。
  const passes = header[12] ? [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],
    [0,2,2,4],[1,0,2,2],[0,1,1,2]] : [[0,0,1,1]]
  const rows = []
  let size = 0
  for (const [x,y,dx,dy] of passes) {
    if (x >= w || y >= h) continue
    const stride = 1 + Math.ceil(Math.ceil((w-x)/dx) * channels * depth / 8)
    size += stride * Math.ceil((h-y)/dy)
    rows.push({stride,end:size})
  }
  // 同步解压限制内存，防止伪造尺寸或压缩炸弹拖垮主进程。
  check(size > 0 && size <= 256*1024*1024)
  const compressed = Buffer.concat(blocks)
  const {buffer,engine} = inflateSync(compressed,{maxOutputLength:size,info:true})
  check(buffer.length === size && engine.bytesWritten === compressed.length)
  let pos = 0
  for (const {stride,end} of rows) for (; pos < end; pos += stride) check(buffer[pos] <= 4)
}

function png(b) {
  const parts = [signature]
  const pixels = []
  for (let p = 8; p < b.length;) {
    const n = b.readUInt32BE(p), end = p + n + 12
    const type = b.toString('latin1',p+4,p+8)
    check(end <= b.length && crc32(b.subarray(p+4,end-4)) === b.readUInt32BE(end-4))
    check(/^[a-zA-Z]{4}$/.test(type) && (p === 8) === (type === 'IHDR'))
    if (type === 'IHDR') check(n === 13 && b.readUInt32BE(p+8) && b.readUInt32BE(p+12))
    if (type === 'IDAT') pixels.push(b.subarray(p+8,end-4))
    if (/^[A-Z]/.test(type)) check(['IHDR','PLTE','IDAT','IEND'].includes(type))
    if (/^(IHDR|PLTE|IDAT|IEND|tRNS|cHRM|gAMA|iCCP|sRGB|sBIT|bKGD|pHYs|acTL|fcTL|fdAT|cICP|mDCV|cLLI)$/.test(type))
      parts.push(b.subarray(p,end))
    if (type === 'IEND') {
      check(n === 0 && pixels.length && end === b.length)
      checkPixels(b.subarray(16,29),pixels)
      return Buffer.concat(parts)
    }
    p = end
  }
  check(false)
}

function webpChunks(b, start, nested = false) {
  const parts = []
  let pixels = false
  for (let p = start; p < b.length;) {
    const type = b.toString('latin1',p,p+4)
    const n = b.readUInt32LE(p+4), end = p+8+n+(n&1)
    check(end <= b.length)
    const data = b.subarray(p+8,p+8+n)
    if (type === 'VP8X') {
      check(p === 12 && n === 10)
      data[0] &= ~0x0c
    }
    if (type === 'VP8L') {
      check(n > 5 && data[0] === 0x2f && !(data[4]&0xe0))
      pixels = true
    }
    if (type === 'VP8 ') {
      check(n > 10 && data.readUIntLE(3,3) === 0x2a019d)
      pixels = true
    }
    if (type === 'ANMF') {
      check(!nested && n >= 16)
      const frame = webpChunks(data,16,true)
      const header = b.subarray(p,p+24)
      header.writeUInt32LE(frame.length+16,4)
      parts.push(header,frame)
      pixels = true
    } else if (['VP8X','VP8L','VP8 ','ALPH','ICCP','ANIM'].includes(type)) {
      if (n&1) b[end-1] = 0
      parts.push(b.subarray(p,end))
    }
    p = end
  }
  check(pixels)
  return Buffer.concat(parts)
}
function stripMetadata(bytes, ext) {
  check(bytes instanceof Uint8Array)
  const b = Buffer.from(bytes)
  check(ext && identify(b) === ext)
  if (ext === 'jpg') return jpeg(b)
  if (ext === 'png') return png(b)
  check(b.readUInt32LE(4) === b.length-8)
  const chunks = webpChunks(b,12)
  b.writeUInt32LE(chunks.length+4,4)
  return Buffer.concat([b.subarray(0,12),chunks])
}
module.exports = { identify, stripMetadata }

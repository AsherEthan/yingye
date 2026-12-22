'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { hash } = require('node:crypto')
const { crc32, deflateSync } = require('node:zlib')
const { createStore } = require('../main/store.cjs')

const hex = s => Buffer.from(s, 'hex')
const sha = b => hash('sha256', b)
const now = () => new Date('2026-12-21T12:34:56Z')
const text = Buffer.from('文案')
function project(id = 'a') {
  return { schemaVersion: 2, id, name: '湖畔', house: '', createdAt: now().toISOString(),
    platforms: ['xhs'], assets: {}, variants: { xhs: { pages: [] } }, records: { xhs: [] } }
}
function pack(files = [{ path: '正文.txt', bytes: text }]) {
  return { outputs: [{ platform: 'xhs', resolved: { pages: [] }, files }], review: { done: 1 } }
}
async function setup(t, options) {
  const base = await fs.mkdtemp(join(tmpdir(), 'studio-'))
  t.after(() => fs.rm(base, { recursive: true, force: true, maxRetries: 4 }))
  const root = join(base, 'data'), exportRoot = join(base, 'out')
  const config = { root, exportRoot, now, ...options }
  const dir = join(root, 'projects', 'a')
  return { s: createStore(config), config, dir, file: join(dir, 'project.json'), exportRoot }
}
test('同毫秒双窗口只允许一个保存，队列在冲突后继续', async t => {
  const { s, config } = await setup(t)
  const p = await s.save(project())
  const opt = { expectedUpdatedAt: p.updatedAt }
  const [a,b] = await Promise.allSettled([s.save({...p,name:'新'},opt),createStore(config).save(p,opt)])
  assert.equal(a.status,'fulfilled')
  assert.equal(b.reason.code,'CONFLICT')
  assert.equal((await s.load('a')).name,'新')
  await s.save(project('b'))
  assert.deepEqual((await s.list()).map(x=>x.id),['a','b'])
})
test('损坏时只读恢复，后续保存保留最后有效备份，两份坏也能列出', async t => {
  const { s,file } = await setup(t)
  const p = await s.save(project())
  await s.save({...p,name:'新版'})
  await fs.writeFile(file,'{')
  const recovered = await s.load('a')
  assert.deepEqual(recovered,{...p,recovered:true})
  assert.equal(await fs.readFile(file,'utf8'),'{')
  assert.ok((await s.list())[0].error)
  await s.save(recovered,{expectedUpdatedAt:p.updatedAt})
  assert.deepEqual(JSON.parse(await fs.readFile(file+'.bak')),p)
  assert.equal((await s.load('a')).recovered,undefined)
  await fs.writeFile(file,JSON.stringify({...p,id:'wrong'}))
  await fs.writeFile(file+'.bak','{}')
  await assert.rejects(s.load('a'))
  await assert.rejects(s.save(p))
  assert.ok((await s.list())[0].error)
})
test('改名遇短暂占用可恢复，持续失败不损坏原稿且清理临时文件', async t => {
  const {s,dir,file} = await setup(t)
  const rename = fs.rename
  let count = 0
  t.mock.method(fs,'rename',async (src,dst)=>{
    if (dst===file && ++count!==3) throw Object.assign(Error('busy'),{code:count===1?'EPERM':'EBUSY'})
    return rename(src,dst)
  })
  const p = await s.save(project())
  await assert.rejects(s.save({...p,name:'失败'}),{code:'EBUSY'})
  assert.deepEqual(await s.load('a'),p)
  assert.ok(count<15)
  assert.deepEqual((await fs.readdir(dir)).filter(n=>n.includes('tmp')),[])
})
test('拒绝错误版本和悬空引用',async t=>{
  const {s}=await setup(t)
  await assert.rejects(s.save({...project(),schemaVersion:1}))
  await assert.rejects(s.save({...project(),variants:{xhs:{pages:[{assetId:'missing'}]}}}))
})
test('路径穿越、设备名、ADS、非法哈希及平台',async t=>{
  const {s}=await setup(t)
  const p=await s.save(project())
  for(const bad of ['..','../b','a\\..\\b','C:\\x','/abs','a:b','CON.txt','nul','LPT1','x.','a ']){
    await assert.rejects(s.save(project(bad)))
    await assert.rejects(s.exportOutputs(p,pack([{path:bad,bytes:text}])),bad)
    await assert.rejects(s.readSnapshot('a',bad))
  }
  await assert.rejects(s.readAsset('a','../x'))
  await assert.rejects(s.save(project('a\\b')))
  const out=await s.exportOutputs(p,pack([{path:'配图/01.png',bytes:png}]))
  assert.equal((await fs.stat(join(out.dir,'小红书','配图','01.png'))).size,out.files[0].bytes)
  const o=pack()
  o.outputs[0].platform='constructor'
  await assert.rejects(s.exportOutputs(p,o))
})
test('保存排队时固定本次版本，不受后续界面编辑影响',async t=>{
  const {s}=await setup(t)
  const p=project()
  const saving=s.save(p)
  p.name='尚未保存'
  assert.equal((await saving).name,'湖畔')
})
test('主文件 fsync 失败时保留已保存版本',async t=>{
  const {s,file,dir}=await setup(t)
  const p=await s.save(project())
  const open=fs.open
  let writes=0
  t.mock.method(fs,'open',async (...args)=>{
    const handle=await open(...args)
    if(args[1]==='wx' && ++writes===2) t.mock.method(handle,'sync',async ()=>{throw Error('sync failed')})
    return handle
  })
  await assert.rejects(s.save({...p,name:'失败'}),/sync failed/)
  assert.deepEqual(JSON.parse(await fs.readFile(file)),p)
  assert.deepEqual((await fs.readdir(dir)).filter(n=>n.endsWith('.tmp')),[])
})
test('目录链接不能将素材写到库外',async t=>{
  const {s,dir,exportRoot}=await setup(t)
  await s.save(project())
  await fs.mkdir(exportRoot)
  await fs.rm(join(dir,'assets'),{recursive:true,force:true})
  await fs.symlink(exportRoot,join(dir,'assets'),'junction')
  await assert.rejects(s.addAsset('a',{bytes:png}))
  assert.deepEqual(await fs.readdir(exportRoot),[])
})
test('按头识别、去重、复制及读取时校验，拒绝超限与未知类型',async t=>{
  const {s,dir}=await setup(t)
  await s.save(project())
  const a=await s.addAsset('a',{name:'a.jpg',bytes:new Uint8Array(png)})
  assert.deepEqual(a,{hash:sha(png),bytes:png.length,ext:'png',existed:false})
  assert.equal((await s.addAsset('a',{bytes:png})).existed,true)
  for(const bytes of [text,Buffer.concat([png,Buffer.alloc(32*1024*1024)])])
    await assert.rejects(s.addAsset('a',{bytes}))
  await s.copyAssets('a','b',[a.hash])
  await fs.writeFile(join(dir,'assets',a.hash+'.png'),text)
  await assert.rejects(s.readAsset('a',a.hash))
  await assert.rejects(s.addAsset('a',{bytes:png}))
  assert.deepEqual(Buffer.from(await s.readAsset('b',a.hash)),png)
})
test('回收站保留素材和快照，恢复后可删除快照',async t=>{
  const {s}=await setup(t)
  const p=await s.save(project())
  const {hash}=await s.addAsset('a',{bytes:png})
  const {snapshotId}=await s.exportOutputs(p,pack())
  await s.trash('a')
  assert.deepEqual(await s.list(),[])
  assert.equal((await s.listTrash())[0].id,'a')
  await assert.rejects(s.save(p))
  await s.restore('a')
  assert.deepEqual(Buffer.from(await s.readAsset('a',hash)),png)
  assert.equal((await s.listSnapshots('a'))[0].snapshotId,snapshotId)
  await s.deleteSnapshot('a',snapshotId)
  assert.deepEqual(await s.listSnapshots('a'),[])
})
test('导出同名不覆盖，快照独立于草稿和成品',async t=>{
  const {s,exportRoot}=await setup(t)
  const p=await s.save(project())
  const a=await s.exportOutputs(p,pack())
  const b=await s.exportOutputs(p,pack())
  assert.notEqual(a.dir,b.dir)
  assert.deepEqual(await fs.readFile(join(a.dir,'小红书','正文.txt')),text)
  assert.deepEqual(a.files,[{platform:'xhs',path:'正文.txt',sha256:sha(text),bytes:text.length}])
  await fs.rm(exportRoot,{recursive:true})
  await s.save({...p,name:'改名'})
  const {records,...draft}=p
  assert.deepEqual(await s.readSnapshot('a',a.snapshotId),{
    schemaVersion:2,snapshotId:a.snapshotId,projectId:'a',createdAt:a.exportedAt,
    platforms:['xhs'],project:draft,outputs:[{...pack().outputs[0],files:[{path:'正文.txt',sha256:sha(text),bytes:text.length}]}],
    review:pack().review,dir:a.dir})
})
test('拒绝绕过授权的跟随稿、resolved 和原图哈希',async t=>{
  const {s}=await setup(t)
  const p=project()
  p.assets.pic={id:'pic',hash:sha(png),ext:'png',publicOk:false}
  p.variants.xhs.pages=[{assetId:'pic'}]
  p.variants.wx={pagesFrom:'xhs',pages:[]}
  await s.save(p)
  const o=pack()
  o.outputs[0].platform='wx'
  await assert.rejects(s.exportOutputs(p,o),{code:'NOT_PUBLIC'})
  p.variants.wx.pagesFrom=null
  await s.save(p)
  o.outputs[0].resolved.pages=[{assetId:'pic'}]
  await assert.rejects(s.exportOutputs(p,o),{code:'NOT_PUBLIC'})
  o.outputs[0].resolved.pages=[]
  o.outputs[0].files[0].assetHash=sha(png)
  await assert.rejects(s.exportOutputs(p,o),{code:'NOT_PUBLIC'})
})
test('文件冲突和快照落盘失败均回滚，快照 ID 不可复用覆盖',async t=>{
  const {s,exportRoot,dir,config}=await setup(t,{id:()=> 'fixed'})
  const p=await s.save(project())
  const f=pack().outputs[0].files[0]
  await assert.rejects(s.exportOutputs(p,pack([f,f])))
  assert.deepEqual(await fs.readdir(exportRoot).catch(e=>e.code==='ENOENT'?[]:Promise.reject(e)),[])
  const a=await s.exportOutputs(p,pack())
  await assert.rejects(s.exportOutputs(p,pack()))
  assert.equal((await s.readSnapshot('a','fixed')).dir,a.dir)
  const rename=fs.rename
  t.mock.method(fs,'rename',async (src,dst)=>{
    if(dst===join(dir,'snapshots','other.json')) throw Error('disk full')
    return rename(src,dst)
  })
  await assert.rejects(createStore({...config,id:()=> 'other'}).exportOutputs(p,pack()),/disk full/)
  assert.equal((await fs.readdir(exportRoot)).length,1)
  assert.deepEqual(await s.load('a'),p)
})

function chunk(type,data=Buffer.alloc(0)){
  const b=Buffer.alloc(12+data.length)
  b.writeUInt32BE(data.length)
  b.write(type,4)
  data.copy(b,8)
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4)
  return b
}
const png=Buffer.concat([hex('89504e470d0a1a0a'),chunk('IHDR',hex('00000001000000010802000000')),
  chunk('tEXt',Buffer.from('GPS\0private')),chunk('IDAT',deflateSync(Buffer.alloc(4))),chunk('IEND')])
function segment(marker,data){
  const b=Buffer.from([255,marker,0,0])
  b.writeUInt16BE(data.length+2,2)
  return Buffer.concat([b,data])
}
const icc=segment(226,Buffer.from('ICC_PROFILE\0\x01\x01profile'))
const scan=hex('ffc0000b080001000101011100ffda0008010100003f002bff00e1ffd9')
const gps=hex('49492a0008000000020012010300010000000600000025880400010000002600000000000000'+
  '020001000200020000004e00000002000500030000004400000000000000'+
  '1f000000010000000e000000010000000f00000001000000')
const jpg=Buffer.concat([hex('ffd8'),segment(225,Buffer.concat([Buffer.from('Exif\0\0'),gps])),
  ...[225,237,254].map(n=>segment(n,Buffer.from('private'))),icc,scan])
test('JPEG 删除 GPS IFD、XMP、IPTC、注释，仅保留方向 6、ICC 和原扫描数据',async t=>{
  const {s}=await setup(t)
  const clean=Buffer.from(s.stripMetadata(jpg,'jpg'))
  assert.deepEqual(clean,Buffer.concat([hex('ffd8'),segment(225,Buffer.concat([Buffer.from('Exif\0\0'),
    hex('49492a0008000000010012010300010000000600000000000000')])),icc,scan]))
})
test('导出原图去隐私，按实际文件计算哈希，库中原图不变',async t=>{
  const {s}=await setup(t)
  const p=await s.save(project())
  const {hash}=await s.addAsset('a',{bytes:png})
  const a=await s.exportOutputs(p,pack([{path:'01.png',bytes:png,assetHash:hash}]))
  const clean=await fs.readFile(join(a.dir,'小红书','01.png'))
  assert.ok(!clean.includes('private'))
  assert.ok(clean.includes(chunk('IDAT',deflateSync(Buffer.alloc(4)))))
  assert.equal(a.files[0].sha256,sha(clean))
  assert.deepEqual(Buffer.from(await s.readAsset('a',hash)),png)
})
test('WebP 删除带填充的 XMP 并修正 VP8X 和 RIFF 长度',async t=>{
  const {s}=await setup(t)
  const b=hex('524946463000000057454250565038580a00000004000000000000000000584d502003000000616263005650384c060000002f0000000000')
  const clean=Buffer.from(s.stripMetadata(b,'webp'))
  assert.equal(clean[20],0)
  assert.equal(clean.readUInt32LE(4),clean.length-8)
  assert.deepEqual(clean.subarray(30),b.subarray(42))
})
test('拒绝截断、无像素、错误 EXIF 偏移、CRC 错误和类型不符',async t=>{
  const {s}=await setup(t)
  const broken=Buffer.from(jpg)
  broken.writeUInt32LE(9999,16)
  const bad=Buffer.from(png)
  bad[30]^=1
  for(const [bytes,ext] of [[broken,'jpg'],[jpg.subarray(0,-2),'jpg'],[hex('ffd8ffd9'),'jpg'],
    [bad,'png'],[png,'jpg'],[png.subarray(0,-1),'png'],[hex('524946460400000057454250'),'webp']])
    assert.throws(()=>s.stripMetadata(bytes,ext))
})
test('大端 EXIF 和扫描之间的注释，重复清理结果一致',async t=>{
  const {s}=await setup(t)
  const exif=hex('4578696600004d4d002a00000008000101120003000000010008000000000000')
  const bytes=Buffer.concat([hex('ffd8'),segment(225,exif),scan.subarray(0,-2),
    segment(254,Buffer.from('private')),scan.subarray(13)])
  const clean=Buffer.from(s.stripMetadata(bytes,'jpg'))
  assert.equal(clean[30],8)
  assert.ok(!clean.includes('private'))
  assert.deepEqual(Buffer.from(s.stripMetadata(clean,'jpg')),clean)
})
test('导出时遇到损坏图片，已写入的文案及临时目录一起清理',async t=>{
  const {s,exportRoot}=await setup(t)
  const p=await s.save(project())
  const o=pack()
  o.outputs[0].files.push({path:'坏图.jpg',bytes:jpg.subarray(0,-1)})
  await assert.rejects(s.exportOutputs(p,o))
  assert.deepEqual(await fs.readdir(exportRoot),[])
  assert.deepEqual(await s.listSnapshots('a'),[])
  assert.deepEqual(await s.load('a'),p)
})
test('PNG 像素块校验和正确但压缩流损坏也拒绝',async t=>{
  const {s}=await setup(t)
  const invalid=Buffer.concat([png.subarray(0,33),chunk('IDAT',text),chunk('IEND')])
  assert.throws(()=>s.stripMetadata(invalid,'png'))
})

'use strict'
const fs = require('node:fs/promises')
const path = require('node:path')
const { hash, randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const { identify, stripMetadata } = require('./metadata.cjs')

const names = { xhs:'小红书', wx:'公众号', dy:'抖音', x:'X', ig:'Instagram', tt:'TikTok' }
const sha = b => hash('sha256', b)
const object = v => v && typeof v === 'object' && !Array.isArray(v)
const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i
const forbidden = /[\x00-\x1f<>:"/\\|?*]/
function ensure(ok, message = '无效的作品或文件', code = 'INVALID') {
  if (!ok) throw Object.assign(Error(message), { code })
}
function component(s) {
  ensure(typeof s === 'string' && s.length && !forbidden.test(s) && !reserved.test(s) &&
    !/[. ]$/.test(s) && s.isWellFormed(), '路径不安全')
  return s
}
function digest(h) {
  ensure(typeof h === 'string' && /^[a-f0-9]{64}$/.test(h), '无效的素材哈希')
  return h
}
function platform(k) {
  ensure(typeof k === 'string' && Object.hasOwn(names,k), '未知平台')
  return names[k]
}
function references(p, pages) {
  ensure(Array.isArray(pages))
  return pages.map(page => {
    ensure(typeof page?.assetId === 'string' && Object.hasOwn(p.assets,page.assetId), '素材引用不存在')
    return p.assets[page.assetId]
  })
}
function validate(p, id) {
  ensure(p?.schemaVersion === 2 && p.id === id && object(p.assets) && object(p.variants))
  component(id)
  for (const k of p.platforms ?? []) platform(k)
  for (const [key,a] of Object.entries(p.assets)) {
    ensure(object(a) && a.id === key && ['jpg','png','webp'].includes(a.ext))
    digest(a.hash)
  }
  for (const [key,v] of Object.entries(p.variants)) {
    platform(key)
    ensure(object(v))
    if (v.pagesFrom != null) ensure(v.pagesFrom === 'xhs' && key !== 'xhs' && p.variants.xhs)
    references(p,v.pages ?? (v.pagesFrom ? [] : undefined))
  }
  return p
}

async function stat(file) {
  try {
    const info = await fs.lstat(file)
    ensure(!info.isSymbolicLink(), '不允许符号链接')
    return info
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}
async function folder(parent, name, create = false) {
  const dir = path.join(parent,component(name))
  if (create) await fs.mkdir(dir).catch(e => { if (e.code !== 'EEXIST') throw e })
  const info = await stat(dir)
  ensure(info?.isDirectory(), '目录不存在或无效', info ? 'INVALID' : 'ENOENT')
  return dir
}
async function read(file) {
  const info = await stat(file)
  ensure(info?.isFile(), '文件不存在或无效', info ? 'INVALID' : 'ENOENT')
  return fs.readFile(file)
}
async function rename(from,to) {
  for (let i = 0;; i++) {
    try { return await fs.rename(from,to) }
    catch (e) {
      if (i >= 8 || !['EPERM','EBUSY'].includes(e.code)) throw e
      await delay(10 * 2**i)
    }
  }
}
async function atomic(file, bytes) {
  const temp = path.join(path.dirname(file),randomUUID()+'.tmp')
  const handle = await fs.open(temp,'wx')
  try {
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } finally { await handle.close() }
    await rename(temp,file)
  } catch (e) {
    await fs.rm(temp,{force:true,maxRetries:3})
    throw e
  }
}

// 多个窗口或 store 实例共用队列，复制素材和导出也不能与回收操作交错。
let tail = Promise.resolve()
function serial(fn) {
  return (...args) => {
    const result = tail.then(() => fn(...args))
    tail = result.catch(() => {})
    return result
  }
}
const parse = bytes => JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
const newest = key => (a,b) => String(b[key] ?? '').localeCompare(a[key] ?? '')

async function current(dir, id, allowNew = false) {
  const file = path.join(dir,'project.json')
  async function version(name) {
    const bytes = await read(name)
    const project = validate(parse(bytes),id)
    ensure(Number.isFinite(Date.parse(project.updatedAt)), '修改时间无效')
    return { project,bytes }
  }
  try { return await version(file) }
  catch (error) {
    if (!['ENOENT','INVALID'].includes(error.code) && !(error instanceof SyntaxError || error instanceof TypeError)) throw error
    try { return { ...await version(file+'.bak'), recovered:true } }
    catch (backupError) {
      if (allowNew && error.code === 'ENOENT' && backupError.code === 'ENOENT') return null
      throw new AggregateError([error,backupError],'作品及备份无法读取')
    }
  }
}

function createStore({root,exportRoot,now = () => new Date(),id: makeId = randomUUID}) {
  root = path.resolve(root)
  exportRoot = path.resolve(exportRoot)
  require('node:fs').mkdirSync(root,{recursive:true})
  const area = name => folder(root,name,true)
  async function directory(id,create = false) {
    component(id)
    if (create) ensure(!await stat(path.join(await area('trash'),id)), '作品已在回收站','CONFLICT')
    return folder(await area('projects'),id,create)
  }
  async function load(id) {
    const {project,recovered} = await current(await directory(id),id)
    return recovered ? {...project,recovered:true} : project
  }
  const save = serial(async (p,expectedUpdatedAt) => {
    validate(p,p.id)
    delete p.recovered
    const dir = await directory(p.id,true)
    const old = await current(dir,p.id,true)
    if (expectedUpdatedAt !== undefined)
      ensure(expectedUpdatedAt === (old?.project.updatedAt ?? null),'作品已被修改','CONFLICT')
    const time = new Date(now()).getTime()
    p.updatedAt = new Date(old ? Math.max(time,Date.parse(old.project.updatedAt)+1) : time).toISOString()
    const file = path.join(dir,'project.json')
    if (old && !old.recovered) await atomic(file+'.bak',old.bytes)
    await atomic(file,JSON.stringify(p))
    return p
  })
  async function list(where) {
    const base = await area(where), rows = []
    for (const entry of await fs.readdir(base,{withFileTypes:true})) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      const id = entry.name
      try {
        const dir = await folder(base,id)
        const state = await current(dir,id,true)
        if (!state) continue
        const {name,house,platforms,updatedAt,createdAt,records,demo,variants,assets,video} = state.project
        const first = variants[platforms?.[0]]
        const coverAssetId = (first?.pagesFrom ? variants.xhs : first)?.pages?.[0]?.assetId ?? Object.keys(assets)[0] ?? null
        const row = {id,name,house,platforms,updatedAt,createdAt,coverAssetId,records,demo,video:!!video}
        if (state.recovered) row.error = '主文件损坏，已读取备份'
        rows.push(row)
      } catch (e) { rows.push({id,name:id,error:e.message}) }
    }
    return rows.sort(newest('updatedAt'))
  }
  async function move(id,from,to) {
    const src = await folder(await area(from),id)
    const dest = path.join(await area(to),id)
    ensure(!await stat(dest),'目标作品已存在','CONFLICT')
    await rename(src,dest)
  }
  async function addAsset(id,{bytes}) {
    ensure(bytes instanceof Uint8Array && bytes.length <= 32*1024*1024,'素材无效或超过 32 MB')
    const b = Buffer.from(bytes), ext = identify(b), hash = sha(b)
    ensure(ext,'不支持的图片类型')
    const dir = await folder(await directory(id,true),'assets',true)
    const file = path.join(dir,hash+'.'+ext)
    const existed = !!await stat(file)
    if (existed) ensure(sha(await read(file)) === hash,'已有素材损坏')
    else await atomic(file,b)
    return {hash,ext,bytes:b.length,existed}
  }
  async function readAsset(id,hash) {
    digest(hash)
    const dir = await folder(await directory(id),'assets')
    for (const ext of ['jpg','png','webp']) {
      const file = path.join(dir,hash+'.'+ext)
      if (!await stat(file)) continue
      const b = await read(file)
      ensure(sha(b) === hash && identify(b) === ext,'素材校验失败')
      return b
    }
    throw Error('素材不存在')
  }
  async function copyAssets(from,to,hashes) {
    component(from); component(to)
    for (const h of new Set(hashes)) await addAsset(to,{bytes:await readAsset(from,h)})
  }

  async function snapshots(id) {
    return folder(await directory(id),'snapshots',true)
  }
  async function snapshotFile(id,key) {
    return path.join(await snapshots(id),component(key)+'.json')
  }
  async function readSnapshot(id,key) {
    const s = parse(await read(await snapshotFile(id,key)))
    ensure(s.schemaVersion === 2 && s.snapshotId === key && s.projectId === id)
    validate(s.project,id)
    return s
  }
  async function listSnapshots(id) {
    const rows = []
    for (const f of await fs.readdir(await snapshots(id))) {
      if (!f.endsWith('.json')) continue
      const key = f.slice(0,-5)
      try { rows.push(await readSnapshot(id,key)) }
      catch (e) { rows.push({snapshotId:key,error:e.message}) }
    }
    return rows.sort(newest('createdAt'))
  }
  async function deleteSnapshot(id,key) {
    const file = await snapshotFile(id,key)
    ensure((await stat(file))?.isFile())
    await fs.unlink(file)
  }

  // 视频文件由 video-export 写好，这里补一份和图文相同格式的只读版本。
  async function saveSnapshot(input,{outputs,review,dir}) {
    const {records,recovered,...project} = validate(structuredClone(input),input.id)
    const snapshotId = component(makeId()), target = await snapshotFile(project.id,snapshotId)
    ensure(!await stat(target),'快照已存在','CONFLICT')
    const exportedAt = new Date(now()).toISOString()
    await atomic(target,JSON.stringify({schemaVersion:2,snapshotId,projectId:project.id,
      createdAt:exportedAt,platforms:outputs.map(o => o.platform),project,outputs,review,dir}))
    return {snapshotId,exportedAt}
  }
  async function exportOutputs(input,{outputs,review}) {
    const {records,recovered,...project} = validate(structuredClone(input),input.id)
    const disk = await load(project.id)
    ensure(Array.isArray(outputs) && outputs.length)
    const banned = new Set()
    for (const a of [...Object.values(project.assets),...Object.values(disk.assets)])
      if (a.publicOk === false) banned.add(a.hash)
    function allowed(h) {
      ensure(!banned.has(h),'素材不可公开','NOT_PUBLIC')
    }
    const platforms = outputs.map(o => o.platform)
    ensure(new Set(platforms).size === platforms.length)
    for (const o of outputs) {
      platform(o.platform)
      const v = project.variants[o.platform]
      ensure(v && o.resolved && Array.isArray(o.files) && o.files.length)
      const source = v.pagesFrom ? project.variants.xhs : v
      for (const a of references(project,[...source.pages,...(o.resolved.pages ?? [])])) allowed(a.hash)
      for (const f of o.files) if (f.assetHash != null) allowed(digest(f.assetHash))
    }
    const snapshotId = component(makeId())
    const target = await snapshotFile(project.id,snapshotId)
    ensure(!await stat(target),'快照已存在','CONFLICT')
    const date = new Date(now()), exportedAt = date.toISOString()
    const two = n => String(n).padStart(2,'0')
    const stamp = date.getFullYear()+two(date.getMonth()+1)+two(date.getDate())+'-'+
      two(date.getHours())+two(date.getMinutes())+two(date.getSeconds())
    const name = Array.from(String(project.name || '作品'),c => forbidden.test(c) ? '_' : c).slice(0,80).join('')
    const base = (reserved.test(name) ? '_' : '')+name+'_'+stamp
    await fs.mkdir(exportRoot,{recursive:true})
    const temp = await fs.mkdtemp(path.join(exportRoot,'.export-'))
    let dir, published = false
    const files = [], manifest = []
    try {
      for (const o of outputs) {
        const dest = await folder(temp,platform(o.platform),true)
        const entries = [], seen = new Set()
        for (const f of o.files) {
          ensure(typeof f.path === 'string')
          const parts = f.path.split(/[\\/]/).map(component)
          const relative = parts.join('/')
          ensure(!seen.has(relative.toLowerCase()),'导出文件重名')
          seen.add(relative.toLowerCase())
          const leaf = parts.pop()
          let parent = dest
          for (const part of parts) parent = await folder(parent,part,true)
          const bytes = f.bytes ?? await readAsset(project.id,f.assetHash)
          ensure(bytes instanceof Uint8Array)
          let b = Buffer.from(bytes)
          allowed(sha(b))
          const ext = identify(b)
          if (ext || f.assetHash || /\.(jpe?g|png|webp)$/i.test(leaf)) b = stripMetadata(b,ext)
          await fs.writeFile(path.join(parent,leaf),b,{flag:'wx',flush:true})
          const entry = {path:relative,sha256:sha(b),bytes:b.length}
          entries.push(entry)
          files.push({platform:o.platform,...entry})
        }
        manifest.push({platform:o.platform,resolved:o.resolved,files:entries})
      }
      dir = path.join(exportRoot,base)
      for (let i = 2; await stat(dir); i++) dir = path.join(exportRoot,base+'_'+i)
      await rename(temp,dir)
      published = true
      await atomic(target,JSON.stringify({schemaVersion:2,snapshotId,projectId:project.id,
        createdAt:exportedAt,platforms,project,outputs:manifest,review,dir}))
      return {snapshotId,dir,exportedAt,files}
    } catch (e) {
      await fs.rm(published ? dir : temp,{recursive:true,force:true,maxRetries:4})
      throw e
    }
  }
  return {
    list:serial(() => list('projects')), listTrash:serial(() => list('trash')),
    trash:serial(id => move(id,'projects','trash')), restore:serial(id => move(id,'trash','projects')),
    load:serial(load), addAsset:serial(addAsset), readAsset:serial(readAsset),
    async save(project,options) {
      return save(JSON.parse(JSON.stringify(project)),options?.expectedUpdatedAt)
    },
    copyAssets:serial(copyAssets), exportOutputs:serial(exportOutputs), saveSnapshot:serial(saveSnapshot), stripMetadata,
    listSnapshots:serial(listSnapshots), readSnapshot:serial(readSnapshot), deleteSnapshot:serial(deleteSnapshot)
  }
}
module.exports = { createStore }

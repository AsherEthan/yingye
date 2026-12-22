import * as m from '../core/model.cjs';
import { call } from './bridge.js';
import { clearPreviews } from './images.js';

export const S = { view: 'edit', project: null, saved: 'new', platform: 'xhs', tab: 'variant', lang: 'zh', pageId: null, info: null, works: [], houses: [], undo: [], redo: [] };
let timer = 0, dirty = false, running = null, stored = null, lastPush = 0, lastKey = '', notify = () => {};
export const onSave = fn => { notify = fn; };
const mark = value => { S.saved = value; notify(); };

function reset(project, onDisk) {
  clearTimeout(timer); dirty = false; clearPreviews();
  Object.assign(S, { project, platform: project.platforms[0] || 'xhs', tab: onDisk ? 'variant' : 'source', lang: 'zh', pageId: null, undo: [], redo: [], saved: onDisk ? 'saved' : 'new' });
  stored = onDisk ? project.updatedAt : null; lastKey = '';
}
export const newProject = () => reset(m.createProject({ platforms: S.info.settings.platforms }), false);
// 打开作品和补记录排队进行：正在打开的作品，不会拿着补记录之前的旧内容。
let gate = Promise.resolve();
const locked = task => { const done = gate.then(task); gate = done.catch(() => {}); return done; };
export const openProject = id => locked(async () => {
  const { recovered, ...project } = await call('load', id);
  if (!project.kind && laid(project)) project.kind = 'post';
  reset(project, true);
  call('saveSettings', { lastProject: id }).catch(() => {});
  return recovered;
});
// 导出是已经发生的事，记到作品里，不算一步可撤销的编辑。后台出片时作品可能没有打开。
export const record = (id, change) => locked(async () => {
  let project;
  if (S.project.id === id) { change(project = S.project); touch(); if (!await flush()) throw new Error('导出记录没有保存成功。'); }
  else { const { recovered, ...disk } = await call('load', id); change(project = disk); await call('save', project, { expectedUpdatedAt: project.updatedAt }); }
  const row = S.works.find(w => w.id === id); if (row) row.records = structuredClone(project.records);
});
// 这个作品在做视频还是图文。没选过时是空的，制作页先让人贴文案。
const laid = p => Object.values(p.variants).some(v => v.passthrough || ['title', 'body', 'tags'].some(f => !v.text[f].linked)) || Object.keys(p.records).some(k => k !== 'video' && p.records[k]?.length);
export const kindOf = p => p.kind === 'post' ? 'post' : p.video ? 'video' : laid(p) ? 'post' : null;
export const composing = () => kindOf(S.project) !== 'post' && !laid(S.project);
export function setKind(kind) { if (S.project.kind !== kind) { S.project.kind = kind; touch(); } }
// 回到这个作品做到一半的那一页。
export const resume = () => { S.view = kindOf(S.project) === 'video' ? 'video' : 'edit'; };
const pushUndo = () => { S.undo.push(structuredClone(S.project)); if (S.undo.length > 60) S.undo.shift(); S.redo = []; };

// typing 标明正在改哪一处；同一处的连续输入合并成一步撤销，换了地方就另起一步。
export function commit(change, typing = '') {
  if (!typing || typing !== lastKey || Date.now() - lastPush > 900) pushUndo();
  lastPush = Date.now(); lastKey = typing;
  change(S.project);
  touch();
}
function touch() {
  dirty = true; mark('saving'); clearTimeout(timer); timer = setTimeout(flush, 500);
}
function swap(from, to) {
  if (!from.length) return;
  to.push(structuredClone(S.project));
  const next = from.pop();
  // 导出记录是已经发生的事，撤销排版不能把它抹掉。
  next.records = S.project.records; next.kind = S.project.kind;
  S.project = next; lastKey = '';
  if (S.view === 'video' && !next.video) S.view = 'edit';
  if (!next.platforms.includes(S.platform)) S.platform = next.platforms[0];
  touch();
}
export const undo = () => swap(S.undo, S.redo);
export const redo = () => swap(S.redo, S.undo);

// 所有调用者等同一轮保存，直到没有遗留修改才算成功，关窗时才不会漏掉最后一笔。
export function flush() {
  clearTimeout(timer);
  if (!running && !dirty) return Promise.resolve(S.saved !== 'error');
  return running ||= drain();
}
async function drain() {
  try {
    while (dirty) {
      dirty = false;
      const project = S.project;
      try {
        const saved = await call('save', project, stored ? { expectedUpdatedAt: stored } : undefined);
        if (S.project.id === project.id) { stored = saved.updatedAt; S.project.updatedAt = saved.updatedAt; }
        call('saveSettings', { lastProject: project.id }).catch(() => {});
      } catch (error) {
        dirty = true; mark('error'); console.error(error);
        return false;
      }
    }
    mark('saved');
    return true;
  } finally { running = null; }
}
// 离开当前作品前必须存好，否则切走就丢了。
export async function leave() {
  if (!await flush()) throw new Error('最近的修改没有保存成功，已留在当前作品。请检查磁盘空间，再点上方的「保存失败，点此重试」。');
}
// 素材要先有作品目录才能落盘。
export async function ensureSaved() {
  if (!stored) dirty = true;
  if (!await flush()) throw new Error('作品没有保存成功，请检查磁盘空间后重试。');
}

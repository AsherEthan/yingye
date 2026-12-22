import * as m from '../core/model.cjs';
import { PLATFORMS } from '../core/platforms.cjs';
import { S, newProject, openProject, leave, resume, kindOf } from './state.js';
import { withOriginal, shrink } from './images.js';
import { esc, icon, logo, toast, modal, ask, time, blocking } from './ui.js';
import { call } from './bridge.js';
import { render } from './app.js';

const filter = { status: '', house: '', search: '' }, covers = new Map();
const STATUS = [['', '全部作品'], ['draft', '草稿'], ['exported', '待手动发布'], ['manual', '已发布']];
// 任何一个平台还等着手动发布，就归在待发布里。
function statusOf(work) {
  const states = Object.values(work.records || {}).map(r => r[0]?.status).filter(Boolean);
  return states.includes('exported') ? 'exported' : states.length ? 'manual' : 'draft';
}
// 做过视频的作品，封面和入口都以最近一次成片为准。
const film = w => w.records?.video?.[0];
const length = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export const readable = () => S.works.filter(w => w.platforms);
export async function load() {
  S.works = await call('list');
  S.houses = S.works.map(w => w.house).filter(Boolean);
}
const visible = () => S.works.filter(w => (!filter.status || statusOf(w) === filter.status)
  && (!filter.house || (filter.house === '-' ? !w.house : w.house === filter.house)) && (w.name || '').toLowerCase().includes(filter.search.toLowerCase()));

function cards() {
  const list = visible();
  if (!S.works.length) return `<div class="empty" style="max-width:560px;margin:40px auto"><h2>还没有作品</h2><p class="muted">贴一篇文案就能开始，做好的视频和图文都会留在这里。</p><div class="row"><button class="btn primary" data-act="new">新建作品</button><button class="btn" data-act="pickLegacy">打开旧草稿</button></div></div>`;
  if (!list.length) return '<p class="muted">没有符合条件的作品。</p>';
  return `<div class="cards">${list.map(w => !w.platforms ? `<div class="work"><div class="in"><h3>${esc(w.name || w.id)}</h3><p class="red">这个作品的文件已损坏，无法打开。</p><small>${esc(w.id)}</small></div></div>` : `<div class="work"><button class="cover" data-act="open" data-arg="${w.id}" aria-label="打开${esc(w.name)}">${film(w) || w.coverAssetId ? `<img data-cover="${w.id}" alt="">` : icon(w.video ? 'Film' : 'FileText')}</button>
    <span class="badge ${{ draft: '', exported: 'warn', manual: 'ok' }[statusOf(w)]}">${STATUS.find(s => s[0] === statusOf(w))[1].replace('已发布', '已手动发布')}</span>
    <div class="in"><div class="row between"><h3 class="grow">${esc(w.name)}</h3>${w.demo ? '<small>示例</small>' : ''}</div><small class="row" style="gap:5px">${icon('FolderClosed')}${esc(w.house || '未归类')}</small><div class="row between"><span class="row" style="gap:5px">${film(w) || w.video ? `${icon('Film')}<small>视频${film(w) ? ' ' + length(film(w).length) : ''}</small>` : ''}${!w.video || Object.keys(w.records || {}).some(k => k !== 'video') ? w.platforms.map(logo).join('') : ''}</span><small>${time(w.updatedAt)}</small></div>${w.error ? `<small class="red">${esc(w.error)}，打开后请检查</small>` : ''}
    <div class="row wrap" style="gap:4px 14px">${film(w) ? `<button class="link" data-act="playFilm" data-arg="${w.id}">播放</button>` : ''}${statusOf(w) === 'draft' ? '' : `<button class="link" data-act="finish" data-arg="${w.id}">${statusOf(w) === 'exported' ? '登记发布' : '发布记录'}</button>`}<button class="link plain" data-act="open" data-arg="${w.id}">继续编辑</button><button class="link plain" data-act="history" data-arg="${w.id}">历史版本</button><span class="grow"></span><button class="link plain" data-act="trash" data-arg="${w.id}">删除</button></div></div></div>`).join('')}</div>`;
}
export function show(root) {
  const houses = [...new Set(S.houses)].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if (filter.house && filter.house !== '-' && !houses.includes(filter.house)) filter.house = '';
  root.innerHTML = `<div class="page scroll"><div class="lib-tools">${STATUS.map(([v, label]) => `<button class="t" data-act="libStatus" data-arg="${v}" aria-pressed="${filter.status === v}">${label}</button>`).join('')}<span class="grow"></span>
    <select data-change="libHouse" aria-label="按专题筛选"><option value="">全部专题</option>${houses.map(h => `<option ${h === filter.house ? 'selected' : ''}>${esc(h)}</option>`).join('')}<option value="-" ${filter.house === '-' ? 'selected' : ''}>未归类</option></select>
    <input type="text" data-in="libSearch" value="${esc(filter.search)}" placeholder="搜索作品名称" aria-label="搜索作品名称"><button class="link" data-act="pickLegacy">${icon('History')}打开旧草稿</button></div><div id="cards">${cards()}</div></div>`;
  fillCovers(root);
}
function fillCovers(root) {
  for (const img of root.querySelectorAll('[data-cover]')) {
    const work = S.works.find(w => w.id === img.dataset.cover), key = work.id + (film(work)?.snapshotId || work.coverAssetId);
    if (!covers.has(key)) covers.set(key, film(work) ? call('readCover', work.id, film(work).snapshotId).then(b => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))) : call('load', work.id).then(p => withOriginal(p.id, p.assets[work.coverAssetId], source => shrink(source, 560).toDataURL('image/jpeg', .85))));
    covers.get(key).then(url => { img.src = url; }, () => { covers.delete(key); img.replaceWith('成片已移走'); });
  }
}
// 打开期间锁住界面，连点两个作品时，后读完的那个不会冲掉刚输入的内容。
export async function visit(id) {
  if (id === S.project.id) return false;
  return blocking('正在打开…', async () => { await leave(); return openProject(id); });
}
export const actions = {
  async open(id) {
    if (await visit(id)) toast('这个作品的主文件损坏，已从上一次备份恢复，请检查最近的修改。', 8000);
    resume(); render();
  },
  async playFilm(id) { await call('playVideo', id, film(S.works.find(w => w.id === id)).snapshotId); },
  // 去发布页收尾：看成品、登记链接。
  async finish(id) { await visit(id); if (!kindOf(S.project)) resume(); else S.view = 'publish'; render(); },
  libStatus(v) { filter.status = v; render(); },
  async trash(id) {
    const w = S.works.find(x => x.id === id);
    if (!await ask('删除作品', `「${w.name}」会移到回收站，图片和历史版本一起保留，可以在设置里恢复。`, '删除')) return;
    await call('trash', id);
    if (S.project.id === id) newProject();
    await load(); render(); toast('已移到回收站');
  },
  async history(id) {
    const list = await call('listSnapshots', id), records = (id === S.project.id ? S.project : S.works.find(w => w.id === id))?.records || {};
    // 发布记录要靠快照复制文案、打开文件夹，用着的不能删。
    const used = new Set(Object.values(records).map(r => r[0]?.snapshotId));
    const value = await modal({ title: '历史版本', wide: true, buttons: [['', '关闭']], body: list.length ? `<p class="muted">每次导出会保存一份只读版本。另存为新草稿后可以继续修改，不影响原作品。</p>${list.map(s => s.error ? `<div class="note">有一个版本的文件已损坏，无法读取。</div>` : `<div class="note row"><span class="grow"><b>${time(s.createdAt)}</b>　${s.platforms.map(p => p === 'video' ? '视频' : PLATFORMS[p].name).join('、')}</span><button class="link" value="copy:${s.snapshotId}">另存为新草稿</button>${used.has(s.snapshotId) ? '<small>发布记录在用</small>' : `<button class="link plain" value="del:${s.snapshotId}">删除</button>`}</div>`).join('')}` : '<p>还没有历史版本。导出成品后会自动保存一份。</p>' });
    const [what, snapshotId] = value.split(/:(.*)/s);
    if (what === 'copy') {
      await blocking('正在另存为新草稿…', async () => {
      await leave();
      const project = m.fromSnapshot(await call('readSnapshot', id, snapshotId));
      const { assets, ...rest } = project;
      // 先建空目录再复制素材，最后写入引用，任何一步失败都不会留下缺图的作品。
      const saved = await call('save', m.createProject({ id: project.id, now: project.createdAt, name: project.name }));
      try { await call('copyAssets', id, project.id, Object.values(assets).map(a => a.hash)); await call('save', { ...rest, assets }, { expectedUpdatedAt: saved.updatedAt }); }
      catch (error) { await call('trash', project.id).catch(() => {}); throw error; }
      await openProject(project.id);
      });
      resume(); render(); toast('已另存为新草稿');
    }
    if (what === 'del' && await ask('删除历史版本', '删除后无法从这一版恢复，已导出的文件不受影响。', '删除')) { await call('deleteSnapshot', id, snapshotId); toast('已删除'); await actions.history(id); }
  }
};
export const inputs = {
  libHouse(v) { filter.house = v; render(); },
  libSearch(v) { filter.search = v; const el = document.getElementById('cards'); el.innerHTML = cards(); fillCovers(el); }
};

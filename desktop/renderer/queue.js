// 批量出片：多篇文案各成一个作品，核对后按加入时的内容一支支在后台做。
import * as v from '../core/video.cjs';
import * as m from '../core/model.cjs';
import { S, commit, ensureSaved, flush } from './state.js';
import { styles, usualPace, rememberPace, paceStyle, usual, remember, price, produce, draft, changed, listClaims, reviewVideo, confirmAll, zhPlatform } from './produce.js';
import { readable, visit } from './library.js';
import { $, esc, icon, toast, modal, blocking, voiceOptions } from './ui.js';
import { call } from './bridge.js';
import { render, nav } from './app.js';

// state：todo 待核对 / wait 排队 / doing 制作中 / done 完成 / failed 没做成。frozen 是核对时的完整内容，只留在内存里。
let items = [], running = false, stopping = null, rate = .45;
const LABEL = { todo: ['待核对', 'warn'], wait: ['排队中', ''], doing: ['制作中', 'ok'], done: ['已完成', 'ok'], failed: ['没做成', 'bad'] };
const open = () => items.filter(x => x.state === 'wait' || x.state === 'doing');
export const busy = () => running;
export const left = () => open().length;
export const label = () => items.length ? `批量出片 ${items.length} 支` : '批量出片';
const minutes = s => s < 50 ? '不到 1 分钟' : `约 ${Math.ceil(s / 60)} 分钟`;
const length = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const seconds = video => v.timeline(video, v.runsOf(video).map(r => v.guess(r, video.speed))).duration;

function save() {
  call('saveQueue', items.map(({ frozen, fresh, percent, step, ...x }) => x)).catch(error => { console.error(error); toast('出片清单没有保存成功，关闭软件后可能要重新添加。', 6000); });
  call('setJobs', open().length).catch(console.error);
}
// 状态变了才重画整张表；进度只改数字，免得点到一半按钮被换掉。
function changedState() {
  save();
  nav();
  if (S.view === 'queue' && !$('modal').open) render(); else stale = true;
}
let stale = false;
$('modal').addEventListener('close', () => { if (stale && S.view === 'queue') { stale = false; render(); } });
function progress(item) {
  const row = document.querySelector(`[data-job="${item.id}"]`); if (!row) return;
  // 弹窗开着时列表先不重画，这一行可能还没有进度条。
  const bar = row.querySelector('.meter i'), step = row.querySelector('.step'); if (bar) bar.style.width = item.percent + '%'; if (step) step.textContent = item.step; const left = $('queueleft'); if (left) left.textContent = remaining();
}
const MOST = 300, full = () => { if (items.length >= MOST) throw new Error(`清单已满 ${MOST} 支，请先清掉一些。`); };
const remaining = () => { const s = open().reduce((sum, x) => sum + x.seconds * rate * (x.state === 'doing' ? 1 - (x.percent || 0) / 100 : 1), 0); return s ? `还剩 ${open().length} 支，${minutes(s)}` : ''; };

const describe = (item, p) => Object.assign(item, { name: p.name, title: p.video?.title || '', shots: p.video?.shots.length || 0, voice: p.video?.voice || '', seconds: p.video ? seconds(p.video) : 0, old: changed(p) });
export async function restore() {
  items = (await call('loadQueue')).map(x => ({ ...x, id: x.id || m.newId(), state: x.state === 'done' ? 'done' : x.state === 'failed' ? 'failed' : 'todo', note: ['wait', 'doing'].includes(x.state) ? '上次关闭时还没做，请重新核对' : x.note || '' }));
}
// 回到这一页时，没开始做的按作品现在的内容更新。
export async function load() {
  await Promise.all(items.filter(x => ['todo', 'failed'].includes(x.state)).map(async x => { try { describe(x, await call('load', x.projectId)); x.gone = false; } catch { x.gone = true; } }));
}
export const buttons = () => `<button class="btn" data-act="queuePick">${icon('FolderClosed')}从作品库选</button><button class="btn" data-act="queueAdd">${icon('Plus')}加入文案</button>
  ${open().length ? `<button class="btn" data-act="queueStop">${icon('Pause')}全部停下</button>` : ''}<button class="btn primary" data-act="queueCheck" ${items.some(x => x.state === 'todo' && !x.gone) && S.info.voices.length ? '' : 'disabled'}>${icon('Play')}核对并出片</button>`;
function row(x, i) {
  const [text, tone] = LABEL[x.state], idle = !['wait', 'doing'].includes(x.state);
  const about = [x.length ? length(x.length) : x.seconds ? '约 ' + length(x.seconds) : '', x.shots ? x.shots + ' 个镜头' : '', S.info.voices.find(y => y.id === x.voice)?.name || '', x.title ? '' : '没写片名，开头没有标题画面'].filter(Boolean).join(' · ');
  const said = x.gone ? '作品已删除或损坏，可以移出清单' : x.state === 'todo' && x.old ? '正文改过了，视频还是旧稿，请打开后重新拆分' : x.note;
  return `<div class="job" data-job="${x.id}"><b>${i + 1}</b><div class="grow"><h3>${esc(x.name)}</h3><small>${esc(about)}</small>${x.state === 'doing' ? `<div class="meter"><i style="width:${x.percent || 0}%"></i></div><small class="step">${esc(x.step || '正在准备…')}</small>` : said ? `<small class="${x.state === 'failed' || x.gone || x.old ? 'red' : ''}">${esc(said)}</small>` : ''}</div>
    <span class="badge ${tone}">${text}</span><div class="row do">${x.gone ? '' : `<button class="link plain" data-act="queueOpen" data-arg="${x.id}">打开</button>`}
    ${x.state === 'failed' && !x.gone ? `<button class="link" data-act="queueRetry" data-arg="${x.id}">重试</button>` : ''}${x.state === 'done' && !x.gone ? `<button class="link" data-act="finish" data-arg="${x.projectId}">登记发布</button>` : ''}${x.state === 'done' ? `<button class="link plain" data-act="queueRetry" data-arg="${x.id}">再出一次</button>` : ''}
    ${idle ? `<button class="link plain" data-act="queueRemove" data-arg="${x.id}">移出</button>` : `<button class="link plain" data-act="queueCancel" data-arg="${x.id}">停下</button>`}</div></div>`;
}
export function show(root) {
  stale = false;
  const done = items.filter(x => x.state === 'done').length;
  root.innerHTML = `<div class="page scroll">${!items.length ? `<div class="empty" style="max-width:600px;margin:40px auto">${icon('ListVideo').replace('class="i"', 'class="i big"')}<h2>一次放进多篇文案，一支支自动做成视频</h2><p class="muted">每篇会成为一个单独的作品。也可以把几个 TXT、MD、DOCX 文件直接拖进来，一个文件一支。</p><button class="btn primary" data-act="queueAdd">加入文案</button></div>`
    : `<div class="row between" style="margin-bottom:14px"><p class="muted" id="queueleft">${remaining()}</p><span class="row" style="gap:16px">${done ? `<button class="link plain" data-act="queueClear">清掉已完成的 ${done} 支</button><button class="link" data-act="openFolder" data-arg="export">${icon('FolderOpen')}打开成品文件夹</button>` : ''}</span></div>
    ${S.info.voices.length ? '' : '<div class="note warn">还没有可用的配音。请到设置的「AI 服务」里连接 MiniMax。</div>'}<div class="jobs">${items.map(row).join('')}</div><p class="muted" style="margin-top:14px">出片时可以继续做别的。核对之后再改稿，不影响正在做的这一支。移出清单不会删除作品。</p>`}</div>`;
}

async function addScripts(scripts, { house = '', pace, ...options }) {
  if (pace) rememberPace(pace);
  remember(options.voice);
  const failed = [], left = []; let n = 0;
  await blocking('正在拆分镜…', async say => {
    for (const [i, s] of scripts.entries()) {
      say(`正在拆分镜 ${i + 1} / ${scripts.length}`);
      try {
        full();
        const p = m.createProject({ platforms: S.info.settings.platforms, house }); m.setSource(p, 'zh', 'title', s.title); m.setSource(p, 'zh', 'body', s.body);
        p.kind = 'video'; draft(p, zhPlatform(p), options);
        const saved = await call('save', p); items.push(describe({ id: m.newId(), projectId: saved.id, state: 'todo', note: '' }, saved)); n++;
      } catch (error) { left.push(s); failed.push(`${s.title || s.body.slice(0, 16) || '第 ' + (i + 1) + ' 篇'}：${error.message}`); }
    }
  });
  changedState();
  if (failed.length) await modal({ title: `加入了 ${n} 支，${failed.length} 支没有加入`, body: failed.map(f => `<p>${esc(f)}</p>`).join('') }); else if (n) toast(`已加入 ${n} 支，核对后开始出片`);
  return left;
}
const voiceFields = () => `<div class="row" style="gap:14px"><div class="field grow"><label>配音</label><select name="voice">${voiceOptions(S.info.voices, usual())}</select></div>
  <div class="field grow"><label>讲述方式</label><select name="pace">${Object.values(styles()).map(p => `<option value="${p.id}" ${p.id === usualPace() ? 'selected' : ''}>${esc(p.name)}${p.hint ? `（${p.hint}）` : ''}</option>`).join('')}</select></div></div>`;
const options = form => ({ voice: form.elements.voice.value, ...paceStyle(form.elements.pace.value) });
// 从制作页贴了多篇过来：选好声音就加入。取消返回 null，否则返回没加进去的几篇。
export async function addBatch(scripts, house = '') {
  let opts = null;
  await modal({ title: `加入 ${scripts.length} 支视频`, buttons: [['', '取消'], ['ok', '加入', true]], body: scripts.map(s => `<p><b>${esc(s.title || '没有片名')}</b>　<small>${esc(s.body.slice(0, 40))}…</small></p>`).join('') + voiceFields(), submit(form) { opts = options(form); } });
  return opts && addScripts(scripts, { ...opts, house });
}
export async function addFiles(files) {
  const texts = files.filter(f => /\.(txt|md|docx)$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true })), scripts = [], failed = [];
  for (const f of texts) try { const found = v.splitScripts(await globalThis.StudioImport.readText(f)); if (!found.length) throw new Error('没有正文'); scripts.push(...found.map(s => ({ ...s, title: s.title || (found.length === 1 ? f.name.replace(/\.\w+$/, '').slice(0, 40) : '') }))); } catch (error) { failed.push(f.name + '：' + error.message); }
  if (failed.length) await modal({ title: '有文件没有读出来', body: failed.map(f => `<p>${esc(f)}</p>`).join('') });
  if (!scripts.length) { if (!failed.length) toast('请放入 TXT、MD 或 DOCX 文案。照片可以在加入后打开作品再添加。', 6000); return; }
  await addBatch(scripts);
}
// 出片期间被停下或关掉都从头来过，不留半支。
// 只等这支片子自己的作品存好；别的作品保存失败，不该连累它。
const settled = id => S.project.id === id ? flush() : Promise.resolve(true);
async function work() {
  if (running) return;
  running = true; let ok = 0, bad = 0;
  try {
    for (let item; (item = items.find(x => x.state === 'wait'));) {
      const me = stopping = { id: item.id, now: false }, t0 = performance.now(); Object.assign(item, { state: 'doing', percent: 0, step: '正在准备…', note: '' }); changedState();
      try {
        const done = await produce(item.frozen, { fresh: item.fresh, settle: () => settled(item.projectId), cancelled: () => me.now, say: (text, k = 0) => { item.step = text; item.percent = Math.round(k * 100); progress(item); } });
        rate = rate * .5 + (performance.now() - t0) / 1000 / done.length * .5;
        Object.assign(item, { state: 'done', length: done.length, dir: done.dir, note: done.dir.split(/[\\/]/).pop() + (done.noted ? '' : '（成片已写好，但作品库没有记上）'), frozen: null }); ok++;
      } catch (error) { if (me.now) Object.assign(item, { state: 'todo', note: '已停下' }); else { console.error(error); bad++; Object.assign(item, { state: 'failed', note: error.message || '没有完成' });
        // 密钥、余额、断网这类问题后面几支也过不去，一起停下，不逐支撞一遍。
        if (error.code === 'VOICE_HALT') for (const x of items) if (x.state === 'wait') Object.assign(x, { state: 'todo', note: '前一支配音没成功，已先停下', frozen: null }); } }
      changedState();
    }
  } finally { running = false; stopping = null; changedState(); }
  if (ok || bad) toast(`批量出片结束：完成 ${ok} 支${bad ? `，${bad} 支没做成，可以重试` : ''}`, 8000);
}
const start = () => { work().catch(console.error); };
function enqueue(item, project, fresh = {}) { describe(item, project); Object.assign(item, { fresh, frozen: structuredClone(project), state: 'wait', note: '', length: 0 }); }
// 单支导出时队列正忙，就排到最后。
export function join(project) {
  let item = items.find(x => x.projectId === project.id && !['wait', 'doing'].includes(x.state));
  if (!item) full();
  if (!item) items.push(item = { id: m.newId(), projectId: project.id }); enqueue(item, project); changedState(); start();
}
// 把几篇拼回可以再次粘贴的样子。
export const joined = list => list.map(s => [s.title, s.body].filter(Boolean).join('\n')).join('\n---\n');
async function paste(text = '') {
    let job = null;
    await modal({ title: '加入文案', wide: true, buttons: [['', '取消'], ['ok', '加入', true]], body: `<div class="field"><label>粘贴一篇或多篇</label><textarea name="text" rows="14" placeholder="第一篇的标题&#10;第一篇正文……&#10;&#10;---&#10;&#10;第二篇的标题&#10;第二篇正文……">${esc(text)}</textarea><small id="queuecount">几篇之间用单独一行的 --- 隔开。每篇第一行是标题，会做成片名。</small></div>${voiceFields()}
      <button type="button" class="link" data-act="pickFiles">${icon('FileText')}改为选择文件，一个文件一支</button>`,
    ready(form) { form.elements.text.oninput = () => { const n = v.splitScripts(form.elements.text.value); $('queuecount').textContent = n.length ? `会做成 ${n.length} 支：${n.map(s => s.title || '没有片名').join('、')}` : '几篇之间用单独一行的 --- 隔开。每篇第一行是标题，会做成片名。'; }; },
    submit(form) { const scripts = v.splitScripts(form.elements.text.value); if (!scripts.length) { toast('请先粘贴文案'); return false; } job = { scripts, opts: options(form) }; } });
    if (!job) return;
    // 没加进去的几篇放回框里，改好可以再加，不用重新找原文。
    const left = await addScripts(job.scripts, job.opts);
    if (left.length) await paste(joined(left));
  }
const find = id => items.find(x => x.id === id);
export const inputs = {};
export const actions = {
  queueAdd: () => paste(),
  async queuePick() {
    const used = new Set(items.map(x => x.projectId)), list = readable().filter(w => !used.has(w.id)); let ids = [];
    if (!list.length) return toast('作品库里没有可以加入的作品了');
    await modal({ title: '从作品库选', wide: true, buttons: [['', '取消'], ['ok', '加入', true]], body: `<p class="muted">还没做成视频的作品，会先按正文自动拆分镜。</p>${list.map(w => `<label class="pick"><input type="checkbox" name="w" value="${w.id}"><span class="grow">${esc(w.name)}</span><small>${esc(w.house || '')}</small></label>`).join('')}`, submit(form) { ids = [...form.querySelectorAll('[name=w]:checked')].map(x => x.value); if (!ids.length) { toast('请至少选一个'); return false; } } });
    if (!ids.length) return;
    const failed = [];
    await blocking('正在读取作品…', async () => { for (const id of ids) try {
      full(); let p;
      const voice = { voice: usual() };
      // 正打开的作品要走编辑器自己的保存，否则两边会互相覆盖。
      if (id === S.project.id) { if (!S.project.video) { const made = structuredClone(S.project); draft(made, zhPlatform(made), voice); commit(q => { q.kind = 'video'; q.video = made.video; q.name = made.name; }); } await ensureSaved(); p = S.project; }
      else { p = await call('load', id); if (!p.video) { p.kind = 'video'; draft(p, zhPlatform(p), voice); p = await call('save', p, { expectedUpdatedAt: p.updatedAt }); } }
      items.push(describe({ id: m.newId(), projectId: id, state: 'todo', note: '' }, p));
    } catch (error) { failed.push(`${readable().find(w => w.id === id)?.name}：${error.message}`); } });
    changedState();
    if (failed.length) await modal({ title: '有作品没有加入', body: failed.map(f => `<p>${esc(f)}</p>`).join('') });
  },
  async queueCheck() {
    if (!await flush()) throw new Error('最近的修改没有保存成功，请先处理再出片。');
    const list = [];
    await blocking('正在读取…', async () => { for (const x of items.filter(y => y.state === 'todo')) try { const { recovered, ...p } = await call('load', x.projectId); if (p.video?.shots.length) list.push({ x, p, claims: listClaims(p), ready: reviewVideo(p).claims.every(c => c.confirmed), secret: p.video.shots.some(s => s.scene === 'photo' && p.assets[s.assetId]?.publicOk === false) }); } catch { x.gone = true; } });
    if (!list.length) { render(); return toast('没有可以出片的作品'); }
    let picked = null;
    await modal({ title: '核对后开始出片', wide: true, buttons: [['', '取消'], ['ok', '开始出片', true]], body: `<p class="muted">下面是片子和发布文案里的数字与承诺。核对过的打勾，没打勾的这次不做。${+price(list.map(l => l.p.video)) ? `用 MiniMax 配音的旁白会发给它合成，全部重新配约 ${price(list.map(l => l.p.video))} 元，本机存过的句子不重复收费。` : ''}</p>${list.map(({ x, p, claims, ready, secret }) => { const old = changed(p); return `<label class="note check-job"><input type="checkbox" class="check" name="job" value="${x.id}" ${secret ? 'disabled' : !ready || old ? '' : 'checked'}><span class="grow"><b>${esc(p.name)}</b>${secret ? '<p class="red">里面有标为不可公开的照片，请先换掉。</p>' : ''}${old ? '<p class="red">正文改过了，视频还是旧稿。</p>' : ''}${claims.length ? `<ul>${claims.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '<p class="muted">没有找到数字或承诺。</p>'}</span></label>`; }).join('')}`,
      submit(form) { const ids = [...form.querySelectorAll('[name=job]:checked')].map(i => i.value); if (!ids.length) { toast('请先核对并勾选要做的片子'); return false; } picked = new Set(ids); } });
    if (!picked) return;
    for (const { x, p } of list) if (picked.has(x.id) && x.state === 'todo' && items.includes(x)) { const fresh = confirmAll(p); enqueue(x, p, fresh); }
    changedState(); start();
  },
  async queueOpen(id) { const x = find(id); await visit(x.projectId); S.view = S.project.video ? 'video' : 'edit'; render(); },
  async queueRetry(id) {
    const x = find(id);
    // 失败之后作品没动过，才能按核对过的内容直接重做；改过就要重新核对。
    let same = false; if (x.state === 'failed' && x.frozen) { if (!await settled(x.projectId)) throw new Error('最近的修改没有保存成功，请先处理再重试。'); try { const now = await call('load', x.projectId); same = now.updatedAt === x.frozen.updatedAt; if (!same) describe(x, now); } catch { x.gone = true; } }
    if (!['failed', 'done'].includes(x.state)) return;
    if (same) { Object.assign(x, { state: 'wait', note: '' }); changedState(); start(); } else { Object.assign(x, { state: 'todo', note: x.state === 'failed' ? '改过之后请重新核对' : '', length: 0, frozen: null }); changedState(); }
  },
  queueCancel(id) { const x = find(id); if (x.state === 'wait') { Object.assign(x, { state: 'todo', note: '已停下', frozen: null }); changedState(); } else if (x.percent >= 100) toast('这一支正在写入文件，马上就好'); else if (stopping?.id === id) { stopping.now = true; x.step = '正在停下…'; progress(x); } },
  queueStop() { for (const x of items) if (x.state === 'wait') Object.assign(x, { state: 'todo', note: '已停下', frozen: null }); const x = stopping && find(stopping.id); if (x && x.percent < 100) { stopping.now = true; x.step = '正在停下…'; progress(x); } changedState(); },
  queueRemove(id) { items = items.filter(x => x.id !== id || ['wait', 'doing'].includes(x.state)); changedState(); },
  queueClear() { items = items.filter(x => x.state !== 'done'); changedState(); }
};

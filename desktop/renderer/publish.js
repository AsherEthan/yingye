import * as m from '../core/model.cjs';
import { ORDER, PLATFORMS, VIDEO_SITES } from '../core/platforms.cjs';
import { reviewState } from '../core/review.cjs';
import { S, commit, flush, ensureSaved, kindOf, setKind } from './state.js';
import { LOOKS, TITLES, titleFit, titleOf, titlesOf } from '../core/output.cjs';
import { coverOf, options, photosOf, post, reviewVideo, produce } from './produce.js';
import * as v from '../core/video.cjs';
import * as video from './video.js';
import * as queue from './queue.js';
import { cover } from './scenes.js';
import { preview } from './images.js';
import { fonts } from './produce.js';
import { build, postText } from './outputs.js';
import { fillThumbs } from './edit.js';
import { $, esc, icon, isBusy, logo, toast, modal, time, blocking } from './ui.js';
import { call } from './bridge.js';
import { render } from './app.js';

let skip = new Set();
// 还没点「属实」时写下的出处备注，重绘后要还在。
const notes = new Map(), noteKey = c => S.project.id + c.places[0].key;
const FIELD = { title: '标题', body: '正文', summary: '摘要', kicker: '栏目名', caption: '图上文字', note: '图注' };
const placeName = p => p.platform === 'video' ? '视频' : PLATFORMS[p.platform].name + ' · ' + (p.pageIndex === null ? FIELD[p.field] : `第 ${p.pageIndex + 1} 张${p.field === 'note' ? '图注' : '图上文字'}`);
const review = (platforms = S.project.platforms) => reviewState(S.project, platforms.map(p => m.resolve(S.project, p)));
// 视频和图文共用核对界面，只是要看的内容不同。
const current = () => kindOf(S.project) === 'video' ? reviewVideo(S.project) : review();
const mark = k => k === 'video' ? icon('Film') : logo(k), nameOf = k => k === 'video' ? '视频' : PLATFORMS[k].name;
const length = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const picked = () => S.project.platforms.filter(p => !skip.has(p));

function marked(claim) {
  let rest = claim.text, out = '';
  for (const { word } of claim.hits) { const i = rest.indexOf(word); if (i < 0) continue; out += esc(rest.slice(0, i)) + '<mark>' + esc(word) + '</mark>'; rest = rest.slice(i + word.length); }
  return out + esc(rest);
}
export function show(root) {
  const p = S.project, kind = kindOf(p), film = kind === 'video';
  if (!kind) { root.innerHTML = `<div class="page scroll"><div class="empty" style="max-width:600px;margin:40px auto">${icon('Send').replace('class="i"', 'class="i big"')}<h2>先做出内容，再来这里核对和导出</h2><p class="muted">在制作页贴好文案，选「做成视频」或「做成图文」。以前做好的在作品库里。</p><div class="row"><button class="btn primary" data-act="go" data-arg="edit">去贴文案</button><button class="btn" data-act="go" data-arg="library">打开作品库</button></div></div></div>`; return; }
  const all = current(), chosen = picked(), now = film ? all : review(chosen);
  const errors = now.limits.filter(l => l.level === 'error'), left = now.claims.filter(c => !c.confirmed).length + now.images.filter(i => i.publicOk === null).length;
  root.innerHTML = `<div class="page scroll"><div class="title"><div class="row between"><h1>核对并导出</h1>${p.video ? `<div class="seg" style="width:190px"><button data-act="kind" data-arg="video" aria-pressed="${film}">视频</button><button data-act="kind" data-arg="post" aria-pressed="${!film}">图文</button></div>` : ''}</div></div><div class="publish"><div style="display:grid;gap:22px">${film ? dress() : ''}${checks(all, film)}${records()}</div>
  <div class="side card"><h2>${all.complete ? '核对完成' : left ? `还有 ${left} 处要看一眼` : now.canExport ? '可以导出' : '还不能导出'}</h2>
    ${film ? about() : `<h3 style="margin-top:16px">导出哪些平台</h3>` + p.platforms.map(k => `<label class="pick"><input type="checkbox" data-change="pick" value="${k}" ${skip.has(k) ? '' : 'checked'}>${logo(k)}<span class="grow">${PLATFORMS[k].name}</span><small>${{ zh: '中文', en: '英文' }[p.variants[k].lang]}</small></label>`).join('')}
    <div style="display:grid;gap:10px;margin-top:16px">${now.blocked.length ? '<div class="note warn">有图片标为不可公开。' + (film ? '请换一张。' : '请移除它，或取消勾选用到它的平台。') + '</div>' : ''}${errors.map(l => `<div class="note warn">${film ? '' : PLATFORMS[l.platform].name + '：'}${esc(l.message)}</div>`).join('')}
    <button class="btn primary wide big" id="export" data-act="${film ? 'exportVideo' : 'export'}" ${(!film && !chosen.length) || !now.canExport ? 'disabled' : ''}>${icon('Download')}${film ? '导出视频' : `导出 ${chosen.length} 个平台的成品`}</button><small>存到这台电脑，不会自动发布。</small></div></div></div></div>`;
  const seen = $('seen'); if (seen) seen.ontoggle = () => { open.seen = seen.open; };
  fillThumbs(root); if (film) { looks(); recheck(root.querySelector('.dress')); $('info').ontoggle = () => { open.info = $('info')?.open; }; }
}
// 只摆出还没看过的；看过的收起来，没问题的检查不出现。
const open = { seen: false, info: false };
function checks(all, film) {
  const p = S.project, claims = all.claims.map((c, i) => ({ ...c, i })), todo = claims.filter(c => !c.confirmed), photos = all.images.filter(x => x.publicOk === null), seen = claims.filter(c => c.confirmed), sorted = all.images.filter(x => x.publicOk !== null);
  const claim = c => { const memo = c.note || notes.get(noteKey(c)) || ''; return `<div class="claim ${c.confirmed ? '' : 'todo'}"><div><div class="said">${marked(c)}</div>${film ? '' : `<small>${esc([...new Set(c.places.map(placeName))].join('、'))}</small>`}</div>
      <div class="row">${c.confirmed ? `<button class="link plain" data-act="unclaim" data-arg="${c.i}">撤销</button>` : `<button class="btn small" data-act="fix" data-arg="${c.i}">修改</button><button class="btn small primary" data-act="claim" data-arg="${c.i}">属实</button>`}</div>
      <details class="fold memo" ${memo ? 'open' : ''}><summary>记下出处</summary><input type="text" value="${esc(memo)}" placeholder="只给自己看，不会进入成品" data-claim="${c.i}" ${c.confirmed ? 'data-change="claimNote"' : 'data-in="draftNote"'} maxlength="200" aria-label="出处备注"></details></div>`; };
  const photo = ({ assetId, publicOk }) => `<figure class="${publicOk === null ? 'todo' : publicOk ? '' : 'no'}"><img data-asset="${assetId}" alt="${esc(p.assets[assetId].name)}"><figcaption class="row between">${publicOk === null
    ? `<button class="link" data-act="publicOk" data-arg="${assetId}" data-v="1">可公开</button><button class="link plain" data-act="publicOk" data-arg="${assetId}" data-v="0">不可公开</button>`
    : `<span class="${publicOk ? 'green' : 'red'}">${publicOk ? '可公开' : '不可公开'}</span><button class="link plain" data-act="publicOk" data-arg="${assetId}">撤销</button>`}</figcaption></figure>`;
  const tips = [...all.limits.filter(l => l.level === 'warn').map(l => (film ? '' : nameOf(l.platform) + '：') + l.message), ...all.privacy.map(x => (film ? '' : nameOf(x.platform) + '：') + x.message), ...(!film && p.platforms.some(k => p.variants[k].passthrough) ? ['导入的成品图片，图上已有的文字需要人工核对'] : [])];
  const blocks = [
    todo.length && `<div class="block"><div class="row between"><h2>这些说法属实吗？</h2>${todo.length > 1 ? `<button class="link" data-act="claimAll">这 ${todo.length} 处都属实</button>` : ''}</div>${todo.map(claim).join('')}</div>`,
    photos.length && `<div class="block"><div class="row between"><h2>这些图片能公开吗？</h2>${photos.length > 1 ? `<button class="link" data-act="publicAll">这 ${photos.length} 张都可以</button>` : ''}</div><div class="images">${photos.map(photo).join('')}</div></div>`,
    tips.length && `<div class="block"><div class="row"><h2>留意一下</h2></div>${[...new Set(tips)].map(x => `<p class="ochre">${esc(x)}</p>`).join('')}</div>`,
    (seen.length || sorted.length) && `<details class="block fold" id="seen" ${open.seen || sorted.some(x => !x.publicOk) ? 'open' : ''}><summary>${icon('CircleCheck')}看过的 ${seen.length + sorted.length} 处</summary>${seen.map(claim).join('')}${sorted.length ? `<div class="images" style="margin-top:12px">${sorted.map(photo).join('')}</div>` : ''}</details>`
  ].filter(Boolean);
  return blocks.length ? `<div class="card">${blocks.join('')}</div>` : '';
}
// 封面和发布信息：导出前就能看到封面，各平台的标题分开写。
const count = site => { const { n, min, max, ok } = titleFit(titleOf(post(S.project).title, S.project.video.titles, site), site); return `<span class="${ok ? '' : 'red'}">${n} / ${min > 1 ? min + '～' : ''}${max}</span>`; };
const fits = () => { const off = Object.keys(TITLES).filter(k => !titleFit(titleOf(post(S.project).title, S.project.video.titles, k), k).ok); return off.length ? `<span class="ochre">片名用在${off.map(k => TITLES[k][0].replace('短标题', '')).join('、')}上字数不合适</span>` : '<span>标题字数都合适</span>'; };
function dress() {
  const p = S.project, now = coverOf(p), w = post(p), photos = photosOf(p);
  return `<div class="card dress"><div class="face"><canvas id="face" width="540" height="960"></canvas></div><div class="info">
    <div class="field"><label>封面</label><div class="looks">${Object.entries(LOOKS).filter(([k]) => k !== 'photo' || photos.length).map(([k, n]) => `<button data-act="look" data-arg="${k}" aria-pressed="${k === now.look}"><canvas width="135" height="240" data-look="${k}"></canvas>${n}</button>`).join('')}</div></div>
    ${now.look === 'photo' && photos.length > 1 ? `<div class="field"><label for="cp">用哪张照片</label><select id="cp" data-change="coverPhoto">${photos.map((id, i) => `<option value="${id}" ${id === now.assetId ? 'selected' : ''}>第 ${i + 1} 张</option>`).join('')}</select></div>` : ''}
    <div class="field"><label for="cv">封面上的字</label><textarea id="cv" rows="2" maxlength="60" data-in="coverText" placeholder="${esc(w.title)}">${esc(p.video.cover?.text || '')}</textarea></div>
    <div class="field"><label for="tg">话题</label><input type="text" id="tg" data-in="filmTags" maxlength="200" value="${esc(w.tags)}" placeholder="选填，例如 #认知 #成长"></div>
    <details class="fold" id="info" ${open.info ? 'open' : ''}><summary>各平台标题和简介<small id="fits">${fits()}</small></summary><div class="titles">${Object.entries(TITLES).map(([k, [n]]) => `<label for="t-${k}">${n}</label><input type="text" id="t-${k}" data-in="siteTitle" data-site="${k}" maxlength="80" value="${esc(p.video.titles?.[k] || '')}" placeholder="${esc(w.title)}"><small data-count="${k}">${count(k)}</small>`).join('')}
      <label for="ti">简介</label><textarea id="ti" rows="2" data-in="filmIntro" maxlength="1000" placeholder="不填就用旁白全文">${esc(w.summary)}</textarea><small></small></div></details></div></div>`;
}
let drawing = 0, soon;
async function looks() {
  const id = ++drawing, p = S.project, now = coverOf(p), big = document.createElement('canvas'), ctx = big.getContext('2d'); big.width = 1080; big.height = 1920; await fonts();
  const first = p.video.cover?.assetId, shown = photosOf(p).includes(first) ? first : photosOf(p)[0];
  for (const el of [...document.querySelectorAll('[data-look]')].sort((a, b) => (b.dataset.look === now.look) - (a.dataset.look === now.look))) {
    const image = el.dataset.look === 'photo' && shown ? (await preview(p.id, p.assets[shown]).catch(() => null))?.img : null; if (id !== drawing || S.project !== p) return;
    cover(ctx, now.text, { look: el.dataset.look, image }); el.getContext('2d').drawImage(big, 0, 0, el.width, el.height); if (el.dataset.look === now.look) $('face')?.getContext('2d').drawImage(big, 0, 0, 540, 960);
  }
}
// 离开这一块时再刷新核对清单，正在打字时不打断。
const recheck = el => { el.addEventListener('focusout', () => setTimeout(() => { if (el.isConnected && !el.contains(document.activeElement) && !$('modal').open && !isBusy()) render(); }, 300)); };
const redraw = () => { clearTimeout(soon); soon = setTimeout(() => looks().catch(console.error), 200); };
function about() {
  const o = options();
  return `<p class="muted" style="margin-top:8px">会得到：${['竖版视频', o.covers.length + ' 张封面', o.srt && '字幕', o.text && '发布文案', o.voice && '纯旁白'].filter(Boolean).join('、')}${o.burn ? '' : '（底部字幕不放进画面）'}　<button class="link" data-act="settings" data-arg="output">更改</button></p>`;
}
// 一支视频常常同时发几个平台，每个平台各记一条链接。
function filmRow() {
  const p = S.project, r = p.records.video?.[0]; if (!r) return '';
  return `<tr><td><span class="row">${icon('Film')}<b>视频</b><small>${length(r.length)}</small></span></td><td><span class="badge ${r.status === 'manual' ? 'ok' : 'warn'}">${r.status === 'manual' ? '已手动发布' : '已导出，待手动发布'}</span><div>${r.posts.map((x, i) => `<small class="row" style="gap:8px">${VIDEO_SITES[x.site]} ${time(x.publishedAt)}${x.changed ? ' 有改动' : ''}${x.url ? `<button class="link" data-act="openPost" data-arg="${esc(x.url)}">查看原帖</button>` : ''}</small>`).join('')}</div></td><td class="muted">${time(r.exportedAt)}</td>
    <td><span class="row wrap" style="justify-content:flex-end"><button class="link" data-act="playVideo">播放</button><button class="link plain" data-act="copyPost" data-arg="video">复制文案</button><button class="link plain" data-act="openFolder" data-arg="snapshot" data-project="${p.id}" data-snapshot="${r.snapshotId}">打开文件夹</button><button class="btn small" data-act="registerVideo">登记发布</button></span></td></tr>`;
}
function records() {
  const p = S.project, rows = ORDER.filter(k => p.records[k]?.length);
  if (!rows.length && !p.records.video?.length) return '';
  return `<div class="card"><div class="row between"><h2>发布记录</h2><button class="link" data-act="history" data-arg="${p.id}">${icon('History')}历史版本</button></div><table><tr><th>平台</th><th>状态</th><th>时间</th><th></th></tr>${filmRow()}${rows.map(k => {
    const r = p.records[k][0], manual = r.status === 'manual';
    return `<tr><td><span class="row">${logo(k)}<b>${PLATFORMS[k].name}</b></span></td><td><span class="badge ${manual ? 'ok' : 'warn'}">${manual ? '已手动发布' : '已导出，待手动发布'}</span>${r.changed ? ' <small>发布时有改动</small>' : ''}</td><td class="muted">${time(manual ? r.publishedAt : r.exportedAt)}</td>
      <td><span class="row" style="justify-content:flex-end">${r.url ? `<button class="link" data-act="openPost" data-arg="${esc(r.url)}">查看原帖</button>` : ''}<button class="link plain" data-act="copyPost" data-arg="${k}">复制文案</button><button class="link plain" data-act="openFolder" data-arg="snapshot" data-project="${p.id}" data-snapshot="${r.snapshotId}">打开文件夹</button><button class="btn small" data-act="register" data-arg="${k}">${manual ? '修改登记' : '登记发布'}</button></span></td></tr>`; }).join('')}</table></div>`;
}
const local = iso => { const d = iso ? new Date(iso) : new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const postFields = r => `<div class="field"><label>原帖链接（选填）</label><input type="text" name="url" value="${esc(r.url || '')}" placeholder="https://"></div><div class="field"><label>发布时间</label><input type="datetime-local" name="at" value="${local(r.publishedAt)}" required></div>
      <label class="row"><input type="checkbox" class="check" name="changed" ${r.changed ? 'checked' : ''}>发布时在平台上改过内容</label><div class="field"><label>备注（选填）</label><input type="text" name="remark" value="${esc(r.remark || '')}" maxlength="200" placeholder="例如改了标题"></div>`;
function readPost(form) {
  const e = form.elements, url = e.url.value.trim();
  if (url && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) { toast('链接需要以 http 或 https 开头'); return null; }
  if (!e.at.value) { toast('请填写发布时间'); return null; }
  return { url, publishedAt: new Date(e.at.value).toISOString(), changed: e.changed.checked, remark: e.remark.value.trim() };
}

export const actions = {
  look(k) { commit(p => { p.video.cover = { ...p.video.cover, look: k }; }); const output = { ...options(), cover: k }; S.info.settings.output = output; call('saveSettings', { output }).catch(console.error); render(); },
  claim(i, el) {
    const c = current().claims[i], note = el.closest('.claim').querySelector('input').value.trim();
    commit(p => { for (const { key } of c.places) p.reviews.claims[key] = { status: 'ok', note, at: new Date().toISOString(), text: c.text }; }); notes.delete(noteKey(c)); render();
  },
  claimAll() { const list = current().claims.filter(c => !c.confirmed), at = new Date().toISOString(); commit(p => { for (const c of list) for (const { key } of c.places) p.reviews.claims[key] = { status: 'ok', note: notes.get(noteKey(c)) || '', at, text: c.text }; }); render(); },
  publicAll() { const ids = current().images.filter(i => i.publicOk === null).map(i => i.assetId); commit(p => { for (const id of ids) p.assets[id].publicOk = true; }); render(); },
  unclaim(i) { const c = current().claims[i]; notes.set(noteKey(c), c.note); commit(p => { for (const { key } of c.places) delete p.reviews.claims[key]; }); render(); },
  fix(i) {
    const c = current().claims[i], at = c.places[0];
    if (at.platform === 'video') {
      const box = [...document.querySelectorAll('.dress :is(input, textarea)')].find(x => x.value.includes(c.text)), said = v.script(S.project.video).includes(c.text);
      if (box && !said) { const fold = box.closest('details'); if (fold) fold.open = true; box.focus(); const from = box.value.indexOf(c.text); box.setSelectionRange(from, from + c.text.length); box.scrollIntoView({ block: 'center' }); return; }
      video.pick(c.text); S.view = 'video'; return render(); }
    const page = at.pageId !== null;
    Object.assign(S, { view: 'edit', platform: at.platform, tab: 'variant', ...(page && { pageId: at.pageId }) }); render();
    const el = $(page ? { title: 'pt', caption: 'pc', note: 'note' }[at.field] : 'f-' + at.field);
    if (!el) return;
    el.focus(); const from = el.value.indexOf(c.text); if (from >= 0) el.setSelectionRange(from, from + c.text.length);
  },
  publicOk(id, el) { commit(p => { p.assets[id].publicOk = el.dataset.v === undefined ? null : el.dataset.v === '1'; }); render(); },
  async export() {
    const chosen = picked(), state = review(chosen);
    const open = [...state.claims.filter(c => !c.confirmed).map(c => '未确认的说法：' + c.text), ...(n => n ? [`${n} 张图片还没有确认公开授权`] : [])(state.images.filter(i => i.publicOk === null).length), ...state.limits.filter(l => l.level === 'warn').map(l => PLATFORMS[l.platform].name + '：' + l.message), ...m.missingSource(S.project).filter(k => chosen.includes(k)).map(k => PLATFORMS[k].name + '没有文字，只会导出图片')];
    if (open.length && !await modal({ title: '这些项目还没有确认', body: `<p>可以先导出，发布前请自行核对。</p><ul style="margin:0;padding-left:20px">${open.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`, buttons: [['', '返回核对'], ['ok', '仍然导出', true]] })) return;
    const done = await blocking('正在保存…', async say => {
      await ensureSaved();
      const project = structuredClone(S.project), outputs = [], cut = [];
      for (const k of chosen) {
        const out = await build(project, k, (i, n) => say(`正在生成${PLATFORMS[k].name} ${i + 1} / ${n}`));
        if (out.overflow.length) cut.push(`${PLATFORMS[k].name}第 ${out.overflow.join('、')} 张`);
        outputs.push({ platform: k, files: out.files });
      }
      if (cut.length && !await modal({ title: '有图片的文字放不下', body: `<p>${esc(cut.join('；'))}的文字超出画面，成品里会以省略号结尾。</p>`, buttons: [['', '返回修改'], ['ok', '仍然导出', true]] })) return null;
      say('正在写入文件…');
      const result = await call('exportOutputs', project.id, outputs, project.updatedAt);
      commit(p => { for (const k of chosen) m.addRecord(p, k, { snapshotId: result.snapshotId, exportedAt: result.exportedAt, dir: result.dir }); });
      await flush();
      return result;
    });
    if (!done) return;
    render();
    const id = S.project.id;
    if (await modal({ title: `${chosen.length} 个平台的成品已导出`, buttons: [['', '稍后处理'], ['open', '打开文件夹', true]], body: `<p>文件在本机，平台上还没有发布。请逐个上传，发布后回来登记链接。</p><div class="note" style="user-select:text">${esc(done.dir)}</div>${chosen.map(k => `<div class="row">${logo(k)}<b style="width:84px">${PLATFORMS[k].name}</b><span class="muted">${esc(PLATFORMS[k].how)}</span></div>`).join('')}` })) await call('openFolder', 'snapshot', id, done.snapshotId);
  },
  kind(k) { setKind(k); render(); },
  async exportVideo() {
    const state = current(), open = [...state.claims.filter(c => !c.confirmed).map(c => '未确认的说法：' + c.text), ...(n => n ? [`${n} 张图片还没有确认公开授权`] : [])(state.images.filter(i => i.publicOk === null).length), ...state.limits.filter(l => l.level === 'warn').map(l => l.message)];
    if (open.length && !await modal({ title: '这些项目还没有确认', body: `<p>可以先导出，发布前请自行核对。</p><ul style="margin:0;padding-left:20px">${open.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`, buttons: [['', '返回核对'], ['ok', '仍然导出', true]] })) return;
    await ensureSaved();
    if (queue.busy()) { queue.join(S.project); return toast('批量出片还在进行，这支已排到后面。'); }
    const p = structuredClone(S.project), job = { stopped: false }, done = await blocking('正在准备…', say => produce(p, { say, settle: flush, cancelled: () => job.stopped }), () => { job.stopped = true; }).catch(error => { if (!job.stopped) throw error; });
    if (!done) return toast('已取消导出，没有留下半截文件。');
    render();
    if (options().open) await call('openFolder', 'snapshot', p.id, done.snapshotId).catch(error => toast(error.message, 6000));
    const url = URL.createObjectURL(new Blob([done.poster], { type: 'image/jpeg' })), words = done.words, copy = Object.fromEntries([...titlesOf(words.title, words.titles), ['话题', words.tags], ['简介', words.summary], ['正文', words.body]].filter(([, t]) => t.trim()));
    const next = await modal({ title: '视频已导出', wide: true, buttons: [['', '稍后处理'], ['play', '播放'], ['open', '打开文件夹', true]], body: `<div class="made"><img src="${url}" alt="封面"><div><p>${length(done.length)}，${(done.size / 1048576).toFixed(1)} MB。<span class="green">已检查，能正常播放。</span></p>
      <p><b>去平台上传时，点一下就能复制：</b></p>
      <div class="row wrap">${Object.keys(copy).map(k => `<button type="button" class="btn small" data-copy="${k}">${icon('Copy')}复制${k}</button>`).join('')}</div>
      <details class="fold"><summary>文件夹里有 ${done.files.length} 个文件</summary><div class="note" style="user-select:text">${done.files.map(f => `<div>${esc(f)}</div>`).join('')}</div></details><p class="muted">${done.noted ? '已放进作品库。发布后回来登记链接，方便以后查找。' : '成片已写好，但没能记到作品库，请先打开文件夹确认。'}</p></div></div>`,
      ready(form) { form.onclick = async e => { const el = e.target.closest('[data-copy]'); if (!el) return; try { await call('copyText', copy[el.dataset.copy].trim()); el.lastChild.textContent = '已复制'; } catch (error) { toast(error.message, 6000); } }; } });
    URL.revokeObjectURL(url);
    if (next === 'open') await call('openFolder', 'snapshot', p.id, done.snapshotId); if (next === 'play') await call('playVideo', p.id, done.snapshotId);
  },
  async playVideo() { await call('playVideo', S.project.id, S.project.records.video[0].snapshotId); },
  async registerVideo() {
    const r = S.project.records.video[0], old = site => r.posts.find(x => x.site === site), first = Object.keys(VIDEO_SITES).find(k => !old(k)) || 'dy';
    if (await modal({ title: '登记视频发布结果', buttons: [['', '暂不登记'], ['ok', '保存登记', true]], body: `<p class="muted">登记的是导出于 ${time(r.exportedAt)} 的这一版。发了几个平台就登记几次，选已登记的平台可以修改。</p>
      <div class="field"><label>发到哪里</label><select name="site">${Object.entries(VIDEO_SITES).map(([k, n]) => `<option value="${k}" ${k === first ? 'selected' : ''}>${n}${old(k) ? '（已登记）' : ''}</option>`).join('')}</select></div>${postFields(old(first) || {})}`,
    ready(form) { form.elements.site.onchange = () => { const x = old(form.elements.site.value) || {}, e = form.elements; e.url.value = x.url || ''; e.at.value = local(x.publishedAt); e.changed.checked = !!x.changed; e.remark.value = x.remark || ''; }; },
    submit(form) { const got = readPost(form); if (!got) return false; const site = form.elements.site.value; commit(p => { const now = p.records.video.find(x => x.snapshotId === r.snapshotId); now.posts = [...now.posts.filter(x => x.site !== site), { site, ...got }]; now.status = 'manual'; }); } })) { toast('已登记'); render(); }
  },
  async copyPost(k) { const r = S.project.records[k][0], snap = await call('readSnapshot', S.project.id, r.snapshotId); await call('copyText', postText(snap.outputs.find(o => o.platform === k).resolved)); toast('已复制导出时的文案'); },
  async openPost(url) { await call('openPost', url); },
  async register(k) {
    const r = S.project.records[k][0];
    if (await modal({ title: `登记${PLATFORMS[k].name}发布结果`, buttons: [['', '暂不登记'], ['ok', '保存登记', true]], body: `<p class="muted">登记的是导出于 ${time(r.exportedAt)} 的这一版。</p>
      ${postFields(r)}`,
    submit(form) {
      const got = readPost(form); if (!got) return false;
      commit(p => Object.assign(p.records[k][0], { status: 'manual', ...got }));
    } })) { toast('已登记'); render(); }
  }
};
export const inputs = {
  coverText(value) { commit(p => { p.video.cover = { ...p.video.cover, text: value }; }, 'coverText'); redraw(); },
  coverPhoto(id) { commit(p => { p.video.cover = { ...p.video.cover, assetId: id }; }); render(); },
  siteTitle(value, el) { const k = el.dataset.site; commit(p => { p.video.titles = { ...p.video.titles, [k]: value }; }, 'title-' + k); document.querySelector(`[data-count=${k}]`).innerHTML = count(k); $('fits').innerHTML = fits(); },
  filmTags(value) { commit(p => { p.video.tags = value; }, 'filmTags'); }, filmIntro(value) { commit(p => { p.video.intro = value; }, 'filmIntro'); },
  draftNote(value, el) { notes.set(noteKey(current().claims[el.dataset.claim]), value); },
  pick(on, el) { on ? skip.delete(el.value) : skip.add(el.value); render(); },
  claimNote(value, el) { const c = current().claims[el.dataset.claim]; commit(p => { for (const { key } of c.places) p.reviews.claims[key].note = value.trim(); }); }
};

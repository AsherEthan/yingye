import * as m from '../core/model.cjs';
import { ORDER, PLATFORMS, VIDEO_SITES } from '../core/platforms.cjs';
import { reviewState } from '../core/review.cjs';
import { S, commit, flush, ensureSaved, kindOf, setKind } from './state.js';
import { reviewVideo, produce, price } from './produce.js';
import * as v from '../core/video.cjs';
import * as video from './video.js';
import * as queue from './queue.js';
import { build, postText } from './outputs.js';
import { fillThumbs } from './edit.js';
import { $, esc, icon, logo, toast, modal, time, blocking } from './ui.js';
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
  const todoClaims = all.claims.filter(c => !c.confirmed).length, todoImages = all.images.filter(i => i.publicOk !== true).length;
  const errors = now.limits.filter(l => l.level === 'error'), left = now.claims.filter(c => !c.confirmed).length + now.images.filter(i => i.publicOk === null).length;
  const badge = (n, unit) => `<span class="badge ${n ? 'warn' : 'ok'}">${n ? `${n} ${unit}待确认` : '已确认'}</span>`;
  root.innerHTML = `<div class="page scroll"><div class="title"><div class="row between"><h1>核对并导出</h1>${p.video ? `<div class="seg" style="width:190px"><button data-act="kind" data-arg="video" aria-pressed="${film}">视频</button><button data-act="kind" data-arg="post" aria-pressed="${!film}">图文</button></div>` : ''}</div><p>软件只在本地标出要看的位置，内容是否属实由你判断。</p></div><div class="publish"><div style="display:grid;gap:22px">${records()}
  <div class="card"><div class="block"><div class="row"><h2>数字与承诺</h2>${all.claims.length ? badge(todoClaims, '处') : '<span class="badge">没有找到</span>'}</div>
    ${all.claims.map((c, i) => `<div class="claim ${c.confirmed ? '' : 'todo'}"><div><div class="said">${marked(c)}</div><small>${esc([...new Set(c.places.map(placeName))].join('、'))}</small></div>
      <div class="row">${c.confirmed ? `<span class="green row" style="gap:5px">${icon('CircleCheck')}已确认</span><button class="link plain" data-act="unclaim" data-arg="${i}">撤销</button>` : `<button class="btn small" data-act="fix" data-arg="${i}">修改</button><button class="btn small primary" data-act="claim" data-arg="${i}">属实</button>`}</div>
      <input type="text" style="grid-column:1/3" value="${esc(c.note || notes.get(noteKey(c)) || '')}" placeholder="出处备注（选填，不会进入成品）" data-claim="${i}" ${c.confirmed ? 'data-change="claimNote"' : 'data-in="draftNote"'} maxlength="200" aria-label="出处备注"></div>`).join('')}
    ${!film && p.platforms.some(k => p.variants[k].passthrough) ? '<p class="muted" style="margin-top:10px">导入的成品图片，图上已有的文字需要人工核对。</p>' : ''}</div>
  <div class="block"><div class="row"><h2>图片公开授权</h2>${all.images.length ? badge(todoImages, '张') : '<span class="badge">没有图片</span>'}</div><div class="images">${all.images.map(({ assetId, publicOk }) => `<figure class="${publicOk === null ? 'todo' : publicOk ? '' : 'no'}"><img data-asset="${assetId}" alt="${esc(p.assets[assetId].name)}"><figcaption class="row between">${publicOk === null
      ? `<button class="link" data-act="publicOk" data-arg="${assetId}" data-v="1">可公开</button><button class="link plain" data-act="publicOk" data-arg="${assetId}" data-v="0">不可公开</button>`
      : `<span class="${publicOk ? 'green' : 'red'}">${publicOk ? '可公开' : '不可公开'}</span><button class="link plain" data-act="publicOk" data-arg="${assetId}">撤销</button>`}</figcaption></figure>`).join('')}</div></div>
  <div class="block"><div class="row"><h2>${film ? '视频检查' : '平台限制'}</h2></div><div class="limits">${all.limits.map(l => `<div>${mark(l.platform)}<span class="${{ error: 'red', warn: 'ochre', ok: '' }[l.level]}">${esc(l.message)}</span></div>`).join('')}</div></div>
  ${all.privacy.length ? `<div class="block"><div class="row"><h2>隐私提醒</h2></div>${[...new Set(all.privacy.map(x => nameOf(x.platform) + '：' + x.message))].map(x => `<p class="ochre">${esc(x)}</p>`).join('')}</div>` : ''}</div></div>
  <div class="side card"><h2>${all.complete ? '核对完成' : `还有 ${all.total - all.done} 项要看`}</h2><div class="meter" style="margin:12px 0 6px"><i style="width:${all.total ? all.done / all.total * 100 : 0}%"></i></div><small>${all.done} / ${all.total} 项通过</small>
    ${film ? about() : `<h3 style="margin-top:20px">导出哪些平台</h3>` + p.platforms.map(k => `<label class="pick"><input type="checkbox" data-change="pick" value="${k}" ${skip.has(k) ? '' : 'checked'}>${logo(k)}<span class="grow">${PLATFORMS[k].name}</span><small>${{ zh: '中文', en: '英文' }[p.variants[k].lang]}</small></label>`).join('')}
    <div style="display:grid;gap:10px;margin-top:16px">${now.blocked.length ? '<div class="note warn">有图片标为不可公开。' + (film ? '请回到分镜换一张。' : '请移除它，或取消勾选用到它的平台。') + '</div>' : ''}${errors.map(l => `<div class="note warn">${film ? '' : PLATFORMS[l.platform].name + '：'}${esc(l.message)}</div>`).join('')}
    ${!now.blocked.length && !errors.length && left ? `<div class="note">还有 ${left} 项没有确认，也可以先导出，导出前会再列一次。</div>` : ''}
    <button class="btn primary wide" id="export" data-act="${film ? 'exportVideo' : 'export'}" ${(!film && !chosen.length) || !now.canExport ? 'disabled' : ''}>${icon('Download')}${film ? '导出视频' : `导出 ${chosen.length} 个平台的成品`}</button><small>导出到本机文件夹，不会自动发布。</small></div></div></div></div>`;
  fillThumbs(root);
}
function about() {
  const { video } = S.project, voice = S.info.voices.find(x => x.id === video.voice);
  return `<p class="muted" style="margin-top:16px">${video.shots.length} 个镜头，竖版 1080 × 1920<br>配音：${esc(voice?.name || '不能用')}${video.voice.startsWith('mm:') ? `，全部重新配约 ${price([video])} 元` : ''}</p>`;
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
  claim(i, el) {
    const c = current().claims[i], note = el.closest('.claim').querySelector('input').value.trim();
    commit(p => { for (const { key } of c.places) p.reviews.claims[key] = { status: 'ok', note, at: new Date().toISOString(), text: c.text }; }); notes.delete(noteKey(c)); render();
  },
  unclaim(i) { const c = current().claims[i]; notes.set(noteKey(c), c.note); commit(p => { for (const { key } of c.places) delete p.reviews.claims[key]; }); render(); },
  fix(i) {
    const c = current().claims[i], at = c.places[0];
    if (at.platform === 'video') { video.pick(c.text); S.view = 'video'; return render(); }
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
    const p = structuredClone(S.project), done = await blocking('正在准备…', say => produce(p, { say, settle: flush }));
    render();
    if (await modal({ title: '视频已导出', buttons: [['', '稍后处理'], ['open', '打开文件夹', true]], body: `<p>${length(done.length)}，${v.WIDTH} × ${v.HEIGHT}，${(done.size / 1048576).toFixed(1)} MB。同一文件夹里还有封面、字幕和文案。</p><p>${done.noted ? '作品库里已经留下这支成片。平台上还没有发布，上传后回来登记链接。' : '成片已写好，但没能记到作品库，请先打开文件夹确认。'}</p><div class="note" style="user-select:text">${esc(done.dir)}</div>` })) await call('openFolder', 'snapshot', p.id, done.snapshotId);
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
  draftNote(value, el) { notes.set(noteKey(current().claims[el.dataset.claim]), value); },
  pick(on, el) { on ? skip.delete(el.value) : skip.add(el.value); render(); },
  claimNote(value, el) { const c = current().claims[el.dataset.claim]; commit(p => { for (const { key } of c.places) p.reviews.claims[key].note = value.trim(); }); }
};

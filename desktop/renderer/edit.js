import * as m from '../core/model.cjs';
import { ORDER, PLATFORMS, STYLES } from '../core/platforms.cjs';
import { reviewState } from '../core/review.cjs';
import { S, commit, composing } from './state.js';
import * as compose from './compose.js';
import twitter from 'twitter-text';
import { preview, shrink, withOriginal } from './images.js';
import { paint } from './render.js';
import { markup, heading, habits, paragraphs, placements } from './article.js';
import { pageOptions, postText } from './outputs.js';
import { $, esc, icon, logo, toast, modal, blocking } from './ui.js';
import { importFinished } from './importer.js';
import { call } from './bridge.js';
import { render } from './app.js';

const now = () => m.resolve(S.project, S.platform);
const kind = () => PLATFORMS[S.platform].kind;
const langName = { zh: '中文稿', en: '英文稿' };
const current = r => Math.max(0, r.pages.findIndex(p => p.id === S.pageId));
const TEXT = [['title', '标题', 'input'], ['summary', '摘要（选填）', 'area2'], ['body', '正文', 'area'], ['tags', '话题', 'input']];

function linkHint(field) {
  const v = S.project.variants[S.platform], state = m.linkState(S.project, S.platform, field);
  if (field === 'summary') return '';
  if (state === 'linked') return `<span class="hint green">${icon('Link2')}跟随${langName[v.lang]}</span>`;
  if (state === 'own') return `<span class="hint ochre">${icon('PenLine')}已单独编辑</span><button class="link" data-act="relink" data-arg="${field}">重新跟随</button>`;
  return `<span class="hint red">原稿已更新</span><button class="link" data-act="relink" data-arg="${field}" title="用原稿替换这里的文字">改用原稿</button><button class="link plain" data-act="keepText" data-arg="${field}">保留这份</button>`;
}
function limitHint() {
  const r = now(), found = reviewState(S.project, [r]).limits.filter(l => l.level !== 'ok');
  return found.map(l => `<div class="note ${l.level === 'error' ? 'warn' : ''}">${esc(l.message)}</div>`).join('');
}
function textPanel() {
  const p = S.project, source = S.tab === 'source', v = p.variants[S.platform];
  const values = source ? p.sources[S.lang] : now();
  const following = ORDER.filter(k => p.platforms.includes(k) && p.variants[k].lang === S.lang && ['title', 'body', 'tags'].some(f => p.variants[k].text[f].linked));
  const fields = TEXT.filter(([f]) => f !== 'summary' || (!source && S.platform === 'wx')).map(([f, label, type]) => {
    const unused = !source && f === 'title' && (S.platform === 'x' || S.platform === 'ig');
    const attrs = `data-in="text" data-field="${f}" id="f-${f}" aria-label="${label}" placeholder="${{ title: '输入标题', body: '粘贴已经写好的文案，或把文稿拖进来', tags: '#话题一 #话题二', summary: '不填时由公众号后台截取正文' }[f]}"`;
    return `<div class="field"><div class="row wrap between"><label for="f-${f}">${label}</label><span class="row" id="h-${f}" style="gap:8px">${source ? '' : linkHint(f)}</span>${f === 'body' && (source || S.platform === 'wx') ? '<button class="link plain" data-act="bold" title="选中几个字再点。只有公众号会显示加粗，其他平台自动去掉星号">加粗选中的字</button>' : ''}</div>
      ${type === 'input' ? `<input type="text" ${attrs} value="${esc(values[f])}" maxlength="1000">` : `<textarea ${attrs} rows="${type === 'area' ? 9 : 2}" maxlength="50000">${esc(values[f])}</textarea>`}
      ${unused ? `<small>${S.platform === 'x' ? 'X 没有标题，导出时不包含。' : 'Instagram 没有标题，这里只作为封面文字。'}</small>` : ''}</div>`;
  }).join('');
  return `<div class="seg"><button data-act="tab" data-arg="source" aria-pressed="${source}">原稿</button><button data-act="tab" data-arg="variant" aria-pressed="${!source}">${PLATFORMS[S.platform].name}稿</button></div>
    <div class="row between">${source ? `<select data-change="sourceLang" style="width:120px" aria-label="原稿语言"><option value="zh" ${S.lang === 'zh' ? 'selected' : ''}>中文原稿</option><option value="en" ${S.lang === 'en' ? 'selected' : ''}>英文原稿</option></select><small class="green">${following.length ? following.length + ' 个版本跟随中' : '没有版本跟随'}</small>`
      : `<small>使用</small><select data-change="variantLang" style="width:120px" aria-label="使用的稿件"><option value="zh" ${v.lang === 'zh' ? 'selected' : ''}>中文稿</option><option value="en" ${v.lang === 'en' ? 'selected' : ''}>英文稿</option></select><span class="grow"></span>`}</div>
    ${!source && m.missingSource(p).includes(S.platform) ? `<div class="note warn">还没有${langName[v.lang]}。可以切到「原稿」粘贴，或在上面改用${langName[v.lang === 'en' ? 'zh' : 'en']}。</div>` : ''}
    ${fields}${source ? `<div class="row"><button class="link" data-act="lift" data-arg="title">首行用作标题</button><button class="link" data-act="lift" data-arg="tags">提取末尾话题</button></div>` : `<div id="limits">${limitHint()}</div>`}`;
}
function imagePanel() {
  const r = now(), v = S.project.variants[S.platform], at = current(r);
  return `<div class="sep"></div><div class="row between"><h3>图片 <small>${r.pages.length || ''}</small></h3><button class="link" data-act="pickFiles">${icon('Plus')}添加</button></div>
    ${r.pages.length ? `<div class="thumbs">${r.pages.map((p, i) => `<button class="thumb" draggable="true" data-act="page" data-arg="${p.id}" data-i="${i}" aria-pressed="${i === at}" aria-label="第 ${i + 1} 张"><img data-asset="${p.assetId}" alt=""><span class="n">${i ? String(i + 1).padStart(2, '0') : '封面'}</span>${S.project.assets[p.assetId].publicOk === false ? '<span class="badge bad flag">不可公开</span>' : ''}</button>`).join('')}</div>`
      : `<button class="add" data-act="pickFiles">${icon('ImagePlus')}拖入图片或点击选择<small>JPG / PNG / WebP</small></button>`}
    ${S.platform === m.BASE ? '<small>拖动排序。没有单独调整过的平台会一起变。</small>' : v.pagesFrom ? '<small class="green">图序和版式跟随小红书，拖动后改为独立。</small>'
      : `<div class="row between"><small>${v.passthrough ? '导入的成品，图片原样导出。' : '图序已独立，不受其他平台影响。'}</small><button class="link" data-act="follow">重新跟随</button></div>`}`;
}
function stage() {
  const r = now(), p = S.project, i = current(r), page = r.pages[i];
  const tabs = `<div class="tabs"><div class="set" role="group" aria-label="平台">${p.platforms.map(k => `<button data-act="platform" data-arg="${k}" aria-pressed="${k === S.platform}">${logo(k)}${PLATFORMS[k].name}</button>`).join('')}</div><button class="link plain" data-act="platforms">${icon('SlidersHorizontal')}选择平台</button><span class="grow"></span><button class="btn small" data-act="makeVideo">${icon('Film')}${p.video ? '打开视频' : '做成视频'}</button></div>`;
  let main, strip = '';
  if (kind() === 'article') main = '<div class="paper scroll" id="paper"></div>';
  else if (kind() === 'post') main = '<div class="tweet scroll" id="tweet"></div>';
  else if (!page) main = `<div class="empty"><p>图集需要图片，添加后就能看到排版。</p><button class="btn primary" data-act="pickFiles">${icon('ImagePlus')}添加图片</button></div>`;
  else {
    main = `<button class="round" data-act="step" data-arg="-1" aria-label="上一张" ${i ? '' : 'disabled'}>${icon('ChevronLeft')}</button><div class="holder" id="holder"></div><button class="round" data-act="step" data-arg="1" aria-label="下一张" ${i < r.pages.length - 1 ? '' : 'disabled'}>${icon('ChevronRight')}</button>`;
    strip = `<div class="strip"><small>${i + 1} / ${r.pages.length}　${r.passthrough ? '原图尺寸' : `${PLATFORMS[S.platform].width} × ${PLATFORMS[S.platform].height}`}</small><small id="overflow" class="red"></small></div>`;
  }
  return tabs + `<div class="canvas">${main}</div>${strip}`;
}
const tips = r => habits(r).map(t => `<p class="ochre">${esc(t)}</p>`).join('') || '<p class="green">符合排版规则</p>';
function inspector() {
  const r = now(), i = current(r), page = r.pages[i];
  const how = `<div class="sep"></div><div class="note">${esc(PLATFORMS[S.platform].how)}</div>`;
  if (kind() === 'post') return `<div class="head"><h2>短文设置</h2></div><div class="scroll"><div class="field"><div class="row between"><label>字数</label><b id="xcount"></b></div><div class="meter" id="xmeter"><i></i></div></div>
    <p class="muted">按 X 的方式计数：汉字和 emoji 各计 2，网址固定计 23。超出时只提示，不截断，也不拆成多条。</p><div class="sep"></div><h3>配图</h3><p class="muted">使用原比例图片，不叠加文字。超过 5 MB 的图片导出时会压缩。</p>${pageTools(r, i)}${how}</div>`;
  if (kind() === 'article') {
    const count = paragraphs(r.body).length, at = placements(count, r.pages);
    return `<div class="head"><h2>文章配图</h2></div><div class="scroll">${page ? `<small>第 ${i + 1} 张，点左侧图片切换</small><div class="field"><label for="note">图注</label><input type="text" id="note" data-in="page" data-field="note" value="${esc(page.note)}" maxlength="180" placeholder="选填"></div>
      <div class="field"><label for="after">插入位置</label><select id="after" data-change="after"><option value="">自动（第 ${at[i]} 段之后）</option>${Array.from({ length: count + 1 }, (_, n) => `<option value="${n}" ${page.after === n ? 'selected' : ''}>${n ? `第 ${n} 段之后` : '文章开头'}</option>`).join('')}</select></div>${pageTools(r, i)}` : '<p class="muted">添加图片后，可以设置图注和插入位置。</p>'}
      <div class="sep"></div><h3>排版检查</h3><div id="habits">${tips(r)}</div><button class="btn wide" data-act="copyRich">${icon('Copy')}复制图文</button>${how}</div>`;
  }
  if (!page) return `<div class="head"><h2>画面排版</h2></div><div class="scroll"><p class="muted">添加图片后，可以选择版式、填写图上文字和调整取景。</p>${how}</div>`;
  if (r.passthrough) return `<div class="head"><h2>成品图片</h2></div><div class="scroll"><div class="note">这是导入的成品，图片保持原样，不重新排版。图上的文字软件无法检查，请自行核对。</div>${pageTools(r, i)}${how}</div>`;
  const plain = page.style === 'plain';
  return `<div class="head"><h2>画面排版</h2></div><div class="scroll"><div class="row between"><h3>版式</h3><button class="link" data-act="styleAll">应用到全部</button></div>
    <div class="styles">${Object.entries(STYLES).map(([s, label]) => `<button data-act="style" data-arg="${s}" aria-pressed="${s === page.style}"><span class="${s}"></span>${label}</button>`).join('')}</div>
    ${plain ? '<p class="muted">纯图版式不显示文字。</p>' : `<div class="field"><label for="pt">${i ? '本页标题' : '封面标题'}</label><textarea id="pt" rows="2" data-in="page" data-field="title" maxlength="120">${esc(page.title)}</textarea></div>
    <div class="field"><label for="pc">${i ? '配文' : '副标题'}</label><textarea id="pc" rows="2" data-in="page" data-field="caption" maxlength="260">${esc(page.caption)}</textarea></div>
    <div class="row between"><h3>显示栏目名</h3><button class="switch" role="switch" data-act="brand" aria-checked="${r.showBrand}" aria-label="显示栏目名"></button></div>
    ${r.showBrand ? `<input type="text" data-in="kicker" value="${esc(r.kicker)}" maxlength="48" placeholder="栏目名，${r.lang === 'en' ? '英文版' : '中文版'}共用" aria-label="栏目名">` : ''}`}
    <div class="sep"></div><div class="field"><div class="row between"><label for="zoom">图片缩放</label><span><span id="zoomv">${Math.round(page.crop.zoom * 100)}%</span>　<button class="link" data-act="resetCrop">还原</button></span></div><input type="range" id="zoom" min="1" max="2.5" step="0.01" value="${page.crop.zoom}" data-in="zoom"><small>在画面上拖动可调整取景${S.platform === 'ig' ? '。这里是 4:5，不影响小红书' : ''}</small></div>
    ${pageTools(r, i)}${how}</div>`;
}
const pageTools = (r, i) => r.pages.length ? `<div class="row wrap"><button class="btn small" data-act="cover" ${i ? '' : 'disabled'}>${icon('Star')}设为封面</button><button class="btn small" data-act="remove">${icon('Trash2')}移除</button></div>` : '';

export function show(root) {
  if (composing()) { compose.show(root); fillThumbs(root); return; }
  root.innerHTML = `<div class="edit"><section class="rail l"><div class="head row between"><h2>文案与图片</h2><button class="link plain" data-act="importMenu">${icon('FolderInput')}导入素材</button></div><div class="scroll" id="left">${textPanel()}${imagePanel()}</div><div class="foot row">${icon('ShieldCheck')}素材保存在本机，制作不联网</div></section>
    <section class="stage">${stage()}</section><section class="rail r">${inspector()}</section></div>`;
  fillThumbs(root); drawStage(); bindDrag(root);
}
export function fillThumbs(root) {
  const id = S.project.id;
  for (const img of root.querySelectorAll('img[data-asset]')) {
    const asset = S.project.assets[img.dataset.asset];
    preview(id, asset).then(p => { img.src = p.url; }, error => { img.alt = error.message; });
  }
}
let turn = 0;
async function drawStage() {
  const id = ++turn, r = now(), i = current(r), page = r.pages[i], p = S.project;
  if (kind() === 'article') {
    if (!$('paper')) return;
    const loaded = new Map(await Promise.all(r.pages.map(async pg => [pg.id, (await preview(p.id, p.assets[pg.assetId]).catch(() => ({ url: '' }))).url])));
    if (id === turn && $('paper')) { $('paper').innerHTML = heading(r.title) + markup(r, pg => loaded.get(pg.id)); $('habits').innerHTML = tips(r); }
    return;
  }
  if (kind() === 'post') {
    if (!$('tweet')) return;
    $('tweet').innerHTML = `<p>${esc(postText(r)) || '<span class="muted">还没有正文</span>'}</p>${r.pages.length ? `<div class="grid ${r.pages.length === 1 ? 'one' : ''}">${r.pages.map(pg => `<img data-asset="${pg.assetId}" alt="">`).join('')}</div>` : ''}<small>预览仅供参考，图片按原比例导出，不会裁切。</small>`;
    fillThumbs($('tweet'));
    const state = reviewState(p, [r]).limits.find(l => l.code === 'body'), used = weighted(r);
    $('xcount').textContent = used + ' / 280'; $('xcount').className = state ? 'red' : 'green';
    $('xmeter').className = 'meter' + (state ? ' bad' : ''); $('xmeter').firstChild.style.width = Math.min(100, used / 2.8) + '%';
    return;
  }
  if (!page || !$('holder')) return;
  let image;
  try { image = await preview(p.id, p.assets[page.assetId]); } catch (error) { if (id === turn && $('holder')) $('holder').innerHTML = `<div class="note warn">${esc(error.message)}</div>`; return; }
  if (id !== turn || !$('holder')) return;
  if (r.passthrough) { const img = new Image(); img.src = image.url; img.style.cssText = 'max-width:100%;max-height:100%'; $('holder').replaceChildren(img); return; }
  const canvas = $('holder').querySelector('canvas') || document.createElement('canvas');
  const result = paint(canvas, image.img, pageOptions(r, i));
  if (!canvas.isConnected) { $('holder').replaceChildren(canvas); bindPan(canvas); }
  canvas.pan = result.pan; canvas.className = result.pan.x > 1 || result.pan.y > 1 ? 'pan' : '';
  if ($('overflow')) $('overflow').textContent = result.overflow ? '文字放不下，已省略。请精简后再导出。' : '';
}
const weighted = r => twitter.parseTweet(postText(r)).weightedLength;

function bindPan(canvas) {
  let start = null;
  canvas.onpointerdown = event => {
    const r = now(), page = r.pages[current(r)];
    start = { x: event.clientX, y: event.clientY, crop: page.crop, pan: canvas.pan, id: page.id, moved: false };
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = event => {
    if (!start) return;
    const scale = canvas.width / canvas.clientWidth, at = (v, d, pan) => pan > 1 ? Math.min(1, Math.max(0, v - d * scale / pan)) : v;
    const crop = { zoom: start.crop.zoom, x: at(start.crop.x, event.clientX - start.x, start.pan.x), y: at(start.crop.y, event.clientY - start.y, start.pan.y) };
    if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 3) return;
    start.moved = true;
    commit(p => m.setPage(p, S.platform, start.id, { crop }), 'pan' + S.platform + start.id); drawStage();
  };
  canvas.onpointerup = canvas.onpointercancel = () => { start = null; };
}
function bindDrag(root) {
  let from = -1;
  for (const el of root.querySelectorAll('.thumb')) {
    el.ondragstart = event => { from = +el.dataset.i; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', ''); };
    el.ondragover = event => { if (from >= 0) { event.preventDefault(); el.classList.add('over'); } };
    el.ondragleave = () => el.classList.remove('over');
    el.ondragend = () => { from = -1; };
    el.ondrop = event => { if (from < 0) return; event.preventDefault(); event.stopPropagation(); const to = +el.dataset.i; if (to !== from) commit(p => m.movePage(p, S.platform, from, to)); from = -1; render(); };
  }
}
// 打字时只更新预览和提示，不重建输入框，否则会丢光标和输入法状态。
function typed() {
  for (const [f] of TEXT) if ($('h-' + f) && S.tab === 'variant') $('h-' + f).innerHTML = linkHint(f);
  compose.refresh();
  if ($('limits')) $('limits').innerHTML = limitHint();
  drawStage();
}
const selected = () => { const r = now(); return r.pages[current(r)]; };

export const actions = {
  tab(name) { S.tab = name; if (name === 'source') S.lang = S.project.variants[S.platform].lang; render(); },
  platform(k) { S.platform = k; render(); },
  page(id) { S.pageId = id; render(); },
  step(n) { const r = now(); S.pageId = r.pages[current(r) + +n]?.id ?? S.pageId; render(); },
  relink(f) { commit(p => m.relinkText(p, S.platform, f)); render(); },
  keepText(f) { commit(p => m.keepText(p, S.platform, f)); render(); },
  follow() { commit(p => m.followPages(p, S.platform)); render(); },
  lift(what) { let done; commit(p => { done = what === 'title' ? m.firstLineToTitle(p, S.lang) : m.liftTags(p, S.lang); }); if (!done) toast(what === 'title' ? '正文是空的' : '正文末尾没有找到话题'); render(); },
  bold() {
    const el = $('f-body'), a = el.selectionStart, b = el.selectionEnd, text = el.value.slice(a, b), bare = text.trim();
    if (!bare || /[\n*]/.test(bare)) throw new Error('先在正文里选中要加粗的几个字，不要跨段。');
    const on = el.value.slice(a - 2, a) === '**' && el.value.slice(b, b + 2) === '**';
    if (on) el.setRangeText(bare, a - 2, b + 2, 'select'); else el.setRangeText(text.replace(bare, () => `**${bare}**`), a, b, 'select');
    // 选区留在那几个字上，再点一次就能取消。
    const from = el.value.indexOf(bare, Math.max(0, a - 2)); el.setSelectionRange(from, from + bare.length); el.focus(); el.dispatchEvent(new Event('input', { bubbles: true }));
  },
  style(s) { const page = selected(); commit(p => m.setStyle(p, S.platform, s, page.id)); render(); },
  styleAll() { const s = selected().style; commit(p => m.setStyle(p, S.platform, s)); toast(`已把${PLATFORMS[S.platform].name}全部图片设为「${STYLES[s]}」`); render(); },
  brand() { commit(p => { const v = p.variants[S.platform]; v.showBrand = !v.showBrand; }); render(); },
  resetCrop() { const page = selected(); commit(p => m.setPage(p, S.platform, page.id, { crop: {} })); render(); },
  cover() { const r = now(), i = current(r); commit(p => m.movePage(p, S.platform, i, 0)); render(); },
  remove() { const page = selected(), followers = S.platform === m.BASE ? S.project.platforms.filter(k => S.project.variants[k].pagesFrom === m.BASE).map(k => PLATFORMS[k].name) : [];
    commit(p => m.removePage(p, S.platform, page.id)); toast(`已从${[PLATFORMS[S.platform].name, ...followers].join('、')}移除，可以撤销`, 5000); render(); },
  async copyRich() {
    const r = now(), url = new Map(), banned = reviewState(S.project, [r]).blocked.length;
    if (banned) throw new Error(`有 ${banned} 张图片标为不可公开，请先移除再复制。`);
    await blocking('正在复制图文…', async () => {
      for (const pg of r.pages) url.set(pg.id, await withOriginal(S.project.id, S.project.assets[pg.assetId], img => shrink(img, 1600).toDataURL('image/jpeg', .9)));
    });
    await call('copyText', postText(r), markup(r, pg => url.get(pg.id)));
    toast('已复制图文。图片如果没有带过去，请从导出的配图文件夹上传。', 5000);
  },
  async importMenu() {
    await modal({ title: '导入', buttons: [], body: [['pickFiles', 'FolderOpen', '选择文稿和图片', '支持 TXT、MD、DOCX 和 JPG、PNG、WebP'], ['pickFolder', 'Folder', '选择文件夹', '包含子文件夹里的文件'], ['pickFinished', 'Archive', '导入已做好的成品', '保留图片顺序和文字，不重新排版'], ['pickLegacy', 'History', '打开旧工作台草稿', '.zj.json 文件，会新建一个作品']].map(([act, i, label, tip]) => `<button type="button" class="btn wide" style="height:62px;justify-content:flex-start" data-act="closeThen" data-arg="${act}">${icon(i)}<span style="text-align:left">${label}<br><small>${tip}</small></span></button>`).join('') });
  },
  async closeThen(act) {
    $('modal').close();
    if (act !== 'pickFinished') return $({ pickFiles: 'files', pickFolder: 'folder', pickLegacy: 'legacy' }[act]).click();
    await importFinished(); render();
  }
};
export const inputs = {
  text(value, el) { const f = el.dataset.field; commit(p => S.tab === 'source' ? m.setSource(p, S.lang, f, value) : m.setText(p, S.platform, f, value), ['text', S.tab, S.tab === 'source' ? S.lang : S.platform, f].join()); typed(); },
  sourceLang(v) { S.lang = v; render(); },
  variantLang(v) { commit(p => m.setLang(p, S.platform, v)); render(); },
  page(value, el) { const page = selected(); commit(p => m.setPage(p, S.platform, page.id, { [el.dataset.field]: value }), ['page', S.platform, page.id, el.dataset.field].join()); drawStage(); },
  after(value) { const page = selected(); commit(p => m.setPage(p, S.platform, page.id, { after: value === '' ? null : +value })); render(); },
  kicker(value) { commit(p => { p[p.variants[S.platform].lang === 'en' ? 'kickerEn' : 'kicker'] = value; }, 'kicker'); drawStage(); },
  zoom(value) { const page = selected(); $('zoomv').textContent = Math.round(value * 100) + '%'; commit(p => m.setPage(p, S.platform, page.id, { crop: { ...page.crop, zoom: +value } }), 'zoom' + S.platform + page.id); drawStage(); }
};

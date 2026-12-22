// 第一步：贴文案。一篇就选做视频还是做图文，几篇就批量做视频。
import * as v from '../core/video.cjs';
import * as m from '../core/model.cjs';
import { PLATFORMS } from '../core/platforms.cjs';
import { S, commit, setKind, flush, newProject } from './state.js';
import { guessLang } from './importer.js';
import * as queue from './queue.js';
import { $, esc, icon, toast, time } from './ui.js';
import { call } from './bridge.js';
import { render } from './app.js';

// 正文里本来就有分隔线、其实只是一篇的作品。
const whole = new Set();
const source = () => S.project.sources[S.lang];
const pages = () => m.resolve(S.project, m.BASE).pages;
const pieces = () => v.splitScripts(source().body);

function next() {
  const p = S.project, { title, body } = source(), list = pieces(), has = !!body.trim(), some = has || pages().length;
  if (list.length > 1 && !whole.has(p.id)) return `<div class="many"><h2>看到 ${list.length} 篇文案</h2><ol>${list.slice(0, 8).map((s, i) => `<li><b>${esc(s.title || (!i && title) || '没有片名')}</b>　<small>${esc(s.body.slice(0, 36))}…</small></li>`).join('')}</ol>${list.length > 8 ? `<p class="muted">还有 ${list.length - 8} 篇</p>` : ''}
    <div class="row wrap"><button class="btn primary big" data-act="makeBatch">${icon('ListVideo')}批量做成 ${list.length} 支视频</button><button class="link plain" data-act="keepWhole">其实是一篇，不拆开</button></div></div>`;
  const head = !title.trim() && v.splitScripts(body)[0]?.title;
  return `${head && list.length === 1 ? `<div class="note row"><span class="grow">第一行「${esc(head)}」像是标题。</span><button class="link" data-act="lift" data-arg="title">用作标题</button></div>` : ''}
    <div class="choices"><button class="choice" data-act="makeVideo" ${has ? '' : 'disabled'}>${icon('Film')}<b>${p.video ? '打开视频' : '做成视频'}</b><small>${p.video ? '回到分镜，接着改' : '拆成分镜，配音、字幕和封面一起做好'}</small></button>
    <button class="choice" data-act="makePost" ${some ? '' : 'disabled'}>${icon('ImagePlus')}<b>做成图文</b><small>${p.platforms.map(k => PLATFORMS[k].name).join('、')}分别排版</small></button></div>`;
}
export function refresh() { if ($('next')) $('next').innerHTML = next(); }
export function show(root) {
  const { zh, en } = S.project.sources, list = pages(), recent = S.saved === 'new' ? S.works.filter(w => w.platforms).slice(0, 3) : [];
  S.lang = !zh.body.trim() && en.body.trim() ? 'en' : 'zh'; S.tab = 'source';
  root.innerHTML = `<div class="page scroll"><div class="compose"><div class="title"><h1>把文案贴进来</h1><p>一篇可以做成视频，也可以做成图文。一次贴几篇，中间用单独一行的 --- 隔开。</p></div>
    <div class="card"><input type="text" id="f-title" data-in="text" data-field="title" value="${esc(source().title)}" maxlength="1000" placeholder="标题（选填）" aria-label="标题">
      <textarea id="f-body" data-in="text" data-field="body" rows="11" maxlength="50000" placeholder="在这里粘贴正文，或把文稿和图片拖进来" aria-label="正文">${esc(source().body)}</textarea>
      <div class="pics">${list.map((p, i) => `<span class="thumb" aria-label="第 ${i + 1} 张"><img data-asset="${p.assetId}" alt=""></span>`).join('')}<button class="link" data-act="pickFiles">${icon('ImagePlus')}${list.length ? '再加图片' : '加图片或文稿（选填）'}</button></div></div>
    <div id="next">${next()}</div>
    ${recent.length ? `<div class="recent"><h3>接着上次的做</h3>${recent.map(w => `<button class="link plain" data-act="open" data-arg="${w.id}">${icon(w.video ? 'Film' : 'FileText')}<span>${esc(w.name)}</span><small>${time(w.updatedAt)}</small></button>`).join('')}</div>` : ''}
    <div class="row wrap other"><button class="link plain" data-act="pickFolder">选择文件夹</button><button class="link plain" data-act="pickFinished">导入已做好的成品</button><button class="link plain" data-act="pickLegacy">打开旧工作台草稿</button><button class="link plain" data-act="demo">看示例作品</button></div></div></div>`;
}
export const actions = {
  keepWhole() { whole.add(S.project.id); refresh(); },
  makePost() {
    const p = S.project, { zh, en } = p.sources;
    commit(q => {
      // 贴的是英文稿，就放到英文原稿里，免得中文平台拿到英文。
      if (zh.body.trim() && !en.body.trim() && guessLang(zh.body) === 'en') for (const f of m.FIELDS) { m.setSource(q, 'en', f, zh[f]); m.setSource(q, 'zh', f, ''); }
      if (q.name === '未命名作品') q.name = (source().title.trim() || v.strip(source().body.trim().split('\n')[0]) || en.title || v.strip(en.body.trim().split('\n')[0])).slice(0, 24) || q.name;
    });
    S.lang = en.body.trim() && !zh.body.trim() ? 'en' : 'zh'; S.platform = p.platforms.find(k => p.variants[k].lang === S.lang) || p.platforms[0]; S.tab = 'source';
    setKind('post'); S.view = 'edit'; render();
  },
  async makeBatch() {
    const p = S.project, list = pieces(), title = source().title.trim();
    if (title && !list[0].title) list[0].title = title;
    const left = await queue.addBatch(list, p.house); if (!left) return;
    // 每篇都成了单独的作品，这份合在一起的草稿不再需要；没加进去的几篇留着。
    if (left.length) commit(q => { m.setSource(q, S.lang, 'title', ''); m.setSource(q, S.lang, 'body', queue.joined(left)); });
    else {
      // 只收走纯粹用来贴多篇的临时稿；还有另一种语言、话题、图片或视频的，原样留着。
      const other = p.sources[S.lang === 'zh' ? 'en' : 'zh'], spare = !p.video && !pages().length && !Object.keys(p.assets).length && !Object.keys(p.records).length && ![other.title, other.body, other.tags, source().tags].some(t => t.trim());
      if (pages().length) toast('图片没有带进批量作品，可以打开单支再添加。', 6000);
      if (spare && await flush()) { newProject(); await call('trash', p.id).catch(console.error); }
    }
    S.view = 'queue'; render();
  }
};

import '../../local-studio/import.js';
import * as m from '../core/model.cjs';
import { migrate, readLegacy } from '../core/migrate.cjs';
import { ORDER, PLATFORMS } from '../core/platforms.cjs';
import { S, commit, ensureSaved, newProject, leave, openProject } from './state.js';
import { call } from './bridge.js';
import { measure } from './images.js';
import { esc, modal, toast, blocking } from './ui.js';

const isImage = f => /\.(jpe?g|png|webp)$/i.test(f.name), isText = f => /\.(txt|md|docx)$/i.test(f.name);
const byName = (a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
const readText = file => globalThis.StudioImport.readText(file);
export const guessLang = text => (text.match(/\p{Script=Han}/gu) || []).length * 4 > text.replace(/\s/g, '').length ? 'zh' : 'en';

async function store(projectId, name, bytes) {
  const size = await measure(bytes);
  const { hash, ext, bytes: length } = await call('addAsset', projectId, { name, bytes });
  return { hash, ext, bytes: length, name, ...size };
}
// 单张失败不影响其他图片，最后一起说明。
async function storeImages(files, say) {
  const assets = [], failed = [];
  if (files.length) await ensureSaved();
  for (const [i, file] of files.entries()) {
    say(`正在导入图片 ${i + 1} / ${files.length}`);
    try { assets.push(await store(S.project.id, file.name, new Uint8Array(await file.arrayBuffer()))); } catch (error) { failed.push(file.name + '：' + error.message); }
  }
  return { assets, failed };
}
async function place(texts) {
  const p = S.project;
  if (texts.length === 1 && !p.sources[guessLang(texts[0].text)].body.trim()) return [guessLang(texts[0].text)];
  const targets = [['zh', '中文原稿'], ['en', '英文原稿'], ...ORDER.map(k => ['v:' + k, PLATFORMS[k].name + '稿（独立编辑）']), ['', '不导入']];
  let result = null;
  await modal({ title: '这些文稿放在哪里？', wide: true, buttons: [['', '取消'], ['ok', '导入', true]], body: `<p class="muted">选中的位置如果已有文字，会被替换，可以撤销。</p>` + texts.map((t, i) => {
    const auto = texts.length === 1 ? guessLang(t.text) : (targets.find(([v]) => v.startsWith('v:') && t.name.includes(PLATFORMS[v.slice(2)].name)) || [i ? '' : guessLang(t.text)])[0];
    return `<div class="note"><div class="row between"><b>${esc(t.name)}</b><select name="t${i}" style="width:210px">${targets.map(([v, label]) => `<option value="${v}" ${v === auto ? 'selected' : ''}>${label}</option>`).join('')}</select></div><p class="muted" style="margin-top:6px">${esc(t.text.trim().slice(0, 90))}…</p></div>`; }).join(''),
  submit(form) {
    const picked = texts.map((_, i) => form.elements['t' + i].value), used = picked.filter(Boolean);
    if (new Set(used).size !== used.length) { toast('两份文稿不能放在同一个位置'); return false; }
    result = picked;
  } });
  return result;
}
export const importFiles = files => blocking('正在读取文件…', say => addFiles(files, say));
async function addFiles(files, say) {
  const texts = [], failed = [], ignored = files.filter(f => !isImage(f) && !isText(f)).length;
  for (const file of files.filter(isText).sort(byName)) try { texts.push({ name: file.name, text: await readText(file) }); } catch (error) { failed.push(file.name + '：' + error.message); }
  const where = texts.length ? await place(texts) : [];
  if (!where) return;
  const images = await storeImages(files.filter(isImage).sort(byName), say);
  failed.push(...images.failed);
  if (where.some(Boolean) || images.assets.length) commit(p => {
    texts.forEach(({ text }, i) => {
      if (where[i].startsWith('v:')) m.ownText(p, where[i].slice(2), 'body', text);
      else if (where[i]) m.setSource(p, where[i], 'body', text);
    });
    const ids = m.addPages(p, images.assets.map(a => m.addAsset(p, a)));
    if (p.name === '未命名作品') p.name = (texts[0]?.text.trim().split('\n')[0].replace(/^#+\s*/, '').slice(0, 24)) || p.name;
    if (ids.length) S.pageId ||= ids[0];
  });
  const lang = where.find(w => w === 'zh' || w === 'en');
  if (lang) { S.tab = 'source'; S.lang = lang; }
  if (failed.length) await modal({ title: '有文件没有导入', body: failed.map(f => `<p>${esc(f)}</p>`).join('') });
  else if (!where.some(Boolean) && !images.assets.length) toast('没有找到可导入的文件。支持 JPG、PNG、WebP、TXT、MD、DOCX。');
  else toast(`已导入 ${images.assets.length} 张图片、${where.filter(Boolean).length} 份文稿${ignored ? `，忽略 ${ignored} 个其他文件` : ''}`);
}
export const importFolder = files => importFiles(files);

export async function importFinished() {
  let job = null;
  await modal({ title: '导入已做好的成品', wide: true, buttons: [['', '取消'], ['ok', '导入', true]], body: `
    <p class="muted">图片按文件名编号排列，保持原样，不重新排版、不配字、不裁切。文字直接成为这个平台的独立稿件。</p>
    <div class="field"><label>用于哪个平台</label><select name="platform">${ORDER.map(k => `<option value="${k}" ${k === S.platform ? 'selected' : ''}>${PLATFORMS[k].name}</option>`).join('')}</select></div>
    <div class="field"><label>成品图片</label><input type="file" name="images" multiple accept=".jpg,.jpeg,.png,.webp"></div>
    <div class="field"><label>标题（选填）</label><input type="text" name="title"></div>
    <div class="field"><label>正文</label><textarea name="body" rows="6"></textarea></div><div class="field"><label>话题（选填）</label><input type="text" name="tags"></div>`,
  submit(form) {
    const e = form.elements;
    const next = { platform: e.platform.value, files: [...e.images.files].filter(isImage).sort(byName), title: e.title.value, body: e.body.value, tags: e.tags.value };
    if (!next.files.length && !next.body.trim()) { toast('请选择图片或填写正文'); return false; }
    job = next;
  } });
  if (!job) return;
  const { assets, failed } = await blocking('正在导入成品…', say => storeImages(job.files, say));
  // 成品缺一张就不是原来的成品了，不做部分导入。
  if (failed.length) return modal({ title: '成品没有导入', body: `<p>有图片无法读取，为避免顺序出错，本次没有改动作品。</p>` + failed.map(f => `<p>${esc(f)}</p>`).join('') });
  commit(p => { p.kind = 'post'; m.importFinished(p, job.platform, { ...job, assetIds: assets.map(a => m.addAsset(p, a)) }); if (p.name === '未命名作品' && job.title) p.name = job.title.slice(0, 24); });
  Object.assign(S, { platform: job.platform, tab: 'variant', pageId: null });
  toast('成品已导入，可以直接去核对并导出');
}

export async function importLegacy(file) {
  let data;
  try { data = readLegacy(JSON.parse(await file.text())) && JSON.parse(await file.text()); } catch { throw new Error('无法识别这个草稿。请选择旧工作台「保存草稿」得到的 .zj.json 文件。'); }
  let lang = '';
  await modal({ title: '导入旧草稿', buttons: [['', '取消'], ['ok', '导入', true]], body: `<p>会新建一个作品，原来的草稿文件不会改动。</p>
    <div class="field"><label>原文是哪种语言</label><select name="lang"><option value="zh" ${guessLang(data.source || data.xhs.body) === 'zh' ? 'selected' : ''}>中文</option><option value="en" ${guessLang(data.source || data.xhs.body) === 'en' ? 'selected' : ''}>英文</option></select></div>
    <div class="note">小红书和公众号的文字会按「独立编辑」保留。旧草稿里的图片是压缩过的副本，需要高清图时请重新导入原图。</div>`, submit(form) { lang = form.elements.lang.value; } });
  if (!lang) return;
  await blocking('正在导入旧草稿…', () => bringLegacy(data, lang));
  S.view = 'edit';
  toast('旧草稿已导入为新作品');
}
async function bringLegacy(data, lang) {
  await leave();
  const shell = m.createProject({ name: '正在导入旧草稿' });
  const saved = await call('save', shell);
  try {
    const project = await migrate(data, { lang, id: shell.id, now: shell.createdAt, addAsset: ({ src, name }) => store(shell.id, name, Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), c => c.charCodeAt(0))) });
    await call('save', project, { expectedUpdatedAt: saved.updatedAt });
  } catch (error) { await call('trash', shell.id).catch(() => {}); throw error; }
  await openProject(shell.id);
}

export const loadDemo = () => blocking('正在准备示例…', makeDemo);
async function makeDemo() {
  if (S.saved !== 'new') await leave();
  newProject();
  const assets = [];
  await ensureSaved();
  for (const name of ['cover.jpg', '2.jpg', '3.jpg', '4.jpg']) assets.push(await store(S.project.id, name, new Uint8Array(await (await fetch('demo/' + name)).arrayBuffer())));
  commit(p => {
    Object.assign(p, { name: '先想一遍，再问 AI', demo: true, kicker: 'AI 使用手记', kickerEn: 'Notes on AI' });
    const set = (lang, title, body, tags) => { m.setSource(p, lang, 'title', title); m.setSource(p, lang, 'body', body); m.setSource(p, lang, 'tags', tags); };
    set('zh', '先想一遍，再问 AI', '遇到问题，很多人会直接打开 AI。答案来得很快，自己的想法却还没有成形。\n\n可以换个顺序：先写下自己的判断，再让 AI 来挑毛病。用哪一版，由你决定。', '#AI工具 #思考方式 #工作方法');
    set('en', 'Think First, Then Ask AI', 'When a question comes up, it is easy to open an AI tool right away. The answer arrives before your own view has taken shape.\n\nTry a different order: write down what you think, then ask AI to find the gaps. You decide which version to keep.', '#AItools #thinking');
    const pages = m.addPages(p, assets.map(a => m.addAsset(p, a)));
    const zh = [['', '把判断留在自己手里'], ['先写下想法', '不用完整，几行就够'], ['再让 AI 挑毛病', '看它指出了哪些遗漏'], ['最后自己决定', '改哪里、留哪里，你说了算']];
    const en = [['', 'Keep the judgement in your own hands'], ['Write it down first', 'A few rough lines will do'], ['Ask AI for the gaps', 'See what you left out'], ['Make the call yourself', 'Keep what works, drop the rest']];
    pages.forEach((id, i) => {
      m.setPage(p, 'xhs', id, { ...(i && { title: zh[i][0] }), caption: zh[i][1], note: zh[i][1] });
      for (const k of ['ig', 'tt']) m.setPage(p, k, id, { ...(i && { title: en[i][0] }), caption: en[i][1] });
    });
    m.setStyle(p, 'xhs', 'paper');
    m.setText(p, 'x', 'body', 'Think first, then ask AI.\n\nWrite down your own view, let AI find the gaps, and decide for yourself what to keep.');
    p.kind = 'post'; S.pageId = pages[0]; S.tab = 'variant';
  });
  S.view = 'edit';
}

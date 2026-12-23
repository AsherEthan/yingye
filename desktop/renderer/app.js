import * as m from '../core/model.cjs';
import { ORDER, PLATFORMS } from '../core/platforms.cjs';
import { S, commit, flush, leave, newProject, onSave, undo, redo, composing, kindOf, resume } from './state.js';
import { call } from './bridge.js';
import { $, esc, icon, logo, toast, modal, isBusy, ask } from './ui.js';
import * as edit from './edit.js';
import * as compose from './compose.js';
import * as publish from './publish.js';
import * as library from './library.js';
import * as video from './video.js';
import * as queue from './queue.js';
import * as tune from './tune.js';
import * as outset from './outset.js';
import * as service from './service.js';
import { importFiles, importFolder, importFinished, importLegacy, loadDemo } from './importer.js';

const views = { edit, publish, library, video, queue };
let shown = '';

function top() {
  const p = S.project, editing = S.view === 'edit', first = editing && composing(), batch = `<button class="btn" data-act="go" data-arg="queue">${icon('ListVideo')}${queue.label()}</button>`;
  const status = { saved: '已保存到本机', saving: '正在保存…', new: '新作品', error: '保存失败，点此重试' }[S.saved];
  $('top').innerHTML = `<div class="brand"><img src="logo.svg" alt="">映页</div>
    ${S.view === 'queue' ? `<strong>批量出片</strong><span class="grow"></span><button class="btn" data-act="go" data-arg="edit">${icon('ChevronLeft')}返回制作</button>` + queue.buttons() : S.view === 'library' ? '<strong>作品库</strong><span class="grow"></span><button class="btn primary" data-act="new">' + icon('Plus') + '新建作品</button>' : `
    <input type="text" class="name" data-in="name" value="${esc(p.name)}" maxlength="60" aria-label="作品名称">
    <span class="row" style="gap:2px" title="同一专题的作品会在作品库里归在一起">${icon('FolderClosed')}<input type="text" class="house" data-in="house" value="${esc(p.house)}" maxlength="60" placeholder="所属专题（选填）" list="houses" aria-label="所属专题"></span>
    <datalist id="houses">${[...new Set(S.houses)].map(h => `<option value="${esc(h)}">`).join('')}</datalist>
    <button class="link plain" id="saved" data-act="retrySave" ${S.saved === 'error' ? '' : 'disabled'}>${status}</button>
    ${p.demo ? '<span class="badge warn">示例作品</span>' : ''}<span class="grow"></span>
    ${first ? batch : ''}${editing ? `<button class="btn" data-act="ai">${icon('Sparkles')}AI 写稿</button>
      <button class="icon" data-act="undo" title="撤销" aria-label="撤销" ${S.undo.length ? '' : 'disabled'}>${icon('Undo2')}</button><button class="icon" data-act="redo" title="重做" aria-label="重做" ${S.redo.length ? '' : 'disabled'}>${icon('Redo2')}</button>
      ${first ? '' : `<button class="btn primary" data-act="go" data-arg="publish">${icon('Download')}核对并导出</button>`}` : S.view === 'video' ? `${batch}<button class="btn" data-act="go" data-arg="edit">${icon('PenLine')}改文案</button><button class="btn primary" data-act="go" data-arg="publish">${icon('Download')}核对并导出</button>`
      : `<button class="btn" data-act="new">${icon('Plus')}做下一篇</button><button class="btn" data-act="go" data-arg="edit">${icon('ChevronLeft')}返回制作</button>`}`}`;
  nav();
}
export function nav() {
  const item = (view, name, label) => `<button data-act="go" data-arg="${view}" ${S.view === view || (view === 'edit' && ['video', 'queue'].includes(S.view)) ? 'aria-current="page"' : ''}>${icon(name)}${label}</button>`;
  $('nav').innerHTML = item('edit', 'PanelsTopLeft', '制作') + item('publish', 'Send', '发布') + item('library', 'FolderClosed', '作品库') + `<span class="space"></span>${queue.left() ? `<button id="jobs" data-act="go" data-arg="queue" title="正在后台出片">${icon('ListVideo')}剩 ${queue.left()} 支</button>` : ''}<button data-act="settings">${icon('Settings')}设置</button>`;
}
export function render() {
  if (S.view !== 'video') video.quit();
  const old = $('view').querySelector('.page'), keep = shown === S.view && old ? old.scrollTop : 0;
  top();
  views[S.view].show($('view'));
  if (keep && $('view').querySelector('.page')) $('view').querySelector('.page').scrollTop = keep;
  shown = S.view;
}
let trip = 0;
async function go(view) {
  const mine = ++trip;
  if (view === 'library' || view === 'queue') { await flush(); await library.load(); if (view === 'queue') await queue.load(); }
  // 读取期间又点了别处，或开始了导出，就不再切过去。
  if (mine !== trip || isBusy()) return;
  // 回到制作时，停在这个作品做到的那一步；从分镜再点一次才是改文案。
  if (view === 'edit' && !['edit', 'video'].includes(S.view)) resume(); else S.view = view;
  render();
}
onSave(() => { const el = $('saved'); if (el) { el.textContent = { saved: '已保存到本机', saving: '正在保存…', new: '新作品', error: '保存失败，点此重试' }[S.saved]; el.disabled = S.saved !== 'error'; }
  for (const name of ['undo', 'redo']) { const button = document.querySelector(`#top [data-act="${name}"]`); if (button) button.disabled = !S[name].length; } });

async function settings(page) {
  page = ['ai', 'voice', 'output'].includes(page) ? page : 'base'; let done, kept, linked;
  const trash = await call('listTrash');
  const info = S.info = await call('info');
  await modal({ title: '设置', wide: true, buttons: [['ok', '完成', true]], body: `<div class="seg">${[['base', '常规'], ['ai', 'AI 服务'], ['voice', '配音'], ['output', '导出']].map(([k, n]) => `<button type="button" data-page="${k}" aria-pressed="${k === page}">${n}</button>`).join('')}</div><div class="db pages" id="set-base">
    <div class="field"><label>作品和原图保存在</label><div class="row"><span class="grow muted" style="user-select:text">${esc(info.root)}</span><button type="button" class="btn small" data-act="openFolder" data-arg="data">打开</button></div><small>换电脑或备份时，复制整个文件夹即可。</small></div>
    <div class="field"><label>回收站</label>${trash.length ? trash.map(t => `<div class="row"><span class="grow">${esc(t.name || t.id)}</span><button type="button" class="link" data-act="restore" data-arg="${esc(t.id)}">恢复</button></div>`).join('') : '<p class="muted">没有已删除的作品。</p>'}</div>
    <small>映页 ${esc(info.version)}　除了你在「AI 服务」里连接的写稿和配音，软件不联网，也不会自动发布。</small></div><div class="db pages" id="set-ai">${service.html()}</div><div class="db pages" id="set-voice">${tune.html()}</div><div class="db pages" id="set-output">
    <div class="field"><label>成品导出到</label><div class="row"><span class="grow muted" style="user-select:text">${esc(info.settings.exportRoot)}</span><button type="button" class="btn small" data-act="chooseExport">更改</button><button type="button" class="btn small" data-act="openFolder" data-arg="export">打开</button></div></div>
    ${outset.html()}</div>`,
    ready(form) {
      done = tune.mount(); kept = outset.mount(); linked = service.mount();
      const turn = k => { for (const b of form.querySelectorAll('[data-page]')) { b.setAttribute('aria-pressed', b.dataset.page === k); $('set-' + b.dataset.page).hidden = b.dataset.page !== k; } form.querySelector('.db').scrollTop = 0; };
      for (const b of form.querySelectorAll('[data-page]')) b.onclick = () => turn(b.dataset.page); turn(page);
    } });
  await done(); await kept(); await linked(); if (S.view === 'video' || S.view === 'publish') render();
}
async function platforms() {
  const p = S.project;
  const value = await modal({ title: '做成哪些平台的版本？', wide: true, buttons: [['', '取消'], ['ok', '完成', true]], body: `
    <p class="muted">只制作勾选的版本。取消勾选不会删除已编辑的内容。</p><table><tr><th>平台</th><th>成品</th><th>使用稿件</th></tr>${ORDER.map(k => `<tr><td><label class="row"><input type="checkbox" class="check" name="p" value="${k}" ${p.platforms.includes(k) ? 'checked' : ''}>${logo(k)}<b>${PLATFORMS[k].name}</b></label></td>
      <td class="muted">${{ gallery: `图集 ${PLATFORMS[k].width} × ${PLATFORMS[k].height}`, article: '长文与配图', post: '短文与原比例配图' }[PLATFORMS[k].kind]}</td>
      <td style="text-align:left"><select name="lang-${k}" aria-label="${PLATFORMS[k].name}使用的稿件"><option value="zh" ${p.variants[k].lang === 'zh' ? 'selected' : ''}>中文稿</option><option value="en" ${p.variants[k].lang === 'en' ? 'selected' : ''}>英文稿</option></select></td></tr>`).join('')}</table>
    <div class="note">六个平台目前都是导出后手动发布。没有英文稿时会提示你，不会自动翻译。</div>`,
  submit(form) {
    const picked = [...form.querySelectorAll('[name=p]:checked')].map(i => i.value);
    if (!picked.length) { toast('至少选择一个平台'); return false; }
    commit(p => { m.setPlatforms(p, picked); for (const k of ORDER) m.setLang(p, k, form.elements['lang-' + k].value); });
    if (!picked.includes(S.platform)) S.platform = S.project.platforms[0];
    S.info.settings.platforms = picked;
    call('saveSettings', { platforms: picked }).catch(() => {});
  } });
  if (value) render();
}
async function ai() {
  // 没连过就直接带到该填的地方。
  if (!S.info.ai.ready) { toast('先连接一个 AI 服务，就能帮你写稿', 5000); return settings('ai'); }
  const { name, model, use } = S.info.ai, own = use === 'ollama';
  const source = [S.project.sources.zh.title, S.project.sources.zh.body, S.project.sources.zh.tags].filter(Boolean).join('\n\n');
  let draft = null;
  const sent = await modal({ title: 'AI 写稿', wide: true, buttons: [['', '取消'], ['send', '确认发送', true]], body: `
    <div class="note warn">点「确认发送」后，下面两段文字会${use === 'claude-code' ? '通过本机 Claude Code 发送到 Anthropic 的云端模型，可能产生费用' : own ? `交给本机的 ${esc(model)}，不离开这台电脑` : `发送给 ${esc(name)}（${esc(model)}），按对方的价格收费`}。图片、文件路径和现有平台稿不会发送。请先删去姓名、电话、地址和门禁信息。</div>
    <div class="field"><label>将发送的原文</label><textarea name="source" rows="9" maxlength="12000">${esc(source)}</textarea><small>这里的删改不影响左侧原稿。</small></div>
    <div class="field"><label>写作要求（选填）</label><textarea name="instruction" rows="2" maxlength="600"></textarea></div>`,
  async submit(form) {
    if (!form.elements.source.value.trim()) { toast('请先填写原文'); return false; }
    const button = form.querySelector('.btn.primary'); button.disabled = true; button.textContent = '正在生成…';
    try { draft = await call('writeWithAi', { source: form.elements.source.value, instruction: form.elements.instruction.value }); }
    catch (error) { toast(error.message, 6000); button.disabled = false; button.textContent = '重新发送'; return false; }
  } });
  if (!sent || !draft) return;
  const show = (k, d) => `<label class="note" style="display:block"><span class="row"><input type="checkbox" class="check" name="use" value="${k}">${logo(k)}<b>${PLATFORMS[k].name}候选稿</b></span><p style="white-space:pre-wrap;user-select:text;margin-top:8px">${esc([d.title, d.body, d.tags].filter(Boolean).join('\n\n'))}</p></label>`;
  await modal({ title: '选择要采纳的候选稿', wide: true, buttons: [['', '都不采纳'], ['ok', '采纳勾选的', true]], body: `<p class="muted">采纳后只替换对应平台稿，可以撤销。数据、人名、引语等信息请自行核对。</p>${show('xhs', draft.xhs)}${show('wx', draft.wx)}`,
    submit(form) { commit(p => { for (const i of form.querySelectorAll('[name=use]:checked')) for (const [f, v] of Object.entries(draft[i.value])) m.setText(p, i.value, f, v); }); } });
  render();
}

const actions = {
  async minimaxSave(_, el) {
    const input = { key: $('mm-key').value, region: $('mm-region').value, model: $('mm-model').value }; el.disabled = true; el.textContent = '正在验证…';
    try { await call('minimaxSave', input); input.key = $('mm-key').value = ''; if (!S.info.minimax.ready) await call('saveSettings', { voice: '' }); S.info = await call('info'); video.forget(); } catch (error) { el.disabled = false; el.textContent = '保存并验证'; throw error; }
    $('modal').close(); render(); toast('MiniMax 已连接，新做的视频默认用它配音。已有的视频可以在右侧换声音。', 7000);
  },
  async minimaxRemove() { if (!await ask('移除 MiniMax 密钥', '密钥会从这台电脑删除。选了 MiniMax 声音的视频，要换成别的声音才能再配音。', '移除')) return; await call('minimaxRemove'); video.forget(); S.info = await call('info'); render(); toast('密钥已移除'); },
  go: go, settings, platforms, ai,
  retrySave: () => flush(),
  undo: () => { undo(); render(); }, redo: () => { redo(); render(); },
  async new() { await leave(); newProject(); S.view = 'edit'; render(); },
  async demo() { await loadDemo(); render(); },
  pickFiles: () => $('files').click(), pickFolder: () => $('folder').click(), pickLegacy: () => $('legacy').click(),
  async pickFinished() { await importFinished(); render(); },
  async openFolder(kind, el) { await call('openFolder', kind, el.dataset.project, el.dataset.snapshot); },
  async chooseExport() { S.info.settings = await call('chooseExportRoot'); $('modal').close(); await settings('output'); },
  async restore(id) { await call('restore', id); $('modal').close(); toast('作品已恢复'); await go('library'); },
  ...edit.actions, ...compose.actions, ...publish.actions, ...library.actions, ...video.actions, ...queue.actions
};
const inputs = {
  name: v => commit(p => { p.name = v; }, 'name'), house: v => commit(p => { p.house = v.trim(); }, 'house'),
  ...edit.inputs, ...publish.inputs, ...library.inputs, ...video.inputs, ...queue.inputs
};
const report = error => { console.error(error); toast(error.message || '操作没有完成', 6000); };
document.addEventListener('click', async event => {
  const el = event.target.closest('[data-act]');
  if (!el || el.disabled) return;
  try { await actions[el.dataset.act](el.dataset.arg, el); } catch (error) { report(error); }
});
for (const type of ['input', 'change']) document.addEventListener(type, event => {
  const el = event.target.closest(type === 'input' ? '[data-in]' : '[data-change]');
  if (!el) return;
  try { inputs[type === 'input' ? el.dataset.in : el.dataset.change](el.type === 'checkbox' ? el.checked : el.value, el)?.catch?.(report); } catch (error) { report(error); }
});
const chosen = (id, use) => { $(id).onchange = async () => { const files = [...$(id).files]; $(id).value = ''; if (files.length) try { await use(files); render(); } catch (error) { render(); report(error); } }; };
// 制作页一次放进几篇文稿，先问是不是要各做一支视频。
async function bring(files) {
  if (S.view === 'queue') return queue.addFiles(files);
  const texts = files.filter(f => /\.(txt|md|docx)$/i.test(f.name));
  if (composing() && texts.length > 1 && texts.length === files.length) {
    const how = await modal({ title: `放进了 ${texts.length} 篇文稿`, buttons: [['', '取消'], ['one', '放进这一个作品'], ['many', `各做一支视频`, true]], body: texts.map(f => `<p>${esc(f.name)}</p>`).join('') });
    if (!how) return;
    if (how === 'many') { await queue.addFiles(files); return go('queue'); }
  }
  return importFiles(files);
}
chosen('files', bring); chosen('folder', importFolder); chosen('legacy', files => importLegacy(files[0]));

const external = event => event.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', event => { if (external(event)) { event.preventDefault(); $('drop').hidden = !['edit', 'queue'].includes(S.view) || $('modal').open || isBusy(); } });
document.addEventListener('dragleave', event => { if (!event.relatedTarget) $('drop').hidden = true; });
document.addEventListener('drop', async event => {
  if (!external(event)) return;
  event.preventDefault(); $('drop').hidden = true;
  if (!['edit', 'queue'].includes(S.view) || $('modal').open || isBusy()) return;
  try { await bring([...event.dataTransfer.files]); } catch (error) { report(error); }
  render();
});
document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || $('modal').open || isBusy()) return;
  const typing = event.target.matches('input,textarea');
  if (event.key === 's') { event.preventDefault(); flush().then(ok => ok && toast('已保存到本机')); }
  if (!typing && S.view === 'edit' && event.key === 'z') { event.preventDefault(); (event.shiftKey ? redo : undo)(); render(); }
  if (!typing && S.view === 'edit' && event.key === 'y') { event.preventDefault(); redo(); render(); }
});
window.studio.onFlush(flush);

(async () => {
  S.info = await call('info');
  newProject();
  try {
    // 打开就是空白的贴文案页，上次的作品列在下面。
    await library.load(); await queue.restore();
  } catch (error) { report(error); }
  render();
  if (S.info.exportMoved) toast('原来的导出位置在这台电脑上用不了，已改到「文档」里的「映页/导出成品」。可以在设置里更改。', 9000);
  document.body.dataset.ready = '1';
})();

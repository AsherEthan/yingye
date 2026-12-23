// 设置里的「导出」页。改了就存，下一次导出生效；正在做的那支不变。
import { COVERS, QUALITY, cleanOutput, folderName } from '../core/output.cjs';
import { S } from './state.js';
import { call } from './bridge.js';
import { options } from './produce.js';
import { $, esc, toast } from './ui.js';

const tick = (name, on, label, hint = '', value = '', fixed = false) => `<label class="row"><input type="checkbox" class="check" name="${name}" value="${value}" ${on ? 'checked' : ''} ${fixed ? 'disabled' : ''}><span>${label}${hint ? `<small>　${hint}</small>` : ''}</span></label>`;
const pick = (name, list, now) => `<select name="${name}">${list.map(([k, n]) => `<option value="${k}" ${String(k) === String(now) ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
const example = order => esc(folderName(S.project?.video?.title?.trim() || S.project?.name || '片名', new Date(), order));
export function html() {
  const o = options();
  return `<div id="outset" class="outset"><div class="field"><label>字幕</label>${tick('burn', o.burn, '放进画面底部', '想用平台或剪映的字幕就关掉')}</div>
    <div class="field"><label>封面比例</label>${Object.entries(COVERS).map(([k, c]) => tick('covers', o.covers.includes(k), c.name, c.hint, k, k === '9x16')).join('')}</div>
    <details class="fold"><summary>更多选项</summary><div class="outset">
    <div class="field"><label>画质</label>${pick('quality', Object.entries(QUALITY).map(([k, q]) => [k, `${q.name}（${q.hint}）`]), o.quality)}</div>
    <div class="field"><label>流畅度</label>${pick('fps', [[30, '每秒 30 帧（各平台通用）'], [60, '每秒 60 帧（动画更顺，导出约慢一倍）']], o.fps)}</div>
    <div class="field"><label>一起导出</label>${tick('srt', o.srt, '字幕文件', '可以导进剪映')}${tick('text', o.text, '发布文案', '标题、话题、简介和正文')}${tick('voice', o.voice, '纯旁白', '没有垫乐，方便自己剪')}</div>
    <div class="field"><label>文件夹名称</label>${pick('order', [['title', '片名在前'], ['date', '日期在前']], o.order)}<small id="oname">例如：${example(o.order)}</small></div>
    <div class="field"><label>导出之后</label>${tick('open', o.open, '自动打开文件夹')}</div></div></details></div>`;
}
export function mount() {
  let pending = Promise.resolve(); const root = $('outset'), at = name => root.querySelector(`[name=${name}]`);
  root.onchange = () => {
    const output = cleanOutput({ ...options(), order: at('order').value, quality: at('quality').value, fps: +at('fps').value, covers: [...root.querySelectorAll('[name=covers]:checked')].map(x => x.value), ...Object.fromEntries(['burn', 'srt', 'text', 'voice', 'open'].map(k => [k, at(k).checked])) });
    S.info.settings.output = output; $('oname').innerHTML = `例如：${example(output.order)}`;
    pending = pending.then(() => call('saveSettings', { output })).catch(error => toast(error.message, 6000));
  };
  return () => pending;
}

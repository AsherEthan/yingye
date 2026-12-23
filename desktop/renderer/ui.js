import icons from './icons.js';
import { esc } from './article.js';
import { PLATFORMS } from '../core/platforms.cjs';
export { esc };
export const $ = id => document.getElementById(id);
export const icon = name => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
const glyph = {
  xhs: '小红书',
  wx: '<svg viewBox="0 0 28 28"><path fill="#fff" d="M12 5C6.6 5 3.5 8.1 3.5 12c0 2.3 1.4 4.3 3.4 5.5l-.7 2.8 3.1-1.7c.8.2 1.7.3 2.6.3a6 6 0 0 1-.6-2.4c0-3.8 3.5-6.8 7.8-6.8h1C19 7 16 5 12 5Z"/><path fill="#fff" d="M25.5 16.7c0-3.2-3-5.6-6.7-5.6s-6.6 2.4-6.6 5.6c0 3.1 2.9 5.6 6.6 5.6l2.4-.4 2.6 1.5-.7-2.4a5.4 5.4 0 0 0 2.4-4.3Z"/></svg>',
  x: '<svg viewBox="0 0 28 28"><path d="M8 7.5 20 20.5M20 7.5 8 20.5" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>',
  ig: '<svg viewBox="0 0 28 28" fill="none" stroke="#fff" stroke-width="2"><rect x="6.5" y="6.5" width="15" height="15" rx="4.6"/><circle cx="14" cy="14" r="3.6"/></svg>'
};
const note = c => `<path d="M15.6 6v11.3a3.6 3.6 0 1 1-3.6-3.6M15.6 6c.3 2.9 2 4.6 4.9 4.8" fill="none" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`;
glyph.dy = glyph.tt = `<svg viewBox="0 0 28 28"><g transform="translate(-.9 -.6)">${note('#25f4ee')}</g><g transform="translate(.9 .6)">${note('#fe2c55')}</g>${note('#fff')}</svg>`;
export const logo = p => `<span class="logo ${p}" title="${PLATFORMS[p].name}">${glyph[p]}</span>`;

let timer;
export function toast(message, ms = 3200) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(timer); timer = setTimeout(() => { $('toast').hidden = true; }, ms);
}
// 导入、导出这类长操作期间锁住界面，避免中途切换作品或继续修改，把内容写到别处。
let working = false;
export const isBusy = () => working;
// stop 给了才显示「取消」。
export async function blocking(label, task, stop) {
  if (working) throw new Error('上一步还没有完成，请稍等。');
  const lock = on => { working = on; for (const id of ['top', 'nav', 'view']) $(id).inert = on; $('busy').hidden = !on; };
  let ended = false; const quit = $('busystop'), say = (text, k) => { if (!ended) $('busytext').textContent = text; $('busybar').hidden = k === undefined; if (k !== undefined) $('busybar').firstElementChild.style.width = `${Math.round(k * 100)}%`; quit.hidden = !stop || ended || k >= 1; };
  quit.onclick = () => { ended = true; quit.hidden = true; $('busytext').textContent = '正在停下…'; stop(); };
  lock(true); say(label);
  try { return await task(say); } finally { lock(false); }
}
// dialog 的 close 事件是异步的：关掉一个马上开下一个时，旧事件会落到新弹窗上，
// 所以新弹窗打开前先了结旧的，打开后忽略迟到的 close。
let settle = null;
// 返回被点按钮的值，关闭或 Esc 返回空字符串。submit(form, 值) 返回 false 时保持打开。
export function modal({ title, body, buttons = [['ok', '知道了', true]], wide = false, submit, ready }) {
  const box = $('modal');
  if (box.open) box.close('');
  settle?.(box.returnValue);
  box.className = wide ? 'wide' : '';
  box.innerHTML = `<form method="dialog"><div class="dh"><h2>${esc(title)}</h2><button class="icon" value="" aria-label="关闭" formnovalidate>${icon('X')}</button></div><div class="db">${body}</div>
    ${buttons.length ? `<div class="df">${buttons.map(([value, label, primary]) => `<button class="btn ${primary ? 'primary' : ''}" value="${value}">${esc(label)}</button>`).join('')}</div>` : ''}</form>`;
  box.returnValue = '';
  const form = box.querySelector('form');
  return new Promise(resolve => {
    form.onsubmit = async event => {
      const value = event.submitter?.value ?? '';
      if (!value || !submit) return;
      event.preventDefault();
      if (await submit(form, value) !== false && form.isConnected && box.open) box.close(value);
    };
    settle = value => { settle = null; resolve(value); };
    box.onclose = () => { if (box.open) return; for (const el of box.querySelectorAll('[type=password]')) el.value = ''; settle?.(box.returnValue); };
    box.showModal();
    // 回车触发第一个提交按钮，默认是关闭；改为主按钮。
    form.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229 && event.target.tagName === 'INPUT') { event.preventDefault(); form.querySelector('.btn.primary')?.click(); } };
    ready?.(form);
  });
}
// 配音下拉框：按来源分组。原来选的声音现在用不了时照实列出来，不悄悄换成别的。
export function voiceOptions(voices, now) {
  const groups = [...new Set(voices.map(x => x.group))], one = x => `<option value="${esc(x.id)}" ${x.id === now ? 'selected' : ''}>${esc(x.name)}</option>`;
  return (now && !voices.some(x => x.id === now) ? `<option value="${esc(now)}" selected>${now.startsWith('mm:') ? 'MiniMax 声音' : '原来的声音'}（现在不能用）</option>` : '') + groups.map(g => `<optgroup label="${esc(g)}">${voices.filter(x => x.group === g).map(one).join('')}</optgroup>`).join('');
}
export const ask = (title, message, yes = '继续') => modal({ title, body: `<p>${esc(message)}</p>`, buttons: [['', '取消'], ['yes', yes, true]] }).then(v => v === 'yes');
export const time = iso => { if (!iso) return ''; const d = new Date(iso), p = n => String(n).padStart(2, '0'); return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${p(d.getHours())}:${p(d.getMinutes())}`; };

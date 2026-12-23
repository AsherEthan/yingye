// 设置里的「配音」页：讲述方式的参数在这里调，边调边听，改完自动存。
import * as v from '../core/video.cjs';
import { S, commit } from './state.js';
import { call } from './bridge.js';
import { mixdown } from './mp4.js';
import { paceStyle, price, remember, rememberPace, styles, usual, usualPace, voiceJob } from './produce.js';
import { $, esc, icon, toast, voiceOptions } from './ui.js';

let now = '', sample = '先说结论。做内容最难的不是开头，是一直做下去。\n\n很多人卡在第一步，因为总想一次做到完美。\n\n---\n\n换个办法。先做出来，再一点点改。';
const second = n => `${(+n).toFixed(2).replace(/0$/, '')} 秒`;
const RANGES = {
  speed: ['语速', .7, 1.3, .01, n => `${(+n).toFixed(2)} 倍`],
  line: ['句子之间停', .2, 1.5, .05, second],
  stop: ['段落之间停', .2, 3, .05, second],
  part: ['换节时停', .2, 4, .05, second],
  pitch: ['音高', -6, 6, 1, n => +n ? `${n > 0 ? '高' : '低'} ${Math.abs(n)} 级` : '原声'],
  level: ['垫乐和音效音量', 0, 2, .1, n => +n ? `${Math.round(n * 100)}%` : '静音']
};
const CLOUD = '仅 MiniMax 声音有效';
const saysText = () => (S.info.settings.says || []).map(d => `${d.from}=${d.to}`).join('\n');
export function parseSays(text) {
  const rows = text.split('\n').map(l => l.trim()).filter(Boolean), says = rows.map(l => { const [from, ...to] = l.split(/[=＝]/); return { from: from.trim(), to: to.join('').trim() }; }), bad = says.findIndex(x => !x.from || !x.to);
  if (bad >= 0) throw new Error(`读音第 ${bad + 1} 行要写成「原词=读法」，例如 无明=wu2 ming2。`);
  return says;
}
// 停顿平时只选松紧，想细调再分开改。
const PAUSES = { tight: ['紧凑', { line: .45, stop: .7, part: 1.05 }], even: ['适中', { line: .5, stop: .85, part: 1.4 }], loose: ['舒展', { line: .55, stop: .95, part: 1.55 }], long: ['很长', { line: .75, stop: 1.4, part: 2.2 }] };
const pauseOf = s => Object.keys(PAUSES).find(k => Object.entries(PAUSES[k][1]).every(([a, b]) => s[a] === b));
let more = false;
export const html = () => `<div class="field"><label for="tv">声音</label><select id="tv">${voiceOptions(S.info.voices, usual())}</select></div>
  <div class="field"><label>讲述方式</label><div id="tune"></div></div>
  <details class="fold"><summary>念错的词</summary><div class="field"><textarea id="td" rows="3" aria-label="读音" placeholder="无明=wu2 ming2">${esc(saysText())}</textarea><small>每行一个：原词=同音字。MiniMax 声音也可以写拼音加声调。字幕不变。</small><p class="red" id="tdbad" hidden></p></div></details>
  <details class="fold"><summary>换一段试听文字</summary><textarea id="ts" rows="5" maxlength="300" aria-label="试听文字">${esc(sample)}</textarea></details>
  <div class="row trybar"><button type="button" class="btn small" id="tplay">${icon('Play')}试听</button><small id="tcost" class="grow"></small></div>`;

// 接管弹窗里的控件。返回收尾函数，关掉设置时调用。
export function mount() {
  let ctx = null, asked = 0, later = 0, latest = null, pending = Promise.resolve();
  const film = () => S.view === 'video' && S.project?.video, before = film() ? v.paceOf(film(), styles()) : '', id = S.project?.id, first = JSON.stringify(styles()[before] || null);
  if (!styles()[now]) now = before && before !== 'own' ? before : usualPace();
  const store = patch => { pending = pending.then(() => call('saveSettings', patch)).catch(error => toast(error.message, 6000)); return pending; };
  const save = () => { clearTimeout(later); later = 0; S.info.settings.styles = latest; return store({ styles: latest }); };
  const put = list => { latest = S.info.settings.styles = v.cleanStyles(list); clearTimeout(later); later = setTimeout(save, 400); cost(); };
  const change = patch => put(Object.values(styles()).map(s => s.id === now ? { ...s, ...patch } : s));
  const demo = () => v.createVideo($('ts').value.trim(), { voice: $('tv').value, music: true, ...paceStyle(now) });
  const cost = () => { const f = demo(); $('tcost').textContent = !f.voice.startsWith('mm:') ? '本机声音，不收费。' : `这段约 ${price([f])} 元，听过的不再收费。`; };
  const quiet = () => { asked++; ctx?.close(); ctx = null; if ($('tplay')) { $('tplay').disabled = false; $('tplay').innerHTML = icon('Play') + '试听'; } };
  const row = (key, s) => { const [name, min, max, step, show] = RANGES[key]; return `<label class="tune"><span>${name}</span><input type="range" data-tune="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}" ${key === 'pitch' ? `title="${CLOUD}"` : ''}><output>${show(s[key])}</output></label>`; };
  function draw() {
    const all = styles(), s = all[now], base = v.PACES[now];
    $('tune').innerHTML = `<div class="kinds">${Object.values(all).map(x => `<button type="button" class="btn small" data-style="${esc(x.id)}" aria-pressed="${x.id === now}">${esc(x.name)}</button>`).join('')}<button type="button" class="link" data-new>${icon('Plus')}新建一种</button></div>
      <div class="tunes">${base ? '' : `<label class="tune"><span>名称</span><input type="text" id="tn" maxlength="12" value="${esc(s.name)}"></label>`}
      ${row('speed', s)}
      <div class="tune"><span>停顿</span><div class="seg">${Object.entries(PAUSES).map(([k, [n]]) => `<button type="button" data-pause="${k}" aria-pressed="${k === pauseOf(s)}">${n}</button>`).join('')}</div></div>
      <label class="tune"><span>语气</span><select id="tm" title="${CLOUD}">${[['', '自动'], ...Object.entries(v.MOODS)].map(([k, n]) => `<option value="${k}" ${k === s.mood ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <details class="fold" id="tmore" ${more ? 'open' : ''}><summary>更多参数</summary><div class="more">${['line', 'stop', 'part', 'pitch', 'level'].map(k => row(k, s)).join('')}<small>语气和音高只对 MiniMax 声音有效。</small></div></details>
      <div class="row between"><small>自动保存，不影响做好的其他视频。</small>${base ? '<button type="button" class="link plain" data-reset>恢复默认</button>' : '<button type="button" class="link plain" data-drop>删除这种</button>'}</div></div>`;
    $('tmore').ontoggle = () => { more = $('tmore')?.open; };
    cost();
  }
  $('tune').oninput = e => {
    const key = e.target.dataset.tune; if (key) { change({ [key]: +e.target.value }); e.target.nextElementSibling.textContent = RANGES[key][4](e.target.value); for (const b of $('tune').querySelectorAll('[data-pause]')) b.setAttribute('aria-pressed', b.dataset.pause === pauseOf(styles()[now])); }
    if (e.target.id === 'tm') change({ mood: e.target.value });
    if (e.target.id === 'tn' && e.target.value.trim()) { change({ name: e.target.value.trim() }); $('tune').querySelector('[aria-pressed=true]').textContent = e.target.value.trim(); }
  };
  $('tune').onclick = e => {
    const el = e.target.closest('button'); if (!el) return; quiet();
    if (el.dataset.style) now = el.dataset.style;
    if (el.dataset.pause) change(PAUSES[el.dataset.pause][1]);
    if ('new' in el.dataset) {
      const all = Object.values(styles()); if (all.length >= 20) return toast('最多 20 种，先删掉不用的。');
      let n = 1; while (all.some(s => s.name === `我的方式 ${n}`)) n++;
      const made = { ...styles()[now], id: 'my-' + Date.now().toString(36), name: `我的方式 ${n}`, hint: '' }; put([...all, made]); now = made.id;
    }
    if ('reset' in el.dataset) change({ ...v.PACES[now] });
    if ('drop' in el.dataset) { const gone = now; if (S.info.settings.pace === gone) rememberPace('talk'); now = usualPace(); put(Object.values(styles()).filter(s => s.id !== gone)); }
    draw(); if ('new' in el.dataset) $('tn').select();
  };
  $('tv').onchange = () => { quiet(); remember($('tv').value); cost(); };
  $('ts').oninput = () => { sample = $('ts').value; cost(); };
  $('td').oninput = () => { let says; try { says = parseSays($('td').value); $('tdbad').hidden = true; } catch (error) { $('tdbad').textContent = error.message + ' 改好才会保存。'; $('tdbad').hidden = false; return; } S.info.settings.says = says; store({ says }); };
  $('tplay').onclick = async () => {
    if (ctx) return quiet();
    const mine = ++asked, f = demo(), runs = v.runsOf(f), button = $('tplay'); if (!runs.length) return toast('先写几句试听文字。');
    button.disabled = true; button.textContent = '正在准备…';
    try {
      const clips = []; for (const r of runs) { clips.push(await call('speak', voiceJob(f, r))); if (mine !== asked) return; }
      const audio = await mixdown({ line: v.timeline(f, clips), clips, hits: [], music: true, level: f.level }); if (mine !== asked || !$('tplay')) return;
      ctx = new AudioContext(); const s = ctx.createBufferSource(); s.buffer = audio; s.connect(ctx.destination); s.onended = () => { if (mine === asked) quiet(); }; s.start(); button.disabled = false; button.innerHTML = icon('Pause') + '停下';
    } catch (error) { if (mine === asked) { quiet(); toast(error.message, 6000); } }
  };
  draw();
  return async () => {
    quiet(); if (later) await save(); await pending;
    // 正开着的视频用的就是刚调过的这一种，跟着更新；别的作品不动。
    const s = styles()[before]; if (film() && S.project.id === id && s && JSON.stringify(s) !== first && v.paceOf(film(), styles()) !== before) { commit(p => { Object.assign(p.video, paceStyle(before)); }); toast(`这支视频已换成调好的「${s.name}」，可以撤销。`, 5000); }
  };
}

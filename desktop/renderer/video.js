import * as v from '../core/video.cjs';
import * as m from '../core/model.cjs';
import { S, commit, setKind } from './state.js';
import { film, NEED } from './scenes.js';
import { mixdown } from './mp4.js';
import { preview } from './images.js';
import { usual, remember, price, fonts, draft, changed, zhPlatform } from './produce.js';
import { $, esc, icon, ask, blocking, voiceOptions } from './ui.js';
import { call } from './bridge.js';
import { render } from './app.js';

const { WIDTH: W, HEIGHT: H } = v, clips = new Map();
let at = 0, chosen = 0, reel = null, playing = null, job = 0, turn = 0, current = '', lost = [];
const video = () => S.project.video;
const clipKey = text => JSON.stringify([text, video().voice, video().speed]);
const clipOf = text => clips.get(S.project.id + clipKey(text));
// 还没配音时按语速估算，画面照样能预览。
const guess = text => { const duration = v.spoken(text) / (4.7 * video().speed) + .3; return { duration, start: 0, end: duration, pauses: [] }; };
const runs = () => v.runsOf(video().shots);
const voiced = () => runs().every(r => clipOf(r.text));
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

async function build() {
  const id = ++job, p = S.project, images = new Map();
  if (!p.video?.shots.length || !$('film')) return;
  for (const s of p.video.shots) if (s.scene === 'photo' && !images.has(s.assetId) && p.assets[s.assetId]) { const got = await preview(p.id, p.assets[s.assetId]).catch(() => null); if (got) images.set(s.assetId, got.img); }
  await fonts();
  if (id !== job || S.project !== p || !$('film')) return;
  lost = p.video.shots.flatMap((s, i) => s.scene === 'photo' && !images.get(s.assetId) ? [i + 1] : []); notes();
  const line = v.timeline(video().shots, runs().map(r => clipOf(r.text) || guess(r.text)));
  reel = { line, ...film($('film').getContext('2d'), structuredClone(video()), line, images) };
  at = Math.min(at, line.duration); paint();
}
// 会影响成片的问题直接写在播放器上方，不等导出才发现。
function notes() {
  const el = $('videonote'); if (!el) return;
  const thin = video().shots.flatMap((s, i) => s.words.length < (NEED[s.scene] || 0) ? [i + 1] : []), list = [];
  if (changed(S.project)) list.push(`正文改过了，视频还是旧稿。<button class="link" data-act="videoAgain">按新稿重新拆分</button>`);
  if (lost.length) list.push(`第 ${lost.join('、')} 个镜头的照片读不出来，请换一张。`);
  if (thin.length) list.push(`第 ${thin.join('、')} 个镜头的画面文字不够，先按大字显示。`);
  el.hidden = !list.length; el.innerHTML = list.map(x => `<p>${x}</p>`).join('');
}
function paint() {
  if (!reel || !$('film')) return;
  reel.draw(null, at);
  $('seek').max = reel.line.duration; $('seek').value = at; $('clock').textContent = `${clock(at)} / ${clock(reel.line.duration)}`;
  const i = Math.max(0, reel.line.shots.findLastIndex(s => at >= s.start));
  for (const el of document.querySelectorAll('.shot')) el.classList.toggle('now', +el.dataset.arg === i);
}
// 换了密钥或模型，试听要和导出用同一份录音，所以重新取；存在本机的不会再收费。
export const forget = () => clips.clear();
export function stop() {
  turn++;
  if (!playing) return;
  cancelAnimationFrame(playing.frame); playing.source.onended = null; try { playing.source.stop(); } catch {} playing.ctx.close(); playing = null;
  if ($('play')) $('play').innerHTML = icon('Play') + '播放';
}
// 离开视频页：停掉声音和还没跑的重建。
export function quit() { stop(); clearTimeout(later); job++; reel = null; }
async function speakAll(say) {
  const todo = runs().filter(r => !clipOf(r.text)); let n = 0;
  for (const r of todo) { say(`正在配音 ${++n} / ${todo.length}`); clips.set(S.project.id + clipKey(r.text), await call('speak', { text: r.text, voice: video().voice, speed: video().speed })); }
  // 试听过的旧句子占内存，只留这支片子用得到的。
  if (clips.size > 200) { const keep = new Set(runs().map(r => S.project.id + clipKey(r.text))); for (const k of clips.keys()) if (!keep.has(k)) clips.delete(k); }
  await build();
}
const sound = () => mixdown({ line: reel.line, clips: runs().map(r => clipOf(r.text)), hits: reel.hits, music: video().music });

export function show(root) {
  stop(); reel = null;
  const video = S.project.video;
  if (current !== S.project.id) { current = S.project.id; at = 0; chosen = 0; lost = []; }
  if (!video) { root.innerHTML = ''; return; }
  if (!video.shots.length) { root.innerHTML = '<div class="page"><div class="empty"><h2>这支视频还没有镜头</h2><button class="btn primary" data-act="videoAgain">按正文重新拆分</button></div></div>'; return; }
  chosen = Math.max(0, Math.min(chosen, video.shots.length - 1));
  const shot = video.shots[chosen], pages = m.resolve(S.project, S.platform).pages;
  root.innerHTML = `<div class="edit"><section class="rail l"><div class="head row between"><h2>分镜 <small>${video.shots.length}</small></h2><button class="link plain" data-act="videoAgain">${icon('RotateCcw')}重新拆分</button></div>
    <div class="scroll shots">${video.shots.map((s, i) => `<button class="shot" data-act="shot" data-arg="${i}" aria-pressed="${i === chosen}"><b>${i + 1}</b><span><small>${v.SCENES[s.scene]?.name || ''}</small>${esc(s.text)}</span></button>`).join('')}</div>
    <div class="foot row">${icon('ShieldCheck')}${video.voice.startsWith('mm:') ? '配音用 MiniMax，画面在本机合成' : '配音和合成都在本机完成'}</div></section>
    <section class="stage"><div class="note warn" id="videonote" hidden></div><div class="canvas"><canvas id="film" width="${W}" height="${H}"></canvas></div>
    <div class="player"><button class="btn primary" id="play" data-act="play">${icon('Play')}播放</button><input type="range" id="seek" min="0" step="0.01" data-in="seek" aria-label="播放位置"><small id="clock"></small></div></section>
    <section class="rail r"><div class="head"><h2>第 ${chosen + 1} 个镜头</h2></div><div class="scroll">${shot ? `
      <div class="field"><label for="sc">画面</label><select id="sc" data-change="scene">${Object.entries(v.SCENES).filter(([k]) => k !== 'photo' || pages.length).map(([k, s]) => `<option value="${k}" ${k === shot.scene ? 'selected' : ''}>${s.name}</option>`).join('')}</select></div>
      ${shot.scene === 'photo' ? `<div class="field"><label for="sp">用哪张图</label><select id="sp" data-change="shotPhoto">${pages.map((pg, i) => `<option value="${pg.assetId}" ${pg.assetId === shot.assetId ? 'selected' : ''}>第 ${i + 1} 张</option>`).join('')}</select></div>` : ''}
      <div class="field"><label for="sw">画面文字</label><textarea id="sw" rows="4" data-in="words">${esc(shot.words.join('\n'))}</textarea><small>${v.SCENES[shot.scene].hint}</small></div>
      <div class="field"><label for="st">旁白</label><textarea id="st" rows="4" data-in="narration">${esc(shot.text)}</textarea><small>字幕和旁白一致，改了会重新配音。</small></div>
      <div class="row wrap"><button class="btn small" data-act="shotSplit">在光标处拆开</button><button class="btn small" data-act="shotJoin" ${chosen ? '' : 'disabled'}>并入上一个</button><button class="btn small" data-act="shotRemove" ${video.shots.length > 1 ? '' : 'disabled'}>${icon('Trash2')}删除</button></div>` : ''}
      <div class="sep"></div><div class="field"><label for="vt">片名</label><input type="text" id="vt" value="${esc(video.title)}" maxlength="40" data-in="videoTitle" placeholder="显示在封面和左上角"></div>
      <div class="field"><label for="vv">配音</label><select id="vv" data-change="voice">${voiceOptions(S.info.voices, video.voice)}</select><small>${video.voice.startsWith('mm:') ? `旁白文字会发给 MiniMax 合成。整支约 ${price([video])} 元，本机存过的句子不重复收费。` : S.info.minimax.ready ? '' : '想用 MiniMax 的声音，先到设置里填密钥。'}</small></div>
      <div class="field"><label for="vs">语速</label><select id="vs" data-change="speed">${[[.9, '慢一点'], [1, '正常'], [1.1, '快一点'], [1.2, '更快']].map(([k, n]) => `<option value="${k}" ${k === video.speed ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="row between"><h3>垫乐和音效</h3><button class="switch" role="switch" data-act="music" aria-checked="${video.music}" aria-label="垫乐和音效"></button></div>
    </div></section></div>`;
  return build();
}
const edit = (change, key) => { stop(); commit(p => change(p.video), key); };

// 从核对页点「修改」，直接停在说这句话的镜头。
export function pick(text) {
  const bare = s => s.replace(/\s/g, ''), i = video().shots.findIndex(s => s.text && (bare(s.text).includes(bare(text)) || bare(text).includes(bare(s.text)) || s.words.some(w => w && bare(text).includes(bare(w)))));
  current = S.project.id; chosen = Math.max(0, i); at = 0;
}
export const actions = {
  async makeVideo() {
    if (!S.project.video) {
      const made = structuredClone(S.project), here = m.resolve(made, S.platform); draft(made, here.lang === 'zh' && v.spoken(here.body) ? S.platform : zhPlatform(made), { voice: usual() });
      commit(p => { p.video = made.video; p.name = made.name; }); chosen = 0; at = 0;
    }
    setKind('video'); S.view = 'video'; render();
  },
  async videoAgain() {
    if (S.project.video.shots.length && !await ask('重新拆分镜', '会用现在的正文重新拆，分镜里的修改会丢掉，可以在制作页撤销。', '重新拆分')) return;
    const made = structuredClone(S.project); draft(made, S.project.video.platform || S.platform, S.project.video);
    edit(x => { Object.assign(x, { text: made.video.text, platform: made.video.platform, shots: made.video.shots }); }); chosen = 0; at = 0; render();
  },
  shot(i) { stop(); chosen = +i; at = reel ? reel.line.shots[chosen].start + Math.min(.9, (reel.line.shots[chosen].end - reel.line.shots[chosen].start) * .6) : 0; const top = document.querySelector('.shots').scrollTop; render(); document.querySelector('.shots').scrollTop = top; },
  shotSplit() {
    const el = $('st'), k = el.selectionStart, text = el.value; if (!v.spoken(text.slice(0, k)) || !v.spoken(text.slice(k))) throw new Error('把光标放在旁白中间要拆开的位置。');
    edit(x => { const { stop, ...head } = x.shots[chosen]; x.shots.splice(chosen, 1, { ...head, text: text.slice(0, k) }, { id: m.newId(), text: text.slice(k), scene: 'statement', words: [], ...(stop && { stop }) }); }); render();
  },
  shotJoin() { edit(x => { const a = x.shots[chosen - 1], b = x.shots[chosen]; a.text += b.text; if (b.stop) a.stop = true; else delete a.stop; x.shots.splice(chosen, 1); }); chosen--; render(); },
  shotRemove() { edit(x => x.shots.splice(chosen, 1)); render(); },
  music() { edit(x => { x.music = !x.music; }); render(); },
  async play() {
    if (playing) return stop();
    const mine = ++turn, p = S.project;
    const audio = await blocking('正在准备…', async say => { await speakAll(say); return sound(); });
    // 准备期间换了作品或又点了一次，这次就不放了。
    if (mine !== turn || S.project !== p || !reel || !$('play')) return;
    const ctx = new AudioContext(), source = ctx.createBufferSource(); if (at >= reel.line.duration - .1) at = 0;
    source.buffer = audio; source.connect(ctx.destination); const from = at, t0 = ctx.currentTime + .05; source.start(t0, from);
    playing = { ctx, source, frame: 0 }; $('play').innerHTML = icon('Pause') + '暂停';
    const tick = () => { if (!playing) return; at = Math.min(reel.line.duration, from + Math.max(0, ctx.currentTime - t0)); paint(); playing.frame = requestAnimationFrame(tick); };
    source.onended = () => { stop(); at = 0; paint(); }; tick();
  }
};
let later;
const soon = () => { clearTimeout(later); later = setTimeout(() => build().catch(console.error), 250); };
export const inputs = {
  seek(x) { stop(); at = +x; paint(); },
  scene(k) { edit(x => { const s = x.shots[chosen]; s.scene = k; if (k === 'photo') s.assetId ||= m.resolve(S.project, S.platform).pages[0]?.assetId; }); render(); },
  shotPhoto(id) { edit(x => { x.shots[chosen].assetId = id; }); render(); },
  words(t) { edit(x => { x.shots[chosen].words = t.split('\n').map(s => s.trim()).filter(Boolean); }, 'words' + chosen); soon(); },
  narration(t) { edit(x => { x.shots[chosen].text = t; }, 'narration' + chosen); soon(); },
  videoTitle(t) { edit(x => { x.title = t; }, 'videoTitle'); soon(); },
  voice(id) { remember(id); edit(x => { x.voice = id; }); render(); }, speed(k) { edit(x => { x.speed = +k; }); build(); }
};

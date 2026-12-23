import * as v from '../core/video.cjs';
import * as m from '../core/model.cjs';
import { S, commit, setKind } from './state.js';
import { film, NEED } from './scenes.js';
import { mixdown, levelOf, playVoice } from './mp4.js';
import { preview } from './images.js';
import { options, stray, styles, usual, remember, rememberPace, paceStyle, voiceJob, price, fonts, draft, changed, zhPlatform } from './produce.js';
import { $, esc, icon, ask, blocking, modal, toast, voiceOptions } from './ui.js';
import { call } from './bridge.js';
import { render } from './app.js';

const { WIDTH: W, HEIGHT: H } = v, clips = new Map();
let at = 0, chosen = 0, reel = null, playing = null, job = 0, turn = 0, current = '', lost = [], fine = false;
const video = () => S.project.video;
const clipKey = run => S.project.id + JSON.stringify(voiceJob(video(), run));
const clipOf = run => clips.get(clipKey(run));
const runs = () => v.runsOf(video());
const voiced = () => runs().every(clipOf);
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

async function build() {
  const id = ++job, p = S.project, images = new Map();
  if (!p.video?.shots.length || !$('film')) return;
  for (const s of p.video.shots) if (s.scene === 'photo' && !images.has(s.assetId) && p.assets[s.assetId]) { const got = await preview(p.id, p.assets[s.assetId]).catch(() => null); if (got) images.set(s.assetId, got.img); }
  await fonts();
  if (id !== job || S.project !== p || !$('film')) return;
  lost = p.video.shots.flatMap((s, i) => s.scene === 'photo' && !images.get(s.assetId) ? [i + 1] : []); notes();
  const line = v.timeline(video(), runs().map(r => clipOf(r) || v.guess(r, video().speed)));
  reel = { line, ...film($('film').getContext('2d'), structuredClone(video()), line, images, { burn: options().burn }) };
  at = Math.min(at, line.duration); paint(); report();
}
// 配好之后按录音实测，念得太赶的镜头直接点名。
function report() {
  const el = $('voicenote'); if (!el) return;
  if (!reel || !voiced()) { el.hidden = true; return; }
  const { pace, fast } = v.measure(video(), reel.line); el.hidden = false;
  el.innerHTML = `实测每秒 ${pace.toFixed(1)} 个字${pace > 5 ? '，<b>偏快</b>' : pace < 2.6 ? '，偏慢' : ''}。${fast.length ? `念得比较赶：${fast.slice(0, 8).map(n => `<button class="link" data-act="shot" data-arg="${n - 1}">第 ${n} 个</button>`).join('、')}${fast.length > 8 ? ` 等 ${fast.length} 个` : ''}镜头。` : ''}`;
}
// 会影响成片的问题直接写在播放器上方，不等导出才发现。
function notes() {
  const el = $('videonote'); if (!el) return;
  const thin = video().shots.flatMap((s, i) => s.words.length < (NEED[s.scene] || 0) ? [i + 1] : []), list = [];
  if (changed(S.project)) list.push(`正文改过了，视频还是旧稿。<button class="link" data-act="videoAgain">按新稿重新拆分</button>`);
  const odd = stray(video()); if (odd.length) list.push(`第 ${odd.join('、')} 个镜头的旁白里有多余的符号或字母，会被念出来，请检查。`);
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
async function speakAll(say, only = runs()) {
  const todo = only.filter(r => !clipOf(r)); let n = 0;
  for (const r of todo) { say(`正在配音 ${++n} / ${todo.length}`); clips.set(clipKey(r), await call('speak', voiceJob(video(), r))); }
  // 试听过的旧句子占内存，只留这支片子用得到的。
  if (clips.size > 200) { const keep = new Set(runs().map(clipKey)); for (const k of clips.keys()) if (!keep.has(k)) clips.delete(k); }
  await build();
}
const sound = () => mixdown({ line: reel.line, clips: runs().map(clipOf), hits: reel.hits, music: video().music });

export function show(root) {
  stop(); reel = null;
  const video = S.project.video;
  if (current !== S.project.id) { current = S.project.id; at = 0; chosen = 0; lost = []; }
  if (!video) { root.innerHTML = ''; return; }
  if (!video.shots.length) { root.innerHTML = '<div class="page"><div class="empty"><h2>这支视频还没有镜头</h2><button class="btn primary" data-act="videoAgain">按正文重新拆分</button></div></div>'; return; }
  chosen = Math.max(0, Math.min(chosen, video.shots.length - 1));
  const kinds = styles(), pace = v.paceOf(video, kinds);
  const shot = video.shots[chosen], pages = m.resolve(S.project, S.platform).pages;
  root.innerHTML = `<div class="edit"><section class="rail l"><div class="head row between"><h2>分镜 <small>${video.shots.length}</small></h2><button class="link plain" data-act="videoAgain">${icon('RotateCcw')}重新拆分</button></div>
    <div class="scroll shots">${video.shots.map((s, i) => `<button class="shot" data-act="shot" data-arg="${i}" aria-pressed="${i === chosen}"><b>${i + 1}</b><span><small>${v.SCENES[s.scene]?.name || ''}</small>${esc(s.text)}</span></button>`).join('')}</div>
    <div class="foot row">${icon('ShieldCheck')}${video.voice.startsWith('mm:') ? '配音用 MiniMax，画面在本机合成' : '配音和合成都在本机完成'}</div></section>
    <section class="stage"><div class="note warn" id="videonote" hidden></div><div class="canvas"><canvas id="film" width="${W}" height="${H}"></canvas></div>
    <div class="player"><button class="btn primary" id="play" data-act="play">${icon('Play')}播放</button><input type="range" id="seek" min="0" step="0.01" data-in="seek" aria-label="播放位置"><small id="clock"></small></div><p class="voicenote" id="voicenote" hidden></p></section>
    <section class="rail r"><div class="head"><h2>第 ${chosen + 1} 个镜头</h2></div><div class="scroll">${shot ? `
      <div class="field"><label for="sc">画面</label><select id="sc" data-change="scene">${Object.entries(v.SCENES).filter(([k]) => k !== 'photo' || pages.length).map(([k, s]) => `<option value="${k}" ${k === shot.scene ? 'selected' : ''}>${s.name}</option>`).join('')}</select></div>
      ${shot.scene === 'photo' ? `<div class="field"><label for="sp">用哪张图</label><select id="sp" data-change="shotPhoto">${pages.map((pg, i) => `<option value="${pg.assetId}" ${pg.assetId === shot.assetId ? 'selected' : ''}>第 ${i + 1} 张</option>`).join('')}</select></div>` : ''}
      <div class="field"><label for="sw">画面文字</label><textarea id="sw" rows="4" data-in="words">${esc(shot.words.join('\n'))}</textarea><small>${v.SCENES[shot.scene].hint}</small></div>
      <div class="field"><label for="st">旁白</label><textarea id="st" rows="4" data-in="narration">${esc(v.rawOf(shot))}</textarea><small>改了会重新配音。「｜」表示停一下，不会念出来。</small></div>
      <div class="row wrap"><button class="btn small" data-act="hear">${icon('Play')}听这一镜</button></div>
      <details class="fold" id="shotmore" ${fine ? 'open' : ''}><summary>调整这一镜</summary><div class="more">
      <div class="row wrap"><button class="btn small" data-act="addRest">在光标处停一下</button>${video.voice.startsWith('mm:') ? `<button class="btn small" data-act="retake" title="同样的文字再配一次，语气会有些不同。不满意可以撤销。">${icon('RotateCcw')}换一版</button>` : ''}</div>
      <div class="row" style="gap:12px"><div class="field grow"><label for="sh">念完后停</label><select id="sh" data-change="hold">${[['', '自动'], ...[...new Set([0, .5, 1, 1.5, 2, 3, ...(typeof shot.hold === 'number' ? [shot.hold] : [])])].sort((a, b) => a - b).map(n => [n, n ? n + ' 秒' : '不多停'])].map(([k, n]) => `<option value="${k}" ${String(k) === String(shot.hold ?? '') ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${video.voice.startsWith('mm:') ? `<div class="field grow"><label for="sm">这一镜的语气</label><select id="sm" data-change="mood">${[['-', '跟随整片'], ['', '自动'], ...Object.entries(v.MOODS)].map(([k, n]) => `<option value="${k}" ${k === (shot.mood ?? '-') ? 'selected' : ''}>${n}</option>`).join('')}</select></div>` : ''}</div>
      <div class="row wrap"><button class="btn small" data-act="shotSplit">在光标处拆开</button><button class="btn small" data-act="shotJoin" ${chosen ? '' : 'disabled'}>并入上一个</button><button class="btn small" data-act="shotRemove" ${video.shots.length > 1 ? '' : 'disabled'}>${icon('Trash2')}删除</button></div></div></details>` : ''}
      <div class="sep"></div><div class="field"><label for="vt">片名</label><input type="text" id="vt" value="${esc(video.title)}" maxlength="40" data-in="videoTitle" placeholder="显示在封面和左上角"></div>
      <div class="field"><label for="vv">配音</label><select id="vv" data-change="voice">${voiceOptions(S.info.voices, video.voice)}</select><small>${video.voice.startsWith('mm:') ? `旁白文字会发给 MiniMax 合成。整支约 ${price([video])} 元，本机存过的句子不重复收费。` : S.info.minimax.ready ? '' : '想要更像真人的声音，<button class="link" data-act="settings" data-arg="ai">连接 MiniMax</button>'}</small></div>
      ${S.info.voices.length > 1 ? `<button class="link" data-act="audition">${icon('Play')}用这一镜试听别的声音</button>` : ''}
      <div class="field"><label for="vp">讲述方式</label><select id="vp" data-change="pace">${[...(pace ? [] : [['', '原来的方式（一句一句配）']]), ...Object.values(kinds).map(p => [p.id, p.hint ? `${p.name}（${p.hint}）` : p.name]), ...(pace === 'own' ? [['own', '做这支时的参数（设置后来改过）']] : [])].map(([k, n]) => `<option value="${k}" ${k === pace ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><button class="link" data-act="settings" data-arg="voice" style="align-self:flex-start;margin-top:6px">${icon('SlidersHorizontal')}调语速、停顿、语气和读音</button>${pace ? '' : '<small>这支是早先做的。选一种讲述方式，会按段连着念，停顿也更自然，需要重新配音。</small>'}</div>
      <div class="row between"><h3>垫乐和音效</h3><button class="switch" role="switch" data-act="music" aria-checked="${video.music}" aria-label="垫乐和音效"></button></div>
    </div></section></div>`;
  if ($('shotmore')) $('shotmore').ontoggle = e => { fine = e.target.open; };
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
    edit(x => { const { stop, part, hold, ...head } = x.shots[chosen], mood = head.mood; x.shots.splice(chosen, 1, v.setRaw(head, text.slice(0, k)), v.setRaw({ id: m.newId(), scene: 'statement', words: [], ...(stop && { stop }), ...(part && { part }), ...(hold !== undefined && { hold }), ...(mood !== undefined && { mood }) }, text.slice(k))); }); render();
  },
  shotJoin() { edit(x => { const a = x.shots[chosen - 1], b = x.shots[chosen]; v.setRaw(a, v.rawOf(a) + v.rawOf(b)); for (const k of ['stop', 'part', 'hold']) if (b[k] !== undefined) a[k] = b[k]; else delete a[k]; x.shots.splice(chosen, 1); }); chosen--; render(); },
  shotRemove() { edit(x => { const [gone] = x.shots.splice(chosen, 1), last = x.shots[chosen - 1]; if (last) for (const k of ['stop', 'part']) if (gone[k]) last[k] = true; }); render(); },
  addRest() {
    const el = $('st'), k = el.selectionStart, text = el.value; if (!v.spoken(text.slice(0, k))) throw new Error('把光标放在旁白里想停一下的位置，再点这个按钮。');
    el.setRangeText('｜', k, el.selectionEnd, 'end'); inputs.narration(el.value); el.focus();
  },
  retake() { edit(x => { x.shots[chosen].take = (x.shots[chosen].take || 0) + 1; }); return actions.hear(); },
  // 只配这一镜所在的那一段，不用等整片。
  async hear() {
    stop(); const mine = ++turn, p = S.project, r = runs().findIndex(x => x.shots.some(s => s.i === chosen)), run = runs()[r]; if (!run?.say.length) throw new Error('这一镜没有旁白。');
    await blocking('正在准备…', say => speakAll(say, [run]));
    if (mine !== turn || S.project !== p || !reel || !$('play')) return;
    const shot = reel.line.shots[chosen], from = Math.max(0, shot.times[0] - .05), until = shot.spokenEnd + .12, ctx = new AudioContext(), t0 = ctx.currentTime + .05, clips = []; clips[r] = clipOf(run);
    const source = playVoice(ctx, ctx.destination, reel.line, clips, { from, until, t0 }).at(-1); if (!source) { ctx.close(); return; }
    playing = { ctx, source, frame: 0 }; $('play').innerHTML = icon('Pause') + '停下';
    const tick = () => { if (!playing) return; at = Math.min(shot.end, from + Math.max(0, ctx.currentTime - t0)); paint(); playing.frame = requestAnimationFrame(tick); };
    source.onended = () => stop(); tick();
  },
  // 同一句话换不同的声音听，挑中再用到整片。
  async audition() {
    const text = video().shots[chosen].text.trim(), sample = v.spoken(text) >= 8 ? text : (v.runsOf(video()).find(r => r.shots.some(s => s.i === chosen))?.text || text), line = v.spoken(sample) > 60 ? sample.slice(0, 60) : sample;
    if (!v.spoken(line)) throw new Error('这一镜没有旁白，请换一个镜头再试。');
    let ctx = null, asked = 0; const hush = () => { ctx?.close(); ctx = null; };
    const picked = await modal({ title: '试听声音', wide: true, buttons: [['', '关闭']], body: `<p>「${esc(line)}」</p><p class="muted">${S.info.minimax.ready ? '每个 MiniMax 声音第一次试听约 1 分钱左右，听过的不再收费。' : ''}</p><div class="voices">${S.info.voices.map(x => `<div class="row"><button type="button" class="btn small" data-try="${esc(x.id)}">${icon('Play')}听</button><span class="grow">${esc(x.name)}<small>　${esc(x.group)}</small></span><button type="button" class="link" data-use="${esc(x.id)}">${x.id === video().voice ? '正在用' : '用这个'}</button></div>`).join('')}</div>`,
      ready(form) {
        form.onclick = async e => {
          const use = e.target.closest('[data-use]'), hear = e.target.closest('[data-try]');
          if (use) { hush(); asked++; $('modal').close(); inputs.voice(use.dataset.use); return; }
          if (!hear) return;
          const mine = ++asked, id = hear.dataset.try, film = { ...video(), voice: id }, [run] = v.runsOf({ ...film, shots: [{ text: line, stop: true }] }); hush(); hear.disabled = true;
          try { const clip = await call('speak', voiceJob(film, run)); if (mine !== asked || !$('modal').open) return; ctx = new AudioContext(); const b = ctx.createBuffer(1, clip.samples.length, clip.rate), s = ctx.createBufferSource(), g = ctx.createGain(); b.copyToChannel(clip.samples, 0); s.buffer = b; g.gain.value = levelOf(clip.samples); s.connect(g).connect(ctx.destination); s.start(); }
          catch (error) { toast(error.message, 6000); } finally { hear.disabled = false; }
        };
      } });
    asked++; hush(); return picked;
  },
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
  narration(t) { edit(x => { v.setRaw(x.shots[chosen], t); }, 'narration' + chosen); soon(); },
  videoTitle(t) { edit(x => { x.title = t; }, 'videoTitle'); soon(); },
  voice(id) { remember(id); edit(x => { x.voice = id; }); render(); }, 
  pace(k) { if (!styles()[k]) return; rememberPace(k); edit(x => { Object.assign(x, paceStyle(k)); }); render(); },
  hold(k) { edit(x => { if (k === '') delete x.shots[chosen].hold; else x.shots[chosen].hold = +k; }); return build(); },
  mood(k) { edit(x => { if (k === '-') delete x.shots[chosen].mood; else x.shots[chosen].mood = k; }); return build(); }
};

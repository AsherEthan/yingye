// 配音、垫乐和音效混成一条音轨，再和画面一起编码。全部在本机完成。
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, canEncodeAudio, canEncodeVideo } from 'mediabunny';
import { FPS } from '../core/video.cjs';
const RATE = 48000;

function noise(ctx) { const b = ctx.createBuffer(1, RATE, RATE), d = b.getChannelData(0); let seed = 7; for (let i = 0; i < d.length; i++) { seed = (seed * 16807) % 2147483647; d[i] = seed / 1073741823.5 - 1; } return b; }
// 垫乐是现场合成的和弦，没有版权问题。
const CHORDS = [[110, 164.81, 246.94, 261.63], [87.31, 130.81, 220, 329.63], [73.42, 146.83, 174.61, 261.63], [82.41, 123.47, 196, 293.66]];
function bed(ctx, to, duration) {
  const soft = ctx.createBiquadFilter(), gain = ctx.createGain(), step = 6; soft.type = 'lowpass'; soft.frequency.value = 760; soft.connect(gain).connect(to);
  gain.gain.setValueAtTime(0, 0); gain.gain.linearRampToValueAtTime(.05, 1.6); gain.gain.setValueAtTime(.05, Math.max(1.7, duration - 1.6)); gain.gain.linearRampToValueAtTime(0, duration);
  for (let t = 0, n = 0; t < duration; t += step, n++) CHORDS[n % 4].forEach((f, i) => { for (const detune of [-5, 5]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = i ? 'triangle' : 'sine'; o.frequency.value = f; o.detune.value = detune; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(i ? .5 : .9, t + 1.8); g.gain.setValueAtTime(i ? .5 : .9, t + step - .4); g.gain.linearRampToValueAtTime(0, t + step + 1.4); o.connect(g).connect(soft); o.start(t); o.stop(t + step + 1.5); } });
}
function hit(ctx, to, { t, kind }, hiss) {
  const g = ctx.createGain(); g.connect(to);
  if (kind === 'swoosh') { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = hiss; f.type = 'bandpass'; f.Q.value = .8; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2600, t + .32); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.13, t + .2); g.gain.exponentialRampToValueAtTime(.0001, t + .5); s.connect(f).connect(g); s.start(t); s.stop(t + .55); return; }
  const o = ctx.createOscillator(), low = kind === 'thud', length = low ? .26 : .07; o.type = 'sine';
  o.frequency.setValueAtTime(low ? 150 : 1250, t); o.frequency.exponentialRampToValueAtTime(low ? 48 : 820, t + length); g.gain.setValueAtTime(low ? .26 : .055, t); g.gain.exponentialRampToValueAtTime(.0001, t + length); o.connect(g); o.start(t); o.stop(t + length + .01);
}
// 只按有声部分算响度，各段拉到同一水平。
export function levelOf(samples) { let sum = 0, n = 0; for (let i = 0; i < samples.length; i += 3) if (Math.abs(samples[i]) > .01) { sum += samples[i] ** 2; n++; } return Math.min(5, .145 / Math.max(.01, Math.sqrt(sum / Math.max(1, n)))); }
// 把录音按时间轴排好。from、to 是时间轴上要听的范围，t0 是开始播放的时刻。接口处各留几毫秒淡入淡出，不会有咔哒声。
export function playVoice(ctx, to, line, clips, { from = 0, until = Infinity, t0 = 0 } = {}) {
  const buffers = new Map(), sources = [];
  for (const part of line.audio) {
    const clip = clips[part.run]; if (!clip) continue;
    const a = Math.max(part.from ?? 0, from - part.at), b = Math.min(part.to ?? clip.duration, until - part.at); if (b - a < .01) continue;
    if (!buffers.has(part.run)) { const made = ctx.createBuffer(1, clip.samples.length, clip.rate); made.copyToChannel(clip.samples, 0); buffers.set(part.run, { made, level: levelOf(clip.samples) }); }
    const { made, level } = buffers.get(part.run), s = ctx.createBufferSource(), g = ctx.createGain(), when = Math.max(0, t0 + part.at + a - from), skip = Math.max(0, -(t0 + part.at + a - from));
    s.buffer = made; g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(level, when + .006); g.gain.setValueAtTime(level, Math.max(when + .006, when + b - a - .006)); g.gain.linearRampToValueAtTime(0, Math.max(when + .008, when + b - a));
    s.connect(g).connect(to); s.start(when, a + skip, b - a); sources.push(s);
  }
  return sources;
}
export async function mixdown({ line, clips, hits, music, level = 1 }) {
  const ctx = new OfflineAudioContext(2, Math.ceil(line.duration * RATE), RATE), limit = ctx.createDynamicsCompressor(), voice = ctx.createGain();
  Object.assign(limit.threshold, { value: -3 }); limit.knee.value = 2; limit.ratio.value = 16; limit.attack.value = .002; limit.release.value = .12; limit.connect(ctx.destination);
  const press = ctx.createDynamicsCompressor(); press.threshold.value = -26; press.ratio.value = 2.6; press.attack.value = .006; press.release.value = .16; voice.connect(press).connect(limit);
  playVoice(ctx, voice, line, clips);
  if (music && level) { const back = ctx.createGain(); back.gain.value = level; back.connect(limit); bed(ctx, back, line.duration); const hiss = noise(ctx); for (const h of hits) hit(ctx, back, h, hiss); }
  return ctx.startRendering();
}
// 隔几帧让一下，后台出片时界面才不会卡。
const rest = () => new Promise(go => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); go(); }; c.port2.postMessage(0); });
export async function encode({ canvas, draw, duration, audio, say = () => {}, cancelled = () => false, rate = 6e6, fps = FPS, title = '' }) {
  // 精简版系统可能缺少编码组件，先说清楚，不等做到一半才失败。
  if (!await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 }) || !await canEncodeVideo('avc', { width: canvas.width, height: canvas.height, bitrate: rate })) throw new Error('这台电脑缺少视频编码组件。' + (navigator.userAgent.includes('Mac') ? '请把系统更新到最新版本后再试。' : '请在 Windows「设置 → 可选功能」里添加「媒体功能包」，重启后再导出。'));
  const target = new BufferTarget(), output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const picture = new CanvasSource(canvas, { codec: 'avc', bitrate: rate, keyFrameInterval: 2 }), sound = new AudioBufferSource({ codec: 'aac', bitrate: 192000 });
  output.addVideoTrack(picture, { frameRate: fps }); output.addAudioTrack(sound);
  if (title) output.setMetadataTags({ title });
  await output.start();
  const began = performance.now(), total = Math.round(duration * fps);
  try {
    await sound.add(audio); sound.close();
    for (let i = 0; i < total; i++) { if (cancelled()) throw new Error('已取消导出'); await draw(i / fps); await picture.add(i / fps, 1 / fps); if (i % 2) await rest(); if (i % 15 === 0) say(i / total, i > fps * 3 ? (performance.now() - began) / 1000 / i * (total - i) : 0); }
    await output.finalize();
  } catch (error) { await output.cancel().catch(() => {}); throw error; }
  return new Uint8Array(target.buffer);
}
// 只要旁白时用，方便拿到剪映里自己剪。
export function wav(audio) {
  const x = audio.getChannelData(0), b = new DataView(new ArrayBuffer(44 + x.length * 2)), word = (at, s) => { for (let i = 0; i < 4; i++) b.setUint8(at + i, s.charCodeAt(i)); };
  word(0, 'RIFF'); b.setUint32(4, 36 + x.length * 2, true); word(8, 'WAVE'); word(12, 'fmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, audio.sampleRate, true); b.setUint32(28, audio.sampleRate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); word(36, 'data'); b.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return new Uint8Array(b.buffer);
}
// 写进文件夹之前自己先验一遍：打得开、时长对、有声音。
export async function verify(bytes, duration, audio) {
  if (!audio.getChannelData(0).some(x => Math.abs(x) > .02)) throw new Error('成片里没有声音，这次没有导出。请再试一次。');
  const el = document.createElement('video'), url = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })); el.preload = 'metadata'; el.muted = true;
  try {
    await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('成片打不开，这次没有导出。请再试一次。')), 20000), end = f => () => { clearTimeout(t); f(); }; el.onloadedmetadata = end(ok); el.onerror = end(() => no(new Error('成片打不开，这次没有导出。请再试一次。'))); el.src = url; });
    if (Math.abs(el.duration - duration) > .5) throw new Error('成片时长不对，这次没有导出。请再试一次。');
  } finally { el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); }
}

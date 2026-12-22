// 配音、垫乐和音效混成一条音轨，再和画面一起编码。全部在本机完成。
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource } from 'mediabunny';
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
export async function mixdown({ line, clips, hits, music }) {
  const ctx = new OfflineAudioContext(2, Math.ceil(line.duration * RATE), RATE), limit = ctx.createDynamicsCompressor(), voice = ctx.createGain();
  Object.assign(limit.threshold, { value: -3 }); limit.knee.value = 2; limit.ratio.value = 16; limit.attack.value = .002; limit.release.value = .12; limit.connect(ctx.destination);
  const press = ctx.createDynamicsCompressor(); press.threshold.value = -26; press.ratio.value = 2.6; press.attack.value = .006; press.release.value = .16; voice.connect(press).connect(limit);
  // 只按有声部分算响度，各段拉到同一水平。
  for (const { at, run } of line.audio) {
    const { samples, rate } = clips[run]; let sum = 0, n = 0; for (let i = 0; i < samples.length; i += 3) if (Math.abs(samples[i]) > .01) { sum += samples[i] ** 2; n++; }
    const b = ctx.createBuffer(1, samples.length, rate), s = ctx.createBufferSource(), g = ctx.createGain(); b.copyToChannel(samples, 0); s.buffer = b; g.gain.value = Math.min(5, .145 / Math.max(.01, Math.sqrt(sum / Math.max(1, n)))); s.connect(g).connect(voice); s.start(Math.max(0, at), Math.max(0, -at));
  }
  if (music) { bed(ctx, limit, line.duration); const hiss = noise(ctx); for (const h of hits) hit(ctx, limit, h, hiss); }
  return ctx.startRendering();
}
// 隔几帧让一下，后台出片时界面才不会卡。
const rest = () => new Promise(go => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); go(); }; c.port2.postMessage(0); });
export async function encode({ canvas, draw, duration, audio, say = () => {}, cancelled = () => false }) {
  const target = new BufferTarget(), output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const picture = new CanvasSource(canvas, { codec: 'avc', bitrate: 6e6, keyFrameInterval: 2 }), sound = new AudioBufferSource({ codec: 'aac', bitrate: 192000 });
  output.addVideoTrack(picture, { frameRate: FPS }); output.addAudioTrack(sound);
  await output.start();
  const total = Math.round(duration * FPS);
  try {
    await sound.add(audio); sound.close();
    for (let i = 0; i < total; i++) { if (cancelled()) throw new Error('已取消导出'); await draw(i / FPS); await picture.add(i / FPS, 1 / FPS); if (i % 2) await rest(); if (i % 15 === 0) say(i / total); }
    await output.finalize();
  } catch (error) { await output.cancel().catch(() => {}); throw error; }
  return new Uint8Array(target.buffer);
}

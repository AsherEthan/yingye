'use strict';
// 讲述方式、停顿、整段配音、读音、字幕对准录音。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createMinimax } = require('../main/minimax.cjs'), V = require('../core/video.cjs'), fake = require('./fake-minimax.cjs');
const mm = 'mm:Chinese (Mandarin)_Reliable_Executive', film = (text, more) => V.createVideo(text, { voice: mm, speed: 1, flow: 1, music: false, ...more });
const near = (a, b, by = .03) => assert.ok(Math.abs(a - b) <= by, `${a} 应接近 ${b}`), first = s => s.search(/[\p{L}\p{N}]/u);
// 按假服务的规则造一份录音：开头空半秒，每字 0.2 秒，标点停 0.3 秒。late 是字词时间比录音早多少。
function record(run, late = 0) {
  const words = [], pauses = []; let t = .5, end = .5;
  for (const c of run.text) if (/[\p{L}\p{N}]/u.test(c)) { if (words.length && t - end > .1) pauses.push({ start: end, end: t }); words.push({ text: c, start: Math.max(0, t - late), end: t + .2 - late }); t += .2; end = t; } else if (/[，。！？、：—]/u.test(c)) { words.push({ text: c, start: t - late, end: t - late }); t += .3; }
  return { duration: end + .1, start: .5, end, pauses, words };
}
const gapAfter = (video, line, i) => line.shots[i + 1].times[Math.max(0, first(video.shots[i + 1].text))] - line.shots[i].spokenEnd;

test('标题当片名不念；井号、引用、加粗、分隔线不进旁白，分隔线处算一节', () => {
  const v = film('# 痛苦从哪来\n\n> 世界上的痛苦源于什么？\n\n---\n\n人出生时是**哭着**来的。\n\n## 第二节\n\n- 学会了比较。');
  assert.equal(v.title, '痛苦从哪来'); const said = v.shots.map(s => s.text).join('|'); assert.ok(!/[#>*]|---|痛苦从哪来/.test(said), said); assert.match(said, /哭着来的/); assert.equal(v.shots[0].part, true);
});
test('MiniMax 整段合成，换节和换语气才断；本机声音、旧片子仍一句一句', () => {
  const text = '第一句话。\n\n第二句话。\n\n第三句话。'; assert.equal(V.runsOf(film(text)).length, 1); assert.equal(V.runsOf(film(text, { voice: 'm1' })).length, 3);
  const old = film(text); delete old.flow; assert.equal(V.runsOf(old).length, 3);
  const mixed = film(text); mixed.shots[1].mood = 'sad'; assert.deepEqual(V.runsOf(mixed).map(r => r.mood), ['', 'sad', '']);
  assert.ok(V.runsOf(film('这是一句不长不短的话。\n\n'.repeat(80))).every(r => V.spoken(r.text) <= 200));
});
test('句子之间停多久由设定决定，录音原来停得长或短都一样；手动指定的优先', () => {
  const v = film('第一句话说完了。第二句话说完了。\n\n第三句话说完了。\n\n第四句话说完了。'); v.shots[2].hold = 2; const [run] = V.runsOf(v), clip = record(run), line = V.timeline(v, [clip]);
  v.shots.slice(0, -1).forEach((s, i) => near(gapAfter(v, line, i), V.restAfter(v, i) + .3)); near(gapAfter(v, line, 2), 2.3);
  for (const s of line.shots) for (let i = 1; i < s.times.length; i++) assert.ok(s.times[i] >= s.times[i - 1] - 1e-6);
  const parts = line.audio; assert.ok(parts.length > 1); parts.slice(1).forEach((p, i) => { assert.ok(p.from >= parts[i].to); assert.ok(p.at + p.from >= parts[i].at + parts[i].to - 1e-6, '两截声音重叠'); });
});
test('字词时间比录音早时，按录音里的停顿校准，字幕不抢跑', () => {
  const v = film('他只知道饿了就哭，饱了就睡。没有它你无法趋利避害。'), [run] = V.runsOf(v), want = V.timeline(v, [record(run)]), got = V.timeline(v, [record(run, .3)]);
  got.shots.forEach((s, i) => s.times.forEach((t, k) => near(t, want.shots[i].times[k], .16))); got.shots.forEach((s, i) => near(s.times[first(v.shots[i].text)], want.shots[i].times[first(v.shots[i].text)]));
});
test('竖线是停一下：不念、不上字幕、改回原文不丢', () => {
  const v = film('看见它就好。'); V.setRaw(v.shots[0], '看见｜它就好。'); assert.equal(v.shots[0].text, '看见它就好。'); assert.equal(V.rawOf(v.shots[0]), '看见｜它就好。');
  const [run] = V.runsOf(v); assert.ok(run.say.some(x => typeof x === 'number')); assert.match(V.wire(run.say), /看见<#0\.4\d*#>它就好/); assert.ok(!V.captions(v.shots[0].text).some(c => /｜/.test(c.text)));
});
test('讲述方式可以自己改、自己加；乱填的收回范围内，内置的删不掉', () => {
  const list = V.cleanStyles([{ id: 'calm', speed: 9, line: -1, pitch: 2.4, mood: 'x', name: ' ' }, { id: 'my-a1', name: '睡前故事', speed: .8, part: 3 }, { id: '__proto__', speed: 1 }, { id: '../x' }, null]), at = Object.fromEntries(list.map(s => [s.id, s]));
  assert.deepEqual(list.map(s => s.id), ['calm', 'talk', 'brisk', 'my-a1']); assert.equal(at.calm.speed, 1.3); assert.equal(at.calm.line, .2); assert.equal(at.calm.pitch, 2); assert.equal(at.calm.mood, 'calm'); assert.equal(at.calm.name, '沉下来讲'); assert.equal(at['my-a1'].part, 3);
  assert.equal(V.cleanStyles(Array.from({ length: 40 }, (_, i) => ({ id: 'my-' + i, name: 'x' }))).length, 20);
  const v = V.createVideo('看见它。', { voice: mm, ...V.styleFor(at['my-a1']) }); assert.equal(V.paceOf(v, at), 'my-a1'); assert.equal(V.paceOf(v, { ...at, 'my-a1': { ...at['my-a1'], speed: .9 } }), 'own'); assert.equal(v.speed, .8);
});
test('设了几秒就停几秒，正好等于自然停顿或更短也照办', () => {
  for (const gaps of [{ line: .3, stop: .3, part: .3 }, { line: .2, stop: 1.2, part: 2.5 }]) {
    const v = film('第一句话说完了。第二句话说完了。\n\n第三句话说完了。\n\n---\n\n第四句话说完了。', { gaps }), runs = V.runsOf(v), line = V.timeline(v, runs.map(r => { const c = record(r); return c; }));
    near(gapAfter(v, line, 0), gaps.line); near(gapAfter(v, line, 1), gaps.stop); near(gapAfter(v, line, 2), gaps.part);
  }
});
test('按实测点名念得太赶的镜头', () => {
  const v = film('这一句话念得实在是太快太快了。\n\n这一句话念得不快。'), [run] = V.runsOf(v), clip = record(run), k = 14; clip.words.forEach((w, i) => { const f = t => t < 3.4 ? .5 + (t - .5) * .4 : t - 1.74; w.start = f(w.start); w.end = f(w.end); }); clip.pauses = []; clip.end -= 1.74; clip.duration -= 1.74;
  assert.deepEqual(V.measure(v, V.timeline(v, [clip])).fast, [1], k);
});
test('语气、读音、换一版会送给 MiniMax，并另存一份；没用到时请求和存档都不变', async t => {
  const server = await fake.start(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-vo-')); t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const secret = { available: () => true, encrypt: s => Buffer.from(s), decrypt: b => b.toString() }, m = createMinimax({ dir, fetch, secret, host: server.host, pause: async () => {} }); await m.save({ key: 'good-key' });
  const job = more => m.speak({ text: '看见无明。', say: ['看见无明。'], voice: mm, speed: 1, ...more }), asked = server.state.asked;
  await job(); await job({ mood: '', dict: [], take: 0 }); assert.equal(asked.length, 1); assert.equal(asked[0].voice_setting.emotion, undefined); assert.equal(asked[0].pronunciation_dict, undefined);
  await job({ mood: 'calm' }); assert.equal(asked[1].voice_setting.emotion, 'calm'); await job({ dict: [{ from: '无明', to: 'wu2 ming2' }] }); assert.deepEqual(asked[2].pronunciation_dict.tone, ['无明/(wu2)(ming2)']);
  await job({ pitch: 0 }); assert.equal(asked.length, 3); await job({ pitch: -2 }); assert.equal(asked[3].voice_setting.pitch, -2); asked.pop(); await assert.rejects(job({ pitch: 99 }), /无效/);
  await job({ take: 1 }); assert.equal(asked.length, 4); await job({ take: 1 }); assert.equal(asked.length, 4);
});

'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createMinimax, readWav } = require('../main/minimax.cjs'), V = require('../core/video.cjs'), fake = require('./fake-minimax.cjs');
const secret = { available: () => true, encrypt: s => Buffer.from([...s].reverse().join('')), decrypt: b => [...b.toString()].reverse().join('') };
async function rig(t, state) {
  const server = await fake.start(state), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-mm-')), waits = []; t.after(server.close);
  const make = extra => createMinimax({ dir, fetch, secret, host: server.host, pause: async ms => { waits.push(ms); }, ...extra }); return { ...server, dir, waits, make, mm: make() };
}
const line = (text, voice = 'mm:Chinese (Mandarin)_Reliable_Executive') => ({ text, voice, speed: 1.1 });
test('密钥先验证再保存；磁盘上没有明文；带回自己的声音', async t => {
  const { mm, dir, make } = await rig(t); assert.deepEqual(mm.voices(), []); await assert.rejects(mm.speak(line('你好。')), /还没有填 MiniMax 密钥/);
  await assert.rejects(mm.save({ key: 'bad-key' }), /密钥无效/); assert.equal(mm.status().ready, false); await assert.rejects(mm.save({ key: '密钥' }), /重新复制/);
  const st = await mm.save({ key: ' good-key ', region: 'cn', model: 'speech-2.8-turbo' }); assert.equal(st.ready, true); assert.equal(JSON.stringify(st).includes('good-key'), false); assert.equal(mm.voices()[0].id, 'mm:my-own-1');
  assert.equal(fs.readFileSync(path.join(dir, 'minimax.json'), 'utf8').includes('good-key'), false); assert.equal(make().status().ready, true); mm.remove(); assert.equal(make().status().ready, false);
});
test('请求只带句子和音色；引号、括号、停顿标记不会变成指令；同一句只收一次费', async t => {
  const { mm, state, make } = await rig(t); await mm.save({ key: 'good-key' }); const text = '“早上好”(he2)<#9#>看房。';
  const [a, b] = await Promise.all([mm.speak(line(text)), mm.speak(line(text))]); assert.equal(a, b); await mm.speak(line(text)); await make().speak(line(text)); assert.equal(state.asked.length, 1);
  const q = state.asked[0]; assert.deepEqual(Object.keys(q).sort(), ['audio_setting', 'language_boost', 'model', 'output_format', 'stream', 'subtitle_enable', 'subtitle_type', 'text', 'text_normalization_mode', 'voice_setting']); assert.ok(!/[()<>“”]/.test(q.text), q.text); assert.equal(q.voice_setting.voice_id, 'Chinese (Mandarin)_Reliable_Executive'); assert.equal(q.model, 'speech-2.8-hd'); assert.ok(a.words.length); assert.ok(!state.leaked, '下载时间戳时带了密钥');
  await mm.speak(line('你好。', 'mm:Cantonese_GentleLady')); assert.equal(state.asked.at(-1).language_boost, 'Chinese,Yue');
});
test('太忙会等一等再试；欠费、密钥失效整体停下；敏感内容只影响这一句', async t => {
  const { mm, state, waits } = await rig(t); await mm.save({ key: 'good-key' });
  state.fail = (_, n) => n <= 2 ? 1002 : 0; await mm.speak(line('第一句。')); assert.equal(state.asked.length, 3); assert.ok(waits.some(w => w >= 15000));
  state.fail = null; state.balance = false; await assert.rejects(mm.speak(line('第二句。')), e => /余额不足/.test(e.message) && e.code === 'VOICE_HALT'); assert.equal(state.asked.length, 4); state.balance = true;
  state.fail = () => 1026; await assert.rejects(mm.speak(line('第三句。')), e => /「第三句。」.*敏感/.test(e.message) && !e.code);
});
test('断网有明确提示；时间戳拿不到照样出声', async t => {
  const gone = await fake.start(); gone.close();
  const { mm, make, state } = await rig(t); await mm.save({ key: 'good-key' }); await assert.rejects(make({ host: gone.host }).speak(line('断网。')), e => /连不上 MiniMax/.test(e.message) && e.code === 'VOICE_HALT');
  state.noWords = true; const c = await mm.speak(line('没有时间戳。')); assert.ok(c.samples.length && !c.words);
});
test('一分钟内的请求不超过官方上限', async t => {
  const { state, make, mm } = await rig(t); await mm.save({ key: 'good-key' }); let stopped = 0; const slow = make({ pause: () => { stopped++; return new Promise(() => {}); } });
  for (let i = 0; i < 25; i++) slow.speak(line(`第${i}句话。`)).catch(() => {}); await new Promise(r => setTimeout(r, 900)); assert.equal(state.asked.length, 20); assert.equal(stopped, 5);
});
test('有逐词时间就按它对字，读法不同的数字在前后之间补齐', () => {
  const { b, words } = fake.wav('总价一百二十万，今天看房。'), text = '总价120万，“今天”看房。', { samples, rate } = readWav(b), clip = { samples, rate, ...V.listen(samples, rate), words: words.map(w => ({ text: w.word, start: w.time_begin / 1000, end: w.time_end / 1000 })) }, at = V.alignWords(text, clip.words, clip);
  const said = c => words.find(w => w.word === c).time_begin / 1000; assert.ok(Math.abs(at[text.indexOf('今')] - said('今')) < .01); assert.ok(Math.abs(at[text.indexOf('房')] - said('房')) < .01); assert.ok(at[text.indexOf('1')] >= said('一') - .01 && at[text.indexOf('1')] < said('万')); at.forEach((t, i) => i && assert.ok(t >= at[i - 1] - 1e-9)); assert.equal(at.length, text.length + 1);
  assert.equal(V.alignWords('完全不同的一句话', clip.words, clip), null); assert.equal(V.billed('看房ok。'), 7);
});
test('超时后不自动重发，提示可能已经计费', async t => {
  const { mm, make, state } = await rig(t); await mm.save({ key: 'good-key' }); state.hang = true;
  await assert.rejects(make({ wait: 300 }).speak(line('等不到。')), e => /可能已经计费/.test(e.message) && e.code === 'VOICE_HALT'); assert.equal(state.asked.length, 1);
});
test('取消后排队的句子不再发出；同一句还有别人要就照做', async t => {
  const { mm, make, state } = await rig(t); await mm.save({ key: 'good-key' }); const go = [], slow = make({ pause: () => new Promise(r => go.push(r)) });
  await Promise.all(Array.from({ length: 20 }, (_, i) => slow.speak(line(`先占满${i}。`)))); assert.equal(state.asked.length, 20);
  const a = slow.speak({ ...line('不要了。'), job: 'a' }), b = slow.speak({ ...line('还有人要。'), job: 'a' }), c = slow.speak({ ...line('还有人要。'), job: 'c' }); slow.stop('a');
  const real = Date.now; Date.now = () => real() + 61000; try { go.forEach(r => r()); await assert.rejects(a, /已取消/); assert.equal(await b, await c); } finally { Date.now = real; }
  assert.equal(state.asked.length, 21); assert.ok(!state.asked.some(q => /不要了/.test(q.text)));
});
test('换了账户，自己的声音不串；公用音色照样复用；换模型会重新配', async t => {
  const { mm, state } = await rig(t); await mm.save({ key: 'good-key' }); await mm.speak(line('你好。', 'mm:my-own-1')); await mm.speak(line('你好。')); assert.equal(state.asked.length, 2);
  await mm.save({ key: 'other-key' }); await mm.speak(line('你好。')); assert.equal(state.asked.length, 2); await mm.speak(line('你好。', 'mm:my-own-1')); assert.equal(state.asked.length, 3);
  await mm.save({ model: 'speech-2.8-turbo' }); await mm.speak(line('你好。')); assert.equal(state.asked.at(-1).model, 'speech-2.8-turbo');
});
test('存下的录音缺了一截就重新配，不会拿来用', async t => {
  const { mm, dir, state } = await rig(t); await mm.save({ key: 'good-key' }); const full = await mm.speak(line('一段完整的录音。')), store = path.join(dir, 'voice-cache'), f = path.join(store, fs.readdirSync(store).find(x => x.endsWith('.wav')));
  await new Promise(setImmediate); fs.truncateSync(f, Math.floor(fs.statSync(f).size / 2)); assert.equal((await mm.speak(line('一段完整的录音。'))).samples.length, full.samples.length); assert.equal(state.asked.length, 2);
});
test('逐词时间不可信时改用停顿推算，字幕不会倒着走', () => {
  const shots = V.buildShots('今天看房。'), run = V.runsOf(shots)[0].text, base = { duration: 1.4, start: .1, end: 1.3, pauses: [] }, word = (k, scale = 1, off = 0) => [...'今天看房'].map((c, i) => ({ text: c, start: off + i * .3 * scale, end: off + (i + 1) * .3 * scale })).slice(0, k);
  assert.ok(V.alignWords(run, word(4, 1, .1), base)); for (const bad of [word(4, 1, 2), word(4, .01, .1), word(4).reverse()]) assert.equal(V.alignWords(run, bad, base), null);
  const srt = V.srt(shots, V.timeline(shots, [{ ...base, words: word(4, 1, 2) }])), [, a, b] = /(\S+) --> (\S+)/.exec(srt); assert.ok(a < b, srt);
});

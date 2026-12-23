'use strict';
const fs = require('node:fs'), path = require('node:path');
const { readable, listen } = require('../core/video.cjs');
// sid 是 Kokoro 语音包里的编号。
const VOICES = { m1: { name: '男声 · 沉稳', sid: 68 }, m2: { name: '男声 · 清晰', sid: 60 }, f1: { name: '女声 · 自然', sid: 5 }, f2: { name: '女声 · 明快', sid: 38 } };

function createVoice({ dir, fork, wait = 60000 }) {
  const cache = new Map(), waiting = new Map(), going = new Map();
  let child = null, n = 0, idle, line = Promise.resolve();
  const available = () => ['model.onnx', 'voices.bin', 'tokens.txt', 'lexicon-zh.txt'].every(f => fs.existsSync(path.join(dir, f)));
  function start() {
    const self = child = fork(path.join(__dirname, 'voice-worker.cjs'), dir);
    child.on('message', ({ id, error, samples, rate }) => { const job = waiting.get(id); waiting.delete(id); if (job) error ? job.fail(new Error(error)) : job.done({ samples, rate }); });
    child.on('exit', () => { if (child !== self) return; child = null; for (const job of waiting.values()) job.fail(new Error('语音进程意外退出')); waiting.clear(); });
  }
  // 引擎卡住时不能一直等：到点就结束语音进程，下一句会重新启动。
  function ask(message, limit) {
    return new Promise((done, fail) => {
      const timer = setTimeout(() => { const stuck = child; child = null; waiting.delete(message.id); stuck?.kill(); fail(new Error('等得太久，已停止')); }, limit), end = fn => value => { clearTimeout(timer); fn(value); };
      waiting.set(message.id, { done: end(done), fail: end(fail) }); child.postMessage(message);
    });
  }
  // 同一句只合成一次，不同的句子排队，计时才准。
  function speak({ text, say = [text], dict = [], voice, speed } = {}) {
    // 本机语音不认停顿和拼音：停顿改成逗号，读法只支持换成同音字。
    let said = say.map(x => typeof x === 'number' ? '，' : x).join('').replace(/([，。！？；：、,.!?;:][”’"」』）)]*)，/gu, '$1');
    for (const d of dict) if (d?.from && /^[\p{Script=Han}]+$/u.test(d.to || '')) said = said.replaceAll(d.from, d.to);
    const input = { text: said, voice, speed }, key = JSON.stringify([said, voice, speed]);
    if (!going.has(key)) { const job = line.then(() => make(input, key)); line = job.catch(() => {}); going.set(key, job); job.catch(() => {}).finally(() => going.delete(key)); }
    return going.get(key);
  }
  async function make({ text, voice, speed }, key) {
    if (!available()) throw new Error('没有找到语音包，暂时不能配音。');
    if (typeof text !== 'string' || !text.trim() || text.length > 3000 || !VOICES[voice] || !(speed >= .7 && speed <= 1.4)) throw new Error('配音内容或设置无效。');
    if (cache.has(key)) return cache.get(key);
    clearTimeout(idle);
    if (!child) start();
    const id = ++n;
    try {
      const { samples, rate } = await ask({ id, text: readable(text), sid: VOICES[voice].sid, speed }, wait + text.length * 400);
      if (!samples.length) throw new Error('没有生成声音');
      const heard = listen(samples, rate); if (!heard) throw new Error('没有生成声音');
      const clip = { samples, rate, ...heard };
      cache.set(key, clip);
      if (cache.size > 120) cache.delete(cache.keys().next().value);
      return clip;
    } catch (error) { throw new Error('这段配音没有生成：' + error.message); }
    finally { if (!waiting.size) { clearTimeout(idle); idle = setTimeout(() => child?.kill(), 90000); idle.unref?.(); } }
  }
  return { available, speak, stop: () => { clearTimeout(idle); child?.kill(); }, voices: () => Object.entries(VOICES).map(([id, v]) => ({ id, name: v.name })) };
}
module.exports = { createVoice, VOICES };

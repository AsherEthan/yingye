'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { EventEmitter } = require('node:events');
const { createVoice } = require('../main/voice.cjs'), { exportVideo } = require('../main/video-export.cjs');
const tone = () => Float32Array.from({ length: 4800 }, (_, i) => Math.sin(i / 8) * .3);
function rig(answer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-voice-')); for (const f of ['model.onnx', 'voices.bin', 'tokens.txt', 'lexicon-zh.txt']) fs.writeFileSync(path.join(dir, f), '');
  const log = { forks: 0, asked: [], most: 0 }; let now = 0;
  const voice = createVoice({ dir, wait: 60, fork: () => { log.forks++; const c = new EventEmitter(); c.kill = () => setImmediate(() => c.emit('exit')); c.postMessage = m => { log.asked.push(m.text); log.most = Math.max(log.most, ++now); setTimeout(() => { now--; const r = answer(m, log); if (r) c.emit('message', { id: m.id, rate: 24000, ...r }); }, 5); }; return c; } });
  return { voice, log };
}
const line = text => ({ text, voice: 'm1', speed: 1 });
test('同一句只合成一次，不同的句子一句句来', async () => {
  const { voice, log } = rig(() => ({ samples: tone() })); await Promise.all([voice.speak(line('甲')), voice.speak(line('甲')), voice.speak(line('乙')), voice.speak(line('丙'))]); await voice.speak(line('甲'));
  assert.deepEqual(log.asked, ['甲', '乙', '丙']); assert.equal(log.most, 1); assert.equal(log.forks, 1); voice.stop();
});
test('语音引擎卡住会到点停下，下一句换新进程照常', async () => {
  const { voice, log } = rig(m => m.text === '卡' ? null : { samples: tone() });
  await assert.rejects(voice.speak(line('卡')), /等得太久/); assert.ok((await voice.speak(line('好'))).samples.length); assert.equal(log.forks, 2); voice.stop();
});
test('无声的录音报错，不当成功', async () => { const { voice } = rig(() => ({ samples: new Float32Array(4800) })); await assert.rejects(voice.speak(line('静')), /没有生成声音/); voice.stop(); });
test('导出：看片子实际用的照片；同名同时导出各占一个文件夹', async () => {
  const exportRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-out-')), files = [{ name: '视频.mp4', bytes: 'x' }], project = { name: '院子', video: { shots: [] }, assets: { a: { publicOk: false }, b: {} } };
  await assert.rejects(exportVideo({ project, exportRoot, files, assetIds: ['a'] }), /不可公开/); await assert.rejects(exportVideo({ project, exportRoot, files, assetIds: ['gone'] }), /已经从作品中删除/); await assert.rejects(exportVideo({ project, exportRoot, files }), /清单/); assert.deepEqual(fs.readdirSync(exportRoot), []);
  const dirs = await Promise.all(Array.from({ length: 6 }, () => exportVideo({ project, exportRoot, files, assetIds: ['b'] }))); assert.equal(new Set(dirs.map(d => d.dir)).size, 6); assert.equal(fs.readdirSync(exportRoot).length, 6);
});

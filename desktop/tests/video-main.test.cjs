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

const O = require('../core/output.cjs');
test('文件名用片名：去掉 Markdown 记号和不能用的字符，不会空、不会太长', () => {
  assert.equal(O.fileName('# 痛苦来源于分辨能力'), '痛苦来源于分辨能力'); assert.equal(O.fileName('a/b:c?"d"'), 'a b c d'); assert.equal(O.fileName('  ...'), '作品'); assert.equal(O.fileName('CON'), '_CON'); assert.equal([...O.fileName('🏠'.repeat(50))].length, 30); assert.equal(O.fileName('../../x'), 'x');
  const d = new Date(2026, 11, 2, 9, 5); assert.equal(O.folderName('片名', d), '片名 2026-12-02 0905'); assert.equal(O.folderName('片名', d, 'date'), '2026-12-02 0905 片名');
});
test('导出选项乱填也有合理的值，竖版封面始终在', () => {
  const o = O.cleanOutput({ quality: '__proto__', fps: 999, covers: ['x', '4x3'], srt: 'no', burn: false }); assert.deepEqual([o.quality, o.fps, o.covers, o.srt, o.burn], ['normal', 30, ['9x16', '4x3'], true, false]); assert.deepEqual(O.cleanOutput(null).covers, ['9x16', '3x4']);
});
test('发布文案分栏，没写的栏不出现；标题超长只提醒', () => {
  assert.equal(O.postOf({ title: '片名', tags: '', summary: '', body: '正文。' }), '【标题】\n片名\n\n【正文】\n正文。'); assert.deepEqual(['dy', 'xhs', 'sph'].map(k => O.titleFit('字'.repeat(25), k).ok), [true, false, false]); assert.equal(O.titleOf('片名', { xhs: ' 另写的 ' }, 'xhs'), '另写的'); assert.equal(O.titleOf('片名', { xhs: ' ' }, 'xhs'), '片名');
  assert.match(O.postOf({ title: '片名', titles: { xhs: '小红书用的', dy: ' ' }, tags: '#认知', summary: '', body: '正文。' }), /【标题】\n片名\n\n【小红书标题】\n小红书用的\n\n【话题】\n#认知\n\n【正文】/);
});
test('导出不接受重名和带路径的文件', async () => {
  const exportRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-out-')), project = { name: '院子', assets: {} };
  for (const files of [[{ name: 'a.jpg', bytes: 'x' }, { name: 'A.jpg', bytes: 'x' }], [{ name: '../a.mp4', bytes: 'x' }], [{ name: 'a.exe', bytes: 'x' }]]) await assert.rejects(exportVideo({ project, exportRoot, files, assetIds: [] }), /无效/); assert.deepEqual(fs.readdirSync(exportRoot), []);
});

'use strict';
// 保存循环的时序。用可控的延迟响应代替磁盘。
const test = require('node:test'), assert = require('node:assert/strict'), { buildSync } = require('esbuild'), path = require('node:path');
const code = buildSync({ stdin: { contents: "export * from './state.js'", resolveDir: path.join(__dirname, '../renderer') }, bundle: true, write: false, format: 'cjs', platform: 'node' }).outputFiles[0].text;
function setup() {
  const pending = [], disk = []; let n = 0;
  globalThis.window = { studio: { saveSettings: async () => ({ value: {} }), save: project => { const copy = structuredClone(project); return new Promise(done => pending.push(ok => { if (ok) disk.push(copy); done(ok ? { value: { updatedAt: 't' + ++n } } : { error: { message: '磁盘已满' } }); })); } } };
  const module = { exports: {} }; new Function('module', 'exports', 'require', code)(module, module.exports, require);
  const s = module.exports; s.S.info = { settings: { platforms: ['xhs'] } }; s.newProject();
  return { s, pending, disk, tick: () => new Promise(r => setImmediate(r)) };
}
test('第一次保存未完成时又有修改，关窗要等最后一次落盘', async () => {
  const { s, pending, disk, tick } = setup();
  s.commit(p => { p.name = '一'; }); const auto = s.flush(); await tick(); s.commit(p => { p.name = '二'; });
  let closed = null; const closing = s.flush().then(ok => { closed = ok; });
  pending.shift()(true); await tick(); assert.equal(closed, null); assert.equal(pending.length, 1);
  pending.shift()(true); await closing; await auto; assert.equal(closed, true); assert.equal(disk.at(-1).name, '二'); assert.equal(s.S.saved, 'saved');
});
test('最后一次保存失败会如实返回，修改还在，之后可以重试', async () => {
  const { s, pending, disk, tick } = setup(); const log = console.error; console.error = () => {};
  s.commit(p => { p.name = '一'; }); const first = s.flush(); await tick(); pending.shift()(false); assert.equal(await first, false); console.error = log;
  assert.equal(s.S.saved, 'error'); assert.equal(s.S.project.name, '一'); const again = s.flush(); await tick(); pending.shift()(true); assert.equal(await again, true); assert.equal(disk[0].name, '一');
});
test('保存失败时不能离开当前作品', async () => {
  const { s, pending, tick } = setup(); const log = console.error; console.error = () => {};
  s.commit(p => { p.name = '一'; }); const leaving = s.leave(); await tick(); pending.shift()(false); await assert.rejects(leaving, /没有保存成功/); console.error = log;
});
test('换了字段就另起一步撤销，同一字段连续输入合并', () => {
  const { s } = setup(); s.commit(p => { p.name = 'a'; }, 'name'); s.commit(p => { p.name = 'ab'; }, 'name'); s.commit(p => { p.house = 'h'; }, 'house');
  assert.equal(s.S.undo.length, 2); s.undo(); assert.deepEqual([s.S.project.name, s.S.project.house], ['ab', '']); s.undo(); assert.equal(s.S.project.name, '未命名作品');
});

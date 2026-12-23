'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createAi, parse, cleanBase, SERVICES } = require('../main/ai.cjs'), fake = require('./fake-ai.cjs');
const secret = { available: () => true, encrypt: s => Buffer.from([...Buffer.from(s)].map(b => b ^ 90)), decrypt: b => Buffer.from([...b].map(x => x ^ 90)).toString() };
async function setup(t, state = {}, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-ai-')), server = await fake.start(state); t.after(() => { server.close(); for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f)); fs.rmdirSync(dir); });
  const options = { dir, fetch, secret, exe: '', hosts: { deepseek: server.host, anthropic: server.host }, ...more }; return { ai: createAi(options), options, dir, ...server };
}
test('没连过时说清楚去哪里连；连上后自动选好模型，向量模型不列出来', async t => {
  const { ai, dir } = await setup(t); assert.equal(ai.status().ready, false); await assert.rejects(ai.write({ source: '原文' }), /AI 服务/);
  await assert.rejects(ai.connect({ service: 'deepseek' }), /先填写密钥/); await assert.rejects(ai.connect({ service: 'deepseek', key: 'bad' }), /密钥无效/); assert.equal(ai.status().ready, false);
  const s = await ai.connect({ service: 'deepseek', key: ' good-key ' }), d = s.services.find(x => x.id === 'deepseek'); assert.equal(s.ready, true); assert.equal(s.model, 'deepseek-flash'); assert.deepEqual(d.models, ['deepseek-flash', 'deepseek-v4-pro']);
  assert.ok(!JSON.stringify(s).includes('good-key')); assert.ok(!fs.readFileSync(path.join(dir, 'ai.json'), 'utf8').includes('good-key'));
});
test('写稿带上固定要求和所选模型；重开后还连着', async t => {
  const { ai, options, state } = await setup(t); await ai.connect({ service: 'deepseek', key: 'good-key' }); ai.choose({ model: 'deepseek-v4-pro', instruction: '语气平实', wait: 60 });
  const got = await ai.write({ source: '原文', instruction: '短一点' }); assert.equal(got.wx.title, '早起半小时'); const { url, body } = state.asked[0]; assert.equal(url, '/chat/completions'); assert.equal(body.model, 'deepseek-v4-pro'); assert.deepEqual(JSON.parse(body.messages[1].content), { source: '原文', instruction: '语气平实\n短一点' });
  assert.ok(!('temperature' in body)); const again = createAi(options).status(); assert.equal(again.model, 'deepseek-v4-pro'); assert.equal(again.wait, 60); assert.ok((await ai.test()).seconds > 0);
});
test('Anthropic 用自己的格式；拒绝和截断照实说', async t => {
  const { ai, state } = await setup(t, { models: ['claude-haiku-5-5', 'claude-opus-5-6'] }); assert.equal((await ai.connect({ service: 'anthropic', key: 'good-key' })).model, 'claude-opus-5-6');
  assert.equal((await ai.write({ source: '原文' })).xhs.title, '早起的好处'); assert.equal(state.asked[0].headers['anthropic-version'], '2023-06-01'); assert.equal(state.asked[0].headers.authorization, undefined);
  state.stop = 'refusal'; await assert.rejects(ai.write({ source: '原文' }), /拒绝/); state.stop = 'max_tokens'; await assert.rejects(ai.write({ source: '原文' }), /截断/);
});
test('余额、模型、限流、格式错误各有说法，不带出密钥', async t => {
  const { ai, state } = await setup(t); await ai.connect({ service: 'deepseek', key: 'good-key' });
  for (const [status, message, want] of [[402, 'x', /余额不足/], [429, 'You exceeded your current quota, check billing', /余额不足/], [429, 'slow', /频繁/], [404, 'x', /换一个/], [403, 'x', /开通/], [503, 'x', /太忙/], [400, 'bad good-key here', /bad … here/]]) { state.fail = { status, body: { error: { message } } }; await assert.rejects(ai.write({ source: '原文' }), want); }
  state.fail = null; state.answer = '好的，这是稿子'; await assert.rejects(ai.write({ source: '原文' }), /没按格式|没有按格式/);
});
test('密钥只发给原来的地址，不跟着跳转走，外网必须加密', async t => {
  const { ai, state } = await setup(t), other = await fake.start(); t.after(other.close); await ai.connect({ service: 'deepseek', key: 'good-key' });
  await assert.rejects(ai.connect({ service: 'deepseek', base: other.host }), /再填一次/); state.redirect = other.host + '/models'; await assert.rejects(ai.connect({ service: 'deepseek' })); assert.deepEqual(other.state.keys, []);
  for (const bad of ['http://example.com/v1', 'ftp://x', 'abc', 'https://a:b@example.com', 'https://example.com/v1?key=1']) assert.throws(() => cleanBase(bad)); assert.equal(cleanBase('https://example.com/v1/chat/completions/'), 'https://example.com/v1'); assert.equal(cleanBase('http://localhost:11434/v1'), 'http://localhost:11434/v1');
  for (const [id, s] of Object.entries(SERVICES)) if (s.base) assert.equal(cleanBase(s.base), s.base, id);
});
test('自建接口可以没有密钥、没有模型列表', async t => {
  const { ai, host, state } = await setup(t, { open: true, noList: true }); let s = await ai.connect({ service: 'custom', base: host }); assert.equal(s.ready, false); await assert.rejects(ai.write({ source: '原文' }), /没有选模型/);
  s = ai.choose({ model: 'my-model' }); assert.equal(s.ready, true); await ai.write({ source: '原文' }); assert.equal(state.asked[0].body.model, 'my-model'); assert.equal(ai.remove('custom').use, '');
});
test('换了电脑密钥解不开时当作没连过；有 Claude Code 时照旧能用', async t => {
  const { ai, options } = await setup(t); await ai.connect({ service: 'deepseek', key: 'good-key' }); const moved = createAi({ ...options, secret: { ...secret, decrypt() { throw new Error('x'); } } }).status(); assert.equal(moved.ready, false); assert.equal(moved.services.find(s => s.id === 'deepseek').linked, false);
  const local = await setup(t, {}, { exe: 'claude.exe', runner: async () => JSON.stringify({ result: JSON.stringify(fake.DRAFT) }) }); assert.equal(local.ai.status().name, '本机 Claude Code'); assert.equal((await local.ai.write({ source: '原文' })).xhs.tags, '#早起 #效率');
});
test('思考过程和代码围栏不影响读取', () => { assert.equal(parse('<think>{乱}</think>\n```json\n' + JSON.stringify(fake.DRAFT) + '\n```').xhs.title, '早起的好处'); assert.throws(() => parse('{}')); });

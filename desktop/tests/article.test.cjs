'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { buildSync } = require('esbuild');
const load = file => { const mod = { exports: {} }; new Function('module', 'exports', 'require', buildSync({ entryPoints: [path.join(__dirname, '../renderer', file)], bundle: true, write: false, format: 'cjs', platform: 'node' }).outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const A = load('article.js'), M = require('../core/model.cjs'), R = require('../core/review.cjs'), src = p => p.id + '.jpg';
const doc = (body, pages = [], more) => A.markup({ title: '标题', body, tags: '', pages, lang: 'zh', ...more }, src);
test('正文、加粗、图注、文末按规则出样式，标题不进正文', () => {
  const html = doc('先看**院子**。\n客厅朝南。\n延伸阅读：上一套\n下一期：露台', [{ id: 'a', note: '光从这里进来', after: 1 }]);
  assert.match(html, /font-size:15px;line-height:1\.75;color:#333;text-align:justify">先看<strong style="color:#000;font-weight:bold">院子<\/strong>。/); assert.match(html, /a\.jpg[\s\S]*font-size:12px;line-height:1\.75;color:#888;text-align:center">光从这里进来/);
  assert.match(html, /margin:28px 0 0;font-size:12px[^>]*>延伸阅读/); assert.match(html, /margin:0px 0 0;font-size:12px[^>]*>下一期/); assert.ok(!html.includes('标题')); assert.match(A.document({ title: '标题', body: '文', tags: '', pages: [] }, src), /user-select:none">标题/);
});
test('加粗里的特殊字符不会变成代码；不成对的星号原样留着', () => { assert.ok(doc('**<b>&**').includes('&lt;b&gt;&amp;</strong>')); assert.ok(doc('2 ** 3 和 **没写完').includes('2 ** 3 和 **没写完')); });
test('图片自动排在正文中间，不挤在开头；手动位置优先', () => {
  assert.deepEqual(A.placements(12, [{}, {}, {}].map(() => ({ after: null }))), [3, 6, 9]); assert.deepEqual(A.placements(1, [{ after: null }]), [1]); assert.deepEqual(A.placements(0, [{ after: null }]), [0]); assert.deepEqual(A.placements(5, [{ after: 0 }, { after: 9 }]), [0, 5]);
});
test('星号只留给公众号，其他平台和核对都看不到', () => {
  const p = M.createProject(); M.setSource(p, 'zh', 'body', '层高 **3.2 米**，朝南。'); assert.equal(M.resolve(p, 'xhs').body, '层高 3.2 米，朝南。'); assert.equal(M.resolve(p, 'wx').body, '层高 **3.2 米**，朝南。');
  const claims = R.collect([M.resolve(p, 'xhs'), M.resolve(p, 'wx')]); assert.equal(claims.length, 1); assert.equal(claims[0].places.length, 2); assert.equal(claims[0].text, '层高 3.2 米，朝南。'); assert.equal(load('outputs.js').postText(M.resolve(p, 'wx')), '层高 3.2 米，朝南。');
});
test('排版检查只指出不合规则的地方', () => {
  const ok = Array.from({ length: 9 }, (_, i) => i ? '一句短话。' : '看**院子**。').join('\n'); assert.deepEqual(A.habits({ body: ok, pages: [{ note: '说明' }] }), []); assert.deepEqual(A.habits({ body: '', pages: [] }), []);
  const bad = A.habits({ body: '长'.repeat(161) + '\n' + '短。\n'.repeat(12) + '**这一整句话全部都被加粗了所以重点就不清楚了**', pages: [{ note: '' }] }).join(); assert.match(bad, /第 1 段超过 160 字/); assert.match(bad, /整句加粗/); assert.match(bad, /没有图注/);
});

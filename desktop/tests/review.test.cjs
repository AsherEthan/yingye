'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClaims, claimKey, collect, reviewState } = require('../core/review.cjs');

const pages = n => Array.from({ length: n }, (_, i) => ({
  id: 'p' + i, assetId: 'a', style: 'paper', title: '', caption: '', note: ''
}));
const draft = (platform, changes = {}) => ({
  platform, lang: 'zh', title: '庭院', body: '看花', tags: '', summary: '', kicker: '',
  showBrand: true, passthrough: false, pages: pages(1), ...changes
});
const words = (text, kind) => extractClaims(text).flatMap(c =>
  c.hits.filter(h => h.kind === kind).map(h => h.word));

for (const line of [
  '120㎡|三百平米|一百二十平方米|3.2 米|两公里|十分钟|五万|1.2亿|800元',
  '二〇二六年|三个月|7天|20%|百分之三十',
  '$1,250,000|¥ 800|3,000 sq ft|9 ft|80 m²|5 minutes|2 miles|3 hours|two years',
  '2020年|２．５米|３０％|￥５００万|12.5 million|2,100 sq. ft.'
]) test('识别 ' + line, () => {
  assert.deepEqual(words(line.replaceAll('|', '，'), 'number'), line.split('|'));
});

test('有指代的数值与孤立数字分开', () => {
  for (const s of ['面积 3.2', '总价：500', '售价 1990', 'Price 2018', 'Area 12'])
    assert.equal(extractClaims(s).length, 1, s);
  assert.deepEqual(extractClaims('01 / 04\n第 1 张图。02. 庭院。编号 123。2024。一个人。一起看。'), []);
});

test('小数和 No. 1 不截断完整句，保留原文', () => {
  assert.deepEqual(extractClaims('  院子。层高 3.2 米，随时开放！No. 1 in town. Next.').map(c => c.text),
    ['层高 3.2 米，随时开放！', 'No. 1 in town.']);
});

test('承诺词和百分比', () => {
  for (const s of ['全天','随时','永久','唯一','第一','最好','绝对','保证','100%','顶级','稀缺','升值',
    'All day','always','guaranteed','the only tool','Best','No. 1','forever'])
    assert.ok(words(s, 'promise').length, s);
  assert.ok(words('100%', 'number').length);
});

test('叙述顺序、普通 only 和词内子串', () => {
  assert.deepEqual(extractClaims('第一张图，第一幅照片。最近最后一次。第一次看，第一眼喜欢。最初来到这里。\nOnly a look. We only visited once. Only 3 photos. Lonely, bestseller.'), []);
});

test('否定句仍需核对', () => {
  for (const s of ['不能随时使用','不保证升值','不是唯一','Not guaranteed','not always open'])
    assert.equal(extractClaims(s)[0].text, s);
});

test('英文时长、距离、单价和数字紧贴单位', () => {
  for (const s of ['3-hour', 'five-minute', '80m²', '2,500 sqft', '1.5 km', '三百万元', '$2.5M'])
    assert.deepEqual(words(s, 'number'), [s]);
});

test('普通名词、叙述词和编号不算承诺', () => {
  assert.deepEqual(extractClaims('保证金。第一组照片。最开始。No. 10. The only thing I noticed. Only then did we leave.'), []);
});

test('同字段调整句序保留确认，改币种或页面实例失效', () => {
  const d = draft('dy', { body: '售价$500。随时开放。' });
  d.pages[0].caption = d.body;
  const saved = {};
  for (const c of collect([d])) for (const p of c.places) saved[p.key] = { status: 'ok' };
  const confirmed = () => reviewState({ reviews: { claims: saved } }, [d]).claims.map(c => c.confirmed);
  d.body = '随时开放。售价$500。';
  assert.deepEqual(confirmed(), [true, true]);
  d.body = '随时开放。售价¥500。';
  assert.deepEqual(confirmed(), [true, false, true]);
  d.pages[0].id = 'replacement';
  assert.deepEqual(confirmed(), [false, false, false]);
});

test('多项超限只计一个平台，警告不阻止导出', () => {
  const d = draft('xhs', { title: '字'.repeat(21), body: '文'.repeat(1001), pages: pages(19) });
  const s = reviewState({ assets: { a: { publicOk: true } } }, [d]);
  assert.deepEqual(s.limits.map(l => l.level), ['warn','warn','warn']);
  assert.equal(s.total, 2);
  assert.equal(s.canExport, true);
  assert.equal(s.done, 2);
  assert.equal(s.complete, true);
});

test('排除话题，保留同句的真实数值', () => {
  assert.deepEqual(extractClaims('#最佳 #100㎡ ＃随时 #No1 #best #3.2米'), []);
  assert.deepEqual(words('#100㎡，实际 80㎡。#唯一', 'number'), ['80㎡']);
  assert.deepEqual(collect([draft('ig', { tags: '最佳 100㎡' })]), []);
});

test('键仅折叠宽度、大小写和空白', () => {
  const key = text => claimKey({ platform: 'x', field: 'body', text });
  assert.equal(key(' Ａ　３．２  ＦＴ '), key('a 3.2 ft'));
  const values = ['客厅3.2米','卧室3.2米','客厅32米','客厅3.2ft','能随时使用','不能随时使用',
    '$20','¥20','10m²','10m2','第一','第①'];
  assert.equal(new Set(values.map(key)).size, values.length);
});

test('合并跨平台、字段和同素材不同页面，新增位置失效', () => {
  const body = '随时开放。';
  const list = [draft('xhs', { body, title: body, pages: pages(2).map(p => ({ ...p, caption: body })) })];
  const [c] = collect(list);
  assert.equal(c.places.length, 4);
  assert.equal(new Set(c.places.map(p => p.key)).size, 4);
  const claims = Object.fromEntries(c.places.map(p => [p.key, { status: 'ok', note: '出处', text: body }]));
  const project = { reviews: { claims }, assets: { a: { publicOk: true } } };
  list[0].pages.reverse();
  list[0].body = '花园。' + body;
  const state = reviewState(project, list);
  assert.equal(state.claims[0].confirmed, true);
  assert.equal(state.claims[0].note, '出处');
  assert.equal(state.complete, true);
  assert.equal(state.done, 3);
  list.push(draft('x', { body }));
  const next = reviewState(project, list);
  assert.equal(next.claims.length, 1);
  assert.equal(next.claims[0].id, c.id);
  assert.equal(next.claims[0].confirmed, false);
  assert.equal(next.total, 4);
  assert.equal(next.done, 3);
  assert.equal(next.canExport, true);
  assert.equal(next.complete, false);
});

test('仅核对实际输出的字段，隐私提示沿用三条规则', () => {
  const page = { ...pages(1)[0], title: '1米', caption: '2米 门牌', note: '3米 TODO' };
  const fields = (platform, extra) => {
    const d = draft(platform, { title: '4米', summary: '5米', body: '6米 a@b.com', pages: [page], ...extra });
    const state = reviewState({}, [d]);
    assert.deepEqual(state.privacy.map(p => p.message).sort(), ['可能包含联系方式',
      ...(platform === 'wx' ? ['存在尚未确认的表述'] : platform === 'x' || extra ? [] : ['可能包含个人隐私'])].sort());
    return state.claims.map(c => c.places[0].field).sort();
  };
  assert.deepEqual(fields('wx'), ['body','note','summary','title']);
  assert.deepEqual(fields('x'), ['body']);
  assert.deepEqual(fields('ig'), ['body','caption','title']);
  for (const p of ['xhs','dy','tt']) {
    assert.deepEqual(fields(p), ['body','caption','title','title']);
    assert.deepEqual(fields(p, { passthrough: true }), ['body','title']);
    assert.deepEqual(fields(p, { pages: [{ ...page, style: 'plain' }] }), ['body','title']);
  }
});

test('授权按被引用素材去重，未确认可导出，不可公开阻断', () => {
  const list = [draft('ig', { pages: pages(2) }), draft('dy')];
  const assets = { a: { publicOk: null }, unused: { publicOk: false } };
  const s = reviewState({ assets }, list);
  assert.deepEqual([s.images.length,s.images[0].places.length,s.total,s.done,s.canExport,s.complete], [1,3,3,2,true,false]);
  assets.a.publicOk = false;
  const blocked = reviewState({ assets }, list);
  assert.deepEqual(blocked.blocked, ['a']);
  assert.equal(blocked.canExport, false);
});

const check = (platform, extra, level) => {
  const s = reviewState({ assets: { a: { publicOk: true } } }, [draft(platform, extra)]);
  assert.ok(s.limits.some(l => l.level === level), JSON.stringify(s.limits));
  assert.equal(s.canExport, level !== 'error');
  assert.equal(s.total, s.images.length + s.claims.length + 1);
};
for (const [p, field, max, level] of [
  ['xhs','title',20,'warn'], ['xhs','body',1000,'warn'], ['xhs','pages',18,'warn'],
  ['dy','pages',35,'warn'], ['x','pages',20,'error'], ['ig','pages',20,'error'],
  ['ig','body',2200,'error'], ['ig','tags',30,'error'], ['tt','title',90,'error'],
  ['tt','body',4000,'error'], ['tt','pages',35,'error']
]) test(p + ' ' + field + ' 上限 ' + max, () => {
  const value = n => field === 'pages' ? pages(n) : field === 'tags' ?
    Array.from({ length: n }, (_, i) => '#tag' + i).join(' ') : 'a'.repeat(n);
  check(p, { [field]: value(max) }, 'ok');
  check(p, { [field]: value(max + 1) }, level);
});

test('X 加权、网址和标签', () => {
  check('x', { body: '家'.repeat(139) + '😀' }, 'ok');
  check('x', { body: '家'.repeat(140), tags: '#a' }, 'error');
  const body = 'a'.repeat(256) + ' https://example.com/' + 'z'.repeat(100);
  check('x', { body }, 'ok');
  check('x', { body: 'a' + body }, 'error');
});

test('X 和 IG 按复制成品的空白与换行计数', () => {
  for (const [platform, max] of [['x', 280], ['ig', 2200]]) {
    const body = '  ' + 'a'.repeat(max - 6) + '\r\nb ';
    check(platform, { body, tags: ' #a ' }, 'ok');
    check(platform, { body, tags: ' #ab ' }, 'error');
  }
});

test('IG 合计长度和内嵌话题，TikTok 按 UTF-16', () => {
  check('ig', { body: '😀'.repeat(2200) }, 'ok');
  check('ig', { body: 'a'.repeat(2199), tags: '#a' }, 'error');
  check('ig', { body: '#home '.repeat(30), tags: '#garden' }, 'error');
  check('tt', { body: '😀'.repeat(2000) + 'a' }, 'error');
});

test('必填项与纯图、纯文字例外', () => {
  for (const p of ['xhs','dy','ig','tt']) check(p, { pages: [] }, 'error');
  check('wx', { pages: [] }, 'ok');
  for (const field of ['title','body']) check('wx', { [field]: '  ' }, 'error');
  check('x', { body: '', pages: [] }, 'error');
  check('x', { body: '' }, 'ok');
  check('x', { pages: [] }, 'ok');
});

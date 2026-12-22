'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const m = require('../core/model.cjs'), { migrate, readLegacy } = require('../core/migrate.cjs');
const make = (n = 3) => {
  const p = m.createProject({ id: 'p1' });
  const ids = Array.from({ length: n }, (_, i) => m.addAsset(p, { hash: String(i).repeat(64), ext: 'jpg', name: i + '.jpg', width: 1600, height: 1200, bytes: 10 }));
  m.addPages(p, ids);
  m.setSource(p, 'zh', 'title', '标题'); m.setSource(p, 'zh', 'body', '正文'); m.setSource(p, 'en', 'title', 'Title'); m.setSource(p, 'en', 'body', 'Body');
  return p;
};
const order = (p, k) => m.resolve(p, k).pages.map(x => x.assetId);

test('平台稿跟随对应语言的原稿，改过的不再被覆盖', () => {
  const p = make();
  assert.equal(m.resolve(p, 'dy').title, '标题'); assert.equal(m.resolve(p, 'x').body, 'Body');
  m.setText(p, 'x', 'body', 'Short'); m.setSource(p, 'en', 'body', 'New body');
  assert.equal(m.resolve(p, 'x').body, 'Short'); assert.equal(m.resolve(p, 'ig').body, 'New body');
  assert.equal(m.linkState(p, 'x', 'body'), 'outdated'); assert.equal(m.linkState(p, 'x', 'title'), 'linked');
  m.keepText(p, 'x', 'body'); assert.equal(m.linkState(p, 'x', 'body'), 'own');
  m.relinkText(p, 'x', 'body'); assert.equal(m.resolve(p, 'x').body, 'New body');
});
test('写回相同文字不算修改', () => {
  const p = make(); m.setText(p, 'dy', 'title', '标题'); assert.equal(m.linkState(p, 'dy', 'title'), 'linked');
  const rev = p.sources.zh.rev; m.setSource(p, 'zh', 'title', '标题'); assert.equal(p.sources.zh.rev, rev);
});
test('小红书的图序带动跟随的平台，单独调整后互不影响', () => {
  const p = make(); const before = order(p, 'xhs');
  m.movePage(p, 'xhs', 0, 2); assert.deepEqual(order(p, 'dy'), order(p, 'xhs')); assert.notDeepEqual(order(p, 'dy'), before);
  m.movePage(p, 'dy', 0, 1); const dy = order(p, 'dy');
  m.movePage(p, 'xhs', 2, 0); assert.deepEqual(order(p, 'dy'), dy); assert.deepEqual(order(p, 'tt'), order(p, 'xhs'));
});
test('调整 Instagram 取景不改小红书，也不打断图序跟随', () => {
  const p = make(), id = p.variants.xhs.pages[0].id;
  m.setPage(p, 'ig', id, { crop: { x: 0, y: 1, zoom: 9 } });
  assert.deepEqual(m.resolve(p, 'ig').pages[0].crop, { x: 0, y: 1, zoom: 2.5 });
  assert.deepEqual(m.resolve(p, 'xhs').pages[0].crop, { x: .5, y: .5, zoom: 1 });
  m.movePage(p, 'xhs', 0, 2); assert.deepEqual(m.resolve(p, 'ig').pages[2].crop, { x: 0, y: 1, zoom: 2.5 });
});
test('英文版不会带出中文图上文字，封面默认用本版标题', () => {
  const p = make(), [a, b] = p.variants.xhs.pages;
  m.setPage(p, 'xhs', a.id, { caption: '副标题' }); m.setPage(p, 'xhs', b.id, { title: '厨房', note: '图注' });
  const ig = m.resolve(p, 'ig').pages, dy = m.resolve(p, 'dy').pages;
  assert.equal(ig[0].title, 'Title'); assert.equal(ig[0].caption, ''); assert.equal(ig[1].title, '');
  assert.equal(dy[0].title, '标题'); assert.equal(dy[1].title, '厨房'); assert.equal(m.resolve(p, 'wx').pages[1].note, '图注');
  m.setPage(p, 'ig', b.id, { title: 'Kitchen' }); assert.equal(m.resolve(p, 'xhs').pages[1].title, '厨房');
});
test('封面标题可以清空，不会又变回默认标题', () => {
  const p = make(); m.setPage(p, 'xhs', p.variants.xhs.pages[0].id, { title: '' }); assert.equal(m.resolve(p, 'xhs').pages[0].title, '');
});
test('重新跟随小红书时保留单页文字和取景', () => {
  const p = make(), id = p.variants.xhs.pages[1].id;
  m.setPage(p, 'ig', id, { title: 'Kitchen', crop: { x: 0, y: 0, zoom: 2 } }); m.movePage(p, 'ig', 1, 0);
  assert.equal(p.variants.ig.pagesFrom, null); m.followPages(p, 'ig');
  assert.deepEqual(order(p, 'ig'), order(p, 'xhs')); assert.equal(m.resolve(p, 'ig').pages[1].title, 'Kitchen'); assert.equal(m.resolve(p, 'ig').pages[1].crop.zoom, 2);
  assert.deepEqual(Object.keys(p.variants.ig.overrides), [id]);
});
test('删除、换版式、越界移动', () => {
  const p = make(), id = p.variants.xhs.pages[0].id;
  assert.equal(m.movePage(p, 'dy', 0, 9), false); assert.equal(p.variants.dy.pagesFrom, 'xhs');
  m.setPage(p, 'ig', id, { title: 'A' }); m.removePage(p, 'tt', id); assert.equal(order(p, 'tt').length, 2); assert.equal(order(p, 'xhs').length, 3);
  m.removePage(p, 'xhs', id); assert.equal(order(p, 'ig').length, 2); assert.deepEqual(p.variants.ig.overrides, {});
  m.setStyle(p, 'dy', 'plain'); assert.ok(m.resolve(p, 'dy').pages.every(x => x.style === 'plain')); assert.ok(m.resolve(p, 'xhs').pages.every(x => x.style === 'cinema'));
});
test('同一张图只存一次素材，新图追加到已脱离的版本', () => {
  const p = make(2); m.movePage(p, 'wx', 0, 1);
  const same = m.addAsset(p, { hash: '0'.repeat(64), ext: 'jpg', name: 'x' }); assert.equal(Object.keys(p.assets).length, 2);
  m.addPages(p, [same]); assert.equal(order(p, 'wx').length, 3); assert.equal(order(p, 'dy').length, 3);
});
test('两份独立平台成稿直接进入平台稿，不写原稿', () => {
  const p = make(); const a = Object.keys(p.assets), before = order(p, 'dy');
  m.importFinished(p, 'xhs', { title: '成品', body: '正文甲', assetIds: [a[2], a[0]] }); m.importFinished(p, 'wx', { title: '长文', body: '正文乙' });
  assert.equal(p.sources.zh.title, '标题'); assert.equal(m.resolve(p, 'xhs').title, '成品'); assert.deepEqual(order(p, 'xhs'), [a[2], a[0]]);
  assert.equal(m.resolve(p, 'xhs').passthrough, true); assert.equal(m.resolve(p, 'xhs').pages[0].title, ''); assert.deepEqual(order(p, 'dy'), before);
});
test('关闭平台只停用，编辑内容还在；缺英文稿能识别', () => {
  const p = make(); m.setText(p, 'x', 'body', 'Mine'); m.setPlatforms(p, ['wx', 'xhs']); assert.deepEqual(p.platforms, ['xhs', 'wx']);
  m.setPlatforms(p, m.createProject().platforms); assert.equal(m.resolve(p, 'x').body, 'Mine');
  const q = m.createProject(); m.setSource(q, 'zh', 'body', '有'); assert.deepEqual(m.missingSource(q), ['x', 'ig', 'tt']); m.setLang(q, 'x', 'zh'); assert.deepEqual(m.missingSource(q), ['ig', 'tt']);
});
test('整理原稿的两个动作只在调用时生效', () => {
  const p = m.createProject(); m.setSource(p, 'zh', 'body', '# 首行\n\n第一段\n第二段\n\n#居住 #窗景');
  assert.equal(m.resolve(p, 'xhs').title, ''); assert.ok(m.liftTags(p, 'zh')); assert.equal(p.sources.zh.tags, '#居住 #窗景'); assert.ok(m.firstLineToTitle(p, 'zh'));
  assert.deepEqual([p.sources.zh.title, p.sources.zh.body], ['首行', '第一段\n第二段']); assert.equal(m.liftTags(p, 'zh'), false);
});

const jpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const legacy = () => ({ version: 1, source: '原文标题\n\n原文一段', kicker: '栏目', demo: true, demoEdited: true,
  xhs: { title: '手改标题', body: '手改正文', tags: '#a' }, wechat: { title: '长文标题', body: '长文正文' },
  photos: [{ src: jpg, name: '1.jpg', zoom: 1.7, x: .2, y: .9, style: 'paper', title: '封面', caption: '副题', note: '图注甲' }, { src: jpg, name: '2.jpg', zoom: 1, x: .5, y: .5, style: 'plain', title: '', caption: '', note: '图注乙' }] });
const addAsset = () => { let n = 0; return async () => ({ hash: String(n++).repeat(64), ext: 'jpg', bytes: 9, width: 10, height: 10 }); };
test('旧草稿迁移后文字、裁切和图注不变，原数据不被修改', async () => {
  const data = legacy(), copy = structuredClone(data), p = await migrate(data, { addAsset: addAsset(), id: 'm1' });
  assert.deepEqual(data, copy); assert.equal(p.demo, true); assert.equal(p.kicker, '栏目'); assert.deepEqual(p.platforms, ['xhs', 'wx']);
  const xhs = m.resolve(p, 'xhs'), wx = m.resolve(p, 'wx');
  assert.deepEqual([xhs.title, xhs.body, xhs.tags], ['手改标题', '手改正文', '#a']); assert.deepEqual([wx.title, wx.body, wx.tags], ['长文标题', '长文正文', '']);
  assert.deepEqual(xhs.pages[0].crop, { x: .2, y: .9, zoom: 1.7 }); assert.equal(xhs.pages[0].title, '封面'); assert.equal(xhs.pages[1].title, ''); assert.equal(xhs.pages[0].style, 'paper');
  assert.deepEqual(wx.pages.map(x => x.note), ['图注甲', '图注乙']); assert.ok(Object.values(p.assets).every(a => a.legacy && a.publicOk === null));
  m.setSource(p, 'zh', 'body', '新原稿'); assert.equal(m.resolve(p, 'xhs').body, '手改正文'); assert.equal(m.resolve(p, 'wx').body, '长文正文');
  m.movePage(p, 'xhs', 0, 1); assert.deepEqual(m.resolve(p, 'wx').pages.map(x => x.note), ['图注甲', '图注乙']);
});
test('损坏的旧草稿会拒绝', () => {
  for (const change of [d => { d.version = 2; }, d => { d.photos[0].src = 'https://x/y.jpg'; }, d => { d.photos[0].zoom = NaN; }, d => { delete d.wechat; }, d => { d.photos[1].style = 'x'; }]) {
    const d = legacy(); change(d); assert.throws(() => readLegacy(d), /无法识别/);
  }
});
test('从快照恢复成新草稿，记录留在原作品', () => {
  const p = make(); m.addRecord(p, 'xhs', { snapshotId: 's1', dir: 'd' }); assert.equal(m.statusOf(p, 'xhs'), 'exported'); assert.equal(m.statusOf(p, 'wx'), 'none');
  const q = m.fromSnapshot({ project: p }, { id: 'p2' }); assert.equal(q.id, 'p2'); assert.deepEqual(q.records, {}); m.setSource(q, 'zh', 'title', '改'); assert.equal(p.sources.zh.title, '标题');
});
test('只有改过的那一项提示原稿已更新', () => {
  const p = make(); m.setText(p, 'dy', 'title', '自己的标题'); m.setText(p, 'dy', 'body', '自己的正文');
  m.setSource(p, 'zh', 'body', '原稿新正文'); assert.equal(m.linkState(p, 'dy', 'body'), 'outdated'); assert.equal(m.linkState(p, 'dy', 'title'), 'own');
});
test('栏目名中英文分开，英文版不带出中文', () => {
  const p = make(); p.kicker = '窗边手记'; assert.equal(m.resolve(p, 'ig').kicker, ''); assert.equal(m.resolve(p, 'dy').kicker, '窗边手记');
  p.kickerEn = 'Window Notes'; assert.equal(m.resolve(p, 'ig').kicker, 'Window Notes');
});
test('切换语言时图上文字各存一份，来回切换不丢，也不带进英文版', () => {
  const p = make(), id = p.variants.xhs.pages[0].id; m.setPage(p, 'xhs', id, { title: '中文封面', caption: '中文配文' });
  m.setLang(p, 'xhs', 'en'); assert.equal(m.resolve(p, 'xhs').pages[0].caption, ''); assert.equal(m.resolve(p, 'ig').pages[0].caption, ''); assert.equal('alt' in m.resolve(p, 'xhs').pages[0], false);
  m.setPage(p, 'xhs', id, { caption: 'English' }); m.setLang(p, 'xhs', 'zh'); assert.deepEqual([m.resolve(p, 'xhs').pages[0].title, m.resolve(p, 'xhs').pages[0].caption], ['中文封面', '中文配文']);
  m.setLang(p, 'xhs', 'en'); assert.equal(m.resolve(p, 'xhs').pages[0].caption, 'English');
  m.setPage(p, 'ig', id, { caption: 'IG only' }); m.setLang(p, 'ig', 'zh'); assert.notEqual(m.resolve(p, 'ig').pages[0].caption, 'IG only'); m.setLang(p, 'ig', 'en'); assert.equal(m.resolve(p, 'ig').pages[0].caption, 'IG only');
});
test('来回切换语言不会吞掉原稿更新提示', () => {
  const p = make(); m.setText(p, 'wx', 'body', '独立正文'); m.setSource(p, 'zh', 'body', '新原稿'); assert.equal(m.linkState(p, 'wx', 'body'), 'outdated');
  m.setLang(p, 'wx', 'en'); assert.equal(m.linkState(p, 'wx', 'body'), 'own'); m.setLang(p, 'wx', 'zh'); assert.equal(m.linkState(p, 'wx', 'body'), 'outdated');
});
test('空白作品先导入小红书成品，其他平台不会拿到成品图', () => {
  const p = m.createProject(); const a = m.addAsset(p, { hash: 'a'.repeat(64), ext: 'jpg' }), b = m.addAsset(p, { hash: 'b'.repeat(64), ext: 'jpg' });
  m.importFinished(p, 'xhs', { body: '成品', assetIds: [a] }); m.addPages(p, [b]);
  assert.deepEqual(m.resolve(p, 'dy').pages.map(x => x.assetId), [b]); assert.deepEqual(m.resolve(p, 'xhs').pages.map(x => x.assetId), [a]);
});
test('导入公众号成品清掉旧摘要；指定独立的文稿与原稿相同也独立', () => {
  const p = make(); m.setText(p, 'wx', 'summary', '旧摘要'); m.importFinished(p, 'wx', { body: '新稿' }); assert.equal(m.resolve(p, 'wx').summary, '');
  m.ownText(p, 'dy', 'body', p.sources.zh.body); m.setSource(p, 'zh', 'body', '改了'); assert.notEqual(m.resolve(p, 'dy').body, '改了');
});

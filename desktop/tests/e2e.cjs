'use strict';
// 真实窗口端到端。用独立目录启动，不碰用户作品。node tests/e2e.cjs [截图目录]
const { _electron } = require('playwright-core'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yingye-e2e-')), shots = process.argv[2] && path.resolve(process.argv[2]);
const demo = n => path.join(__dirname, '../renderer/demo', n + '.jpg');
const jpegSize = file => { const b = fs.readFileSync(file); for (let p = 2; p < b.length;) { const m = b[p + 1], n = b.readUInt16BE(p + 2); if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)]; p += 2 + n; } };
let app, page; const errors = [];
async function start() {
  app = await _electron.launch({ executablePath: process.env.YINGYE_EXE || require('electron'), args: process.env.YINGYE_EXE ? [] : [path.join(__dirname, '..')], env: { ...process.env, YINGYE_HOME: home } });
  page = await app.firstWindow(); page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.waitForSelector('body[data-ready]');
}
const act = (name, arg) => page.locator(`[data-act="${name}"]${arg === undefined ? '' : `[data-arg="${arg}"]`}`).first().click();
const saved = () => page.waitForFunction(() => document.getElementById('saved')?.textContent === '已保存到本机');
const shot = async name => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, name + '.png') }); } };
const projects = () => fs.readdirSync(path.join(home, 'data/projects')).map(id => JSON.parse(fs.readFileSync(path.join(home, 'data/projects', id, 'project.json'), 'utf8')));
const pixels = () => page.evaluate(() => { const c = document.querySelector('#holder canvas'); return c && c.toDataURL('image/jpeg', .5).length + ':' + c.width + 'x' + c.height; });
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log('✔', name, Date.now() - t + 'ms'); };

(async () => {
  try {
    await start();
    await step('空白起点不留下空作品', async () => { await shot('01-空白'); assert.equal(fs.existsSync(path.join(home, 'data/projects')) && projects().length, fs.existsSync(path.join(home, 'data/projects')) ? 0 : false); });
    await step('先贴稿后加图，原文保持不变', async () => {
      const text = '先想一遍再问\n\n稿纸长 3.2 米，全天都能用。\n\n#AI工具 #工作方法', file = path.join(home, '笔记.txt'); fs.writeFileSync(file, text);
      await page.setInputFiles('#files', [file]); await page.waitForFunction(() => document.getElementById('f-body')?.value); await page.waitForSelector('#busy', { state: 'hidden' });
      assert.equal(await page.inputValue('#f-body'), text); assert.equal(await page.locator('.choice:not(:disabled)').count(), 2); await shot('01b-选做什么'); await act('makePost');
      await page.setInputFiles('#files', ['cover', '2', '3', '4'].map(demo)); await page.waitForFunction(() => document.querySelectorAll('.thumb').length === 4);
      await act('lift', 'tags'); await act('lift', 'title'); assert.equal(await page.inputValue('#f-title'), '先想一遍再问'); assert.equal(await page.inputValue('#f-tags'), '#AI工具 #工作方法');
      await saved(); assert.equal(projects().length, 1);
    });
    await step('六个平台各自预览，缺英文稿有提示', async () => {
      await page.waitForSelector('#holder canvas'); assert.match(await pixels(), /1080x1440/); await shot('02-小红书');
      await act('platform', 'ig'); await page.waitForSelector('#holder canvas'); assert.match(await pixels(), /1080x1350/);
      await act('tab', 'variant'); assert.ok(await page.getByText('还没有英文稿').count());
      await act('tab', 'source'); await page.fill('#f-title', 'From the Notebook'); await page.fill('#f-body', 'The paper is 10.5 ft long.'); await page.fill('#f-tags', '#home');
      await act('platform', 'x'); await act('tab', 'variant'); assert.match(await page.innerText('#tweet'), /10\.5 ft long/);
      await page.fill('#f-body', '你好'.repeat(80)); await page.waitForSelector('#xcount.red'); await shot('03-X超长'); await page.fill('#f-body', 'A quiet tool. Screen 10.5 ft.');
      assert.equal(await page.locator('#h-body').innerText().then(t => t.includes('已单独编辑')), true);
      await act('platform', 'wx'); await page.waitForSelector('#paper img'); await act('tab', 'variant'); await page.evaluate(() => { const el = document.getElementById('f-body'), i = el.value.indexOf('3.2 米'); el.setSelectionRange(i, i + 5); }); await act('bold'); await page.waitForSelector('#paper strong'); assert.equal(await page.innerText('#paper strong'), '3.2 米'); assert.ok(await page.locator('#habits p').count()); await shot('04-公众号'); await act('bold'); assert.equal(await page.locator('#paper strong').count(), 0); await act('relink', 'body'); await act('tab', 'source');
    });
    await step('Instagram 取景与小红书互不影响，拖动和撤销有效', async () => {
      await act('platform', 'xhs'); await page.waitForSelector('#holder canvas'); await page.waitForTimeout(200); const xhs = await pixels();
      await act('platform', 'ig'); await page.waitForSelector('#holder canvas'); await page.locator('#zoom').fill('1.8'); await page.waitForTimeout(150); const before = await pixels();
      const box = await page.locator('#holder canvas').boundingBox(); await page.mouse.move(box.x + 150, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 60, box.y + 120, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(200);
      assert.notEqual(await pixels(), before); await act('platform', 'xhs'); await page.waitForSelector('#holder canvas'); await page.waitForTimeout(250); assert.equal(await pixels(), xhs);
      await saved(); assert.equal(projects()[0].variants.ig.pagesFrom, 'xhs');
      await act('platform', 'dy'); await page.locator('.thumb').nth(1).click(); await act('cover'); await saved(); let p = projects()[0]; assert.equal(p.variants.dy.pagesFrom, null); const firstBase = p.variants.xhs.pages[0].id; assert.notEqual(p.variants.dy.pages[0].id, firstBase);
      await act('undo'); await saved(); assert.equal(projects()[0].variants.dy.pagesFrom, 'xhs'); await act('redo'); await saved(); assert.equal(projects()[0].variants.dy.pagesFrom, null);
    });
    await step('核对：逐项确认，不可公开会拦住导出', async () => {
      await act('go', 'publish'); await page.waitForSelector('.claim'); await shot('05-待核对');
      const claims = await page.locator('.claim').count(); assert.ok(claims >= 2);
      await page.locator('.claim summary').first().click(); await page.locator('.claim input').first().fill('现场量尺'); await act('claim'); assert.equal(await page.locator('.claim.todo').count(), claims - 1);
      await page.locator('[data-act="publicOk"][data-v="0"]').first().click(); assert.ok(await page.locator('#export').isDisabled()); await page.locator('.images figure.no [data-act="publicOk"]').click();
      while (await page.locator('.claim.todo').count()) await act('claim');
      while (await page.locator('.images figure.todo').count()) await page.locator('.images figure.todo [data-v="1"]').first().click();
      assert.ok(await page.getByText('核对完成').count()); await shot('06-核对完成');
    });
    await step('改动数字后只有那一处需要重新确认', async () => {
      await act('go', 'edit'); await act('platform', 'xhs'); await act('tab', 'source'); await page.locator('[data-change="sourceLang"]').selectOption('zh');
      const old = await page.inputValue('#f-body'); await page.fill('#f-body', old.replace('3.2', '3.3')); await act('go', 'publish'); assert.equal(await page.locator('.claim.todo').count(), 1);
      await act('claim');
    });
    let dir;
    await step('导出六个平台，尺寸、文件名和文案正确', async () => {
      await act('export'); await page.waitForFunction(() => document.getElementById('modal').innerText.includes('已导出'), null, { timeout: 40000 }); await shot('07-已导出');
      await page.locator('#modal .btn').first().click(); const root = path.join(home, 'exports'); assert.equal(fs.readdirSync(root).length, 1); dir = path.join(root, fs.readdirSync(root)[0]);
      assert.deepEqual(fs.readdirSync(dir).sort(), ['Instagram', 'TikTok', 'X', '公众号', '小红书', '抖音'].sort());
      assert.deepEqual(fs.readdirSync(path.join(dir, '小红书')).sort(), ['01_封面.jpg', '02_内页.jpg', '03_内页.jpg', '04_内页.jpg', '发布文案.txt']);
      for (const [k, size] of [['小红书', [1080, 1440]], ['抖音', [1080, 1440]], ['TikTok', [1080, 1440]], ['Instagram', [1080, 1350]]]) for (const f of fs.readdirSync(path.join(dir, k)).filter(f => f.endsWith('.jpg'))) assert.deepEqual(jpegSize(path.join(dir, k, f)), size, k + f);
      assert.deepEqual(jpegSize(path.join(dir, 'X/01.jpg')), jpegSize(demo('cover'))); assert.deepEqual(fs.readdirSync(path.join(dir, '公众号/配图')).length, 4);
      const text = k => fs.readFileSync(path.join(dir, k, '发布文案.txt'), 'utf8').replace(/^\uFEFF/, '');
      assert.equal(text('小红书'), '先想一遍再问\n\n稿纸长 3.3 米，全天都能用。\n\n#AI工具 #工作方法'); assert.equal(text('X'), 'A quiet tool. Screen 10.5 ft.\n\n#home'); assert.ok(!/From the Notebook/.test(text('Instagram')));
      assert.match(fs.readFileSync(path.join(dir, '公众号/图文排版.html'), 'utf8'), /data:image\/jpeg/);
    });
    await step('导出不算已发布，登记后单独标明', async () => {
      assert.equal(await page.getByText('已导出，待手动发布').count(), 6); await act('register', 'xhs'); await page.fill('#modal [name=url]', 'xhs.com/1'); await page.locator('#modal .btn.primary').click(); assert.ok(await page.locator('#modal[open]').count());
      await page.fill('#modal [name=url]', 'https://www.xiaohongshu.com/explore/demo'); await page.locator('#modal .btn.primary').click(); await page.waitForSelector('text=已手动发布'); await shot('08-登记'); await saved(); assert.equal(projects()[0].records.xhs[0].status, 'manual');
    });
    await step('导出后继续改，从历史版本另存能恢复原样', async () => {
      await act('go', 'edit'); await page.fill('#f-body', '全部重写'); await page.locator('input.house').fill('AI 行业评论'); await saved(); const first = projects()[0];
      await act('go', 'library'); await page.waitForSelector('.work'); await act('history', first.id); await page.locator('#modal [value^="copy:"]').click(); await page.waitForSelector('.edit'); await saved();
      assert.equal(projects().length, 2); const copy = projects().find(p => p.id !== first.id); assert.match(copy.sources.zh.body, /3\.3 米/); assert.deepEqual(copy.records, {}); await page.waitForSelector('#holder canvas, #paper img');
      assert.equal(projects().find(p => p.id === first.id).sources.zh.body, '全部重写');
    });
    await step('按专题筛选，未归类也能找到', async () => {
      await act('go', 'library'); await page.waitForSelector('.work'); assert.equal(await page.locator('.work').count(), 2); await page.waitForFunction(() => [...document.querySelectorAll('[data-cover]')].every(i => i.src)); await shot('09-作品库');
      await page.locator('[data-change="libHouse"]').selectOption('-'); const loose = await page.locator('.work').count(); await page.locator('[data-change="libHouse"]').selectOption(''); assert.ok(loose >= 1);
    });
    await step('导入旧草稿：文字、裁切、图注原样，改原稿不覆盖', async () => {
      const src = 'data:image/jpeg;base64,' + fs.readFileSync(demo('2')).toString('base64');
      const old = { version: 1, source: '旧原文', kicker: '旧栏目', demo: false, xhs: { title: '手改标题', body: '手改正文', tags: '#旧' }, wechat: { title: '长文标题', body: '长文正文' }, photos: [{ src, name: 'a.jpg', zoom: 1.6, x: .1, y: .8, style: 'paper', title: '旧封面', caption: '旧配文', note: '旧图注' }] };
      const file = path.join(home, '旧稿.zj.json'); fs.writeFileSync(file, JSON.stringify(old)); const bytes = fs.readFileSync(file);
      await page.setInputFiles('#legacy', file); await page.locator('#modal .btn.primary').click(); await page.waitForSelector('#holder canvas'); await saved();
      const get = () => projects().find(p => p.name === '手改标题'); let p = get(); assert.deepEqual(p.variants.xhs.pages[0].crop, { x: .1, y: .8, zoom: 1.6 }); assert.equal(p.variants.wx.pages[0].note, '旧图注'); assert.equal(Object.values(p.assets)[0].legacy, true); assert.deepEqual(fs.readFileSync(file), bytes);
      await act('tab', 'source'); await page.fill('#f-body', '新的原文'); await saved(); p = get(); assert.equal(p.variants.xhs.text.body.value, '手改正文'); assert.equal(p.variants.wx.text.body.value, '长文正文'); await act('tab', 'variant'); assert.equal(await page.inputValue('#f-body'), '手改正文'); await shot('10-旧草稿');
    });
    await step('导入成品：顺序和图片原样，不配字', async () => {
      await act('importMenu'); await act('closeThen', 'pickFinished'); await page.locator('#modal [name=platform]').selectOption('dy'); await page.setInputFiles('#modal [name=images]', [demo('4'), demo('3')]); await page.fill('#modal [name=body]', '成品正文'); await page.locator('#modal .btn.primary').click();
      await page.waitForSelector('#holder img'); await saved(); const v = projects().find(p => p.name === '手改标题').variants.dy; assert.equal(v.passthrough, true); assert.equal(v.pages.length, 2); await page.waitForSelector('#busy', { state: 'hidden' });
    });
    await step('示例作品、删除和恢复', async () => {
      await act('go', 'library'); await act('new'); await act('demo'); await page.waitForSelector('#holder canvas'); await act('platform', 'ig'); await page.waitForTimeout(300); await shot('11-示例Instagram'); await saved(); const demoId = projects().find(p => p.demo).id;
      await act('go', 'library'); await act('trash', demoId); await page.locator('#modal .btn.primary').click(); await page.waitForFunction(id => !document.querySelector(`[data-arg="${id}"]`), demoId); await act('settings'); await shot('12-设置'); await act('restore', demoId); await page.waitForSelector(`[data-arg="${demoId}"]`);
    });
    await step('关窗前最后的修改也会保存，重开能接着编辑', async () => {
      const id = projects().find(p => p.name === '手改标题').id; await act('open', id); await act('tab', 'source'); await page.fill('#f-title', '关窗前的标题'); await app.close();
      assert.equal(projects().find(p => p.id === id).sources.zh.title, '关窗前的标题'); await start(); assert.equal(await page.inputValue('#f-body'), ''); await act('open', id); await page.waitForSelector('.edit'); assert.equal(await page.inputValue('input.name'), '手改标题');
    });
    await step('全程没有联网请求和界面报错', async () => { assert.equal(await page.evaluate(() => fetch('https://example.com').then(() => 'ok', () => 'blocked')), 'blocked'); assert.deepEqual(errors.filter(e => !/example\.com|Content Security|violates|Failed to load resource/.test(e)), []); });
    console.log('\n端到端全部通过');
  } catch (error) { console.error('✖', error.stack.slice(0, 1500), '\n界面报错', errors); await shot('失败').catch(() => {}); process.exitCode = 1; }
  finally { await app?.close().catch(() => {}); await new Promise(r => setTimeout(r, 1000)); await fs.promises.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
})();

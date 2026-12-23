'use strict';
// 真实窗口：防丢稿、防串稿、防误导出。用独立目录启动，不碰用户作品。
const { _electron } = require('playwright-core'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yingye-safe-')), dirs = path.join(home, 'data/projects');
const demo = n => path.join(__dirname, '../renderer/demo', n + '.jpg'), read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log('✔', name, Date.now() - t + 'ms'); };
(async () => {
  let app, page;
  try {
    app = await _electron.launch({ executablePath: process.env.YINGYE_EXE || require('electron'), args: process.env.YINGYE_EXE ? [] : [path.join(__dirname, '..')], env: { ...process.env, YINGYE_HOME: home } });
    page = await app.firstWindow(); page.setDefaultTimeout(8000); await page.waitForSelector('body[data-ready]');
    const act = (name, arg) => page.locator(`[data-act="${name}"]${arg === undefined ? '' : `[data-arg="${arg}"]`}`).first().click();
    const saved = () => page.waitForFunction(() => document.getElementById('saved')?.textContent === '已保存到本机'), idle = () => page.waitForSelector('#busy', { state: 'hidden' });
    const toast = text => page.waitForFunction(t => !document.getElementById('toast').hidden && document.getElementById('toast').textContent.includes(t), text);
    const primary = () => page.locator('#modal .btn.primary').click();
    await step('新作品先贴文案；首次输入就能撤销，且只撤销最后改的那处', async () => {
      assert.equal(await page.locator('.choice:disabled').count(), 2);
      await page.fill('#f-title', '标题甲'); assert.equal(await page.locator('[data-act="undo"]').isDisabled(), false); await page.fill('#f-body', '客厅层高 3.2 米。露台 20 平米。'); await act('undo');
      assert.equal(await page.inputValue('#f-title'), '标题甲'); assert.equal(await page.inputValue('#f-body'), ''); await act('redo');
    });
    await step('导入期间锁住界面，完成后解锁', async () => {
      await page.evaluate(() => { window.seen = false; new MutationObserver(() => { if (document.getElementById('view').inert && !document.getElementById('busy').hidden) window.seen = true; }).observe(document.getElementById('busy'), { attributes: true, childList: true, subtree: true }); });
      await page.setInputFiles('#files', ['cover', '2'].map(demo)); await page.waitForFunction(() => document.querySelectorAll('.thumb').length === 2); await idle();
      assert.equal(await page.evaluate(() => window.seen && !document.getElementById('view').inert), true); await saved();
    });
    const id = fs.readdirSync(dirs)[0], file = path.join(dirs, id, 'project.json');
    await step('成品导入校验没过再取消，作品不变', async () => {
      await act('makePost'); await act('importMenu'); await act('closeThen', 'pickFinished'); await page.locator('#modal [name=platform]').selectOption('xhs'); await primary(); await toast('请选择图片或填写正文'); await page.keyboard.press('Escape');
      await page.waitForSelector('#modal', { state: 'hidden' }); await page.waitForTimeout(700); assert.equal(read(file).variants.xhs.passthrough, false); assert.equal(read(file).variants.xhs.pages.length, 2);
    });
    await step('未确认时写的出处备注，重绘后还在', async () => {
      await act('go', 'publish'); assert.equal(await page.locator('.claim').count(), 2); await page.locator('.claim summary').nth(0).click(); await page.locator('.claim input').nth(0).fill('物业图纸'); await page.locator('.claim').nth(1).locator('[data-act="claim"]').click(); assert.equal(await page.locator('.claim input').nth(0).inputValue(), '物业图纸');
      await act('claim'); await saved(); assert.ok(Object.values(read(file).reviews.claims).some(c => c.note === '物业图纸'));
    });
    await step('不可公开的图片不能通过「复制图文」带出', async () => {
      await page.locator('[data-act="publicOk"][data-v="0"]').first().click(); await act('go', 'edit'); await act('platform', 'wx'); await act('copyRich'); await toast('不可公开'); await act('go', 'publish'); await page.locator('figure.no [data-act="publicOk"]').click();
    });
    await step('输入法组字时回车不提交弹窗；发布记录在用的历史版本不能删', async () => {
      await act('export'); await primary(); await page.waitForFunction(() => document.getElementById('modal').innerText.includes('已导出')); await page.locator('#modal .btn').first().click();
      await act('register'); await page.locator('#modal [name=remark]').evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))); assert.ok(await page.locator('#modal[open]').count()); await page.keyboard.press('Escape');
      await act('history'); await page.waitForSelector('text=发布记录在用'); assert.equal(await page.locator('#modal [value^="del:"]').count(), 0); await page.keyboard.press('Escape');
    });
    await step('历史版本指向陌生的网络位置时不去读', async () => {
      const snaps = path.join(dirs, id, 'snapshots'), snap = path.join(snaps, fs.readdirSync(snaps)[0]), data = read(snap); fs.writeFileSync(snap, JSON.stringify({ ...data, dir: '\\\\stranger.invalid\\share' }));
      for (const f of ['readCover', 'playVideo']) assert.match((await page.evaluate(([f, a, b]) => window.studio[f](a, b), [f, id, data.snapshotId])).error.message, /位置不可用/); fs.writeFileSync(snap, JSON.stringify(data));
    });
    await step('首页直接导入成品，点核对能直接到导出', async () => {
      await act('go', 'library'); await act('new'); await act('pickFinished'); await page.locator('#modal [name=platform]').selectOption('xhs'); await page.setInputFiles('#modal [name=images]', [demo('4')]); await page.fill('#modal [name=body]', '成品正文'); await primary(); await page.waitForSelector('#holder img'); await idle(); await act('go', 'publish'); await page.waitForSelector('#export'); await saved(); await act('go', 'library'); await act('open', id);
    });
    await step('版本不一致拒绝导出；快照里的目录换成程序也不会被打开', async () => {
      const bad = await page.evaluate(id => window.studio.exportOutputs(id, [{ platform: 'xhs', files: [{ path: 'a.txt', bytes: 'x' }] }], '1999'), id); assert.match(bad.error.message, /有改动/);
      const snaps = path.join(dirs, id, 'snapshots'), snap = path.join(snaps, fs.readdirSync(snaps)[0]), data = read(snap); fs.writeFileSync(snap, JSON.stringify({ ...data, dir: process.execPath }));
      const opened = await page.evaluate(([a, b]) => window.studio.openFolder('snapshot', a, b), [id, data.snapshotId]); assert.match(opened.error.message, /已被移动或删除/); fs.writeFileSync(snap, JSON.stringify(data));
    });
    await step('保存失败时留在当前作品，不能新建或切走', async () => {
      await act('go', 'edit'); await saved(); fs.writeFileSync(file, JSON.stringify({ ...read(file), updatedAt: '2001-01-01T00:00:00.000Z' }));
      await page.locator('input.name').fill('没存上的名字'); await page.waitForFunction(() => document.getElementById('saved').textContent.includes('保存失败')); await act('go', 'library'); await act('new'); await toast('没有保存成功');
      await act('go', 'edit'); assert.equal(await page.inputValue('input.name'), '没存上的名字');
    });
    console.log('\n安全场景全部通过');
  } catch (error) { console.error('✖', error.stack.slice(0, 1500)); process.exitCode = 1; }
  finally { // 作品停在保存失败，正常关窗会弹确认框，直接退出。
    await app?.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app?.close().catch(() => {});
    await new Promise(r => setTimeout(r, 1000)); await fs.promises.rm(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); }
})();

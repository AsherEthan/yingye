'use strict';
// MiniMax 配音端到端：连本机的假服务，不联网、不花钱。node tests/e2e-minimax.cjs [截图目录]
const { _electron } = require('playwright-core'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), fake = require('./fake-minimax.cjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yingye-mm-')), shots = process.argv[2] && path.resolve(process.argv[2]), errors = [];
let app, page, server;
async function start() {
  app = await _electron.launch({ executablePath: process.env.YINGYE_EXE || require('electron'), args: process.env.YINGYE_EXE ? [] : [path.join(__dirname, '..')], env: { ...process.env, YINGYE_HOME: home, YINGYE_MINIMAX: server.host } });
  page = await app.firstWindow(); page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text())); await page.waitForSelector('body[data-ready]');
}
const act = (name, arg) => page.locator(`[data-act="${name}"]${arg === undefined ? '' : `[data-arg="${arg}"]`}`).first().click(), ok = () => page.locator('#modal .btn.primary').click();
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log('✔', name, Date.now() - t + 'ms'); }, shot = async name => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png') }); } };
const badge = (name, text) => page.locator('.job', { hasText: name }).locator('.badge', { hasText: text }).waitFor({ timeout: 40000 }), closed = () => page.waitForFunction(() => !document.getElementById('modal').open);
const all = d => fs.readdirSync(d, { recursive: true }).map(f => path.join(d, f)).filter(f => fs.lstatSync(f).isFile());
(async () => {
  try {
    server = await fake.start(); await start();
    await step('没填密钥时用本机声音；填错会说明', async () => {
      await page.fill('#f-title', '早晨的院子'); await page.fill('#f-body', '推开门，先看到的是院子。'); await act('makeVideo'); await page.waitForSelector('#film'); assert.equal(await page.inputValue('#vv'), 'm1');
      await act('settings'); await page.locator('[data-page=ai]').click(); await shot('1-设置'); await page.fill('#mm-key', 'bad-key'); await act('minimaxSave'); await page.waitForSelector('#toast >> text=密钥无效'); await shot('2-填错'); assert.equal(await page.locator('#modal[open]').count(), 1);
    });
    await step('填对后连接，自己的声音排在前面；密钥不留明文、界面也拿不到', async () => {
      await page.fill('#mm-key', 'good-key'); await act('minimaxSave'); await closed(); assert.equal(await page.evaluate(() => document.getElementById('mm-key')?.value || ''), ''); const names = await page.locator('#vv option').allInnerTexts(); assert.match(names[0], /我的复刻/); assert.ok(names.some(n => /沉稳高管/.test(n))); assert.equal(await page.inputValue('#vv'), 'm1');
      for (const f of all(home)) if (fs.statSync(f).size < 5e6) { let raw = Buffer.alloc(0); try { raw = fs.readFileSync(f); } catch {} assert.ok(!raw.includes('good-key'), '密钥明文出现在 ' + f); } assert.ok(!JSON.stringify(await page.evaluate(() => window.studio.info())).includes('good-key'));
    });
    await step('换成 MiniMax 声音并导出，能播，同步按逐词时间', async () => {
      await page.selectOption('#vv', 'mm:Chinese (Mandarin)_Reliable_Executive'); await page.waitForSelector('text=配音用 MiniMax'); await shot('3-视频'); await act('go', 'publish'); await act('exportVideo'); await page.waitForFunction(() => document.getElementById('modal').innerText.includes('视频已导出'), null, { timeout: 40000 }); await page.locator('#modal .df .btn').first().click(); await closed();
      assert.equal(server.state.asked.length, 1); const dir = path.join(home, 'exports', fs.readdirSync(path.join(home, 'exports'))[0]); assert.ok(fs.statSync(path.join(dir, '早晨的院子.mp4')).size > 1e5);
      // 假服务里「先」在 1.0 秒开口（0.1 + 三个字 0.6 + 逗号 0.3），片头另有 0.25 秒，录音开头 0.1 秒会对齐掉。
      const at = /--> .*\n推开门[\s\S]*?(\d\d),(\d{3}) -->[^\n]*\n先看到/.exec(fs.readFileSync(path.join(dir, '早晨的院子_字幕.srt'), 'utf8').replace(/\r/g, '')); assert.ok(at, '字幕分段不对'); assert.ok(Math.abs(+at[1] + at[2] / 1000 - 1.15) < .06, '「先」对到了 ' + at[1] + '.' + at[2]);
    });
    await step('试听别的声音、换一版、改读音；写错读法会说明', async () => {
      await act('go', 'edit'); await page.waitForSelector('#film'); let n = server.state.asked.length; const busy = () => page.waitForSelector('#busy', { state: 'hidden' }), until = k => assert.doesNotReject(async () => { for (let i = 0; i < 60 && server.state.asked.length < k; i++) await page.waitForTimeout(100); assert.equal(server.state.asked.length, k); });
      await act('audition'); await page.waitForSelector('.voices'); await shot('3-试听'); await page.locator('[data-try="mm:Chinese (Mandarin)_Gentleman"]').click(); await until(n + 1); await page.keyboard.press('Escape'); await closed();
      await act('hear'); await busy(); assert.equal(server.state.asked.length, n + 1); await page.locator('#shotmore summary').click(); await act('retake'); await until(n + 2); await busy(); 
      const open = () => act('settings', 'voice'), done = async () => { await ok(); await closed(); await page.waitForTimeout(300); };
      await open(); await page.locator('summary:has-text("念错的词")').click(); await page.fill('#td', '院子'); await page.waitForSelector('#tdbad:has-text("原词=读法")'); await page.fill('#td', '院子=yuan4 zi5'); assert.equal(await page.locator('#tdbad').isVisible(), false);
      assert.match(await page.innerText('#tcost'), /约 0\.\d\d 元/); await page.evaluate(() => { const el = document.querySelector('[data-tune=pitch]'); el.value = -2; el.dispatchEvent(new Event('input', { bubbles: true })); }); await shot('3-调参数'); await done();
      await act('hear'); await until(n + 3); await busy(); const q = server.state.asked.at(-1); assert.deepEqual(q.pronunciation_dict.tone, ['院子/(yuan4)(zi5)']); assert.equal(q.voice_setting.pitch, -2);
      await open(); await page.locator('summary:has-text("念错的词")').click(); await page.fill('#td', ''); await page.locator('[data-reset]').click(); await done();
    });
    await step('新加入的批量片子默认用 MiniMax；欠费时后面几支一起停下，充值后能接着做', async () => {
      await act('go', 'edit'); await act('go', 'queue'); await act('queueAdd'); await page.fill('#modal [name=text]', '第一支\n客厅朝南。\n---\n第二支\n书房朝北。\n---\n第三支\n厨房很大。'); assert.equal(await page.inputValue('#modal [name=voice]'), 'mm:Chinese (Mandarin)_Reliable_Executive'); await page.selectOption('#modal [name=voice]', 'mm:Chinese (Mandarin)_Gentleman'); await ok(); await page.waitForFunction(() => document.querySelectorAll('.job').length === 3);
      const n = server.state.asked.length; server.state.fail = b => /书房/.test(b.text) ? 1008 : 0; await act('queueCheck'); await page.waitForSelector('.check-job'); assert.match(await page.innerText('#modal'), /约 0\.0\d 元/); for (const c of await page.locator('.check-job input').all()) await c.check(); await shot('4-核对'); await ok();
      await badge('第一支', '已完成'); await badge('第二支', '没做成'); await badge('第三支', '待核对'); assert.match(await page.locator('.job', { hasText: '第二支' }).innerText(), /余额不足/); assert.equal(server.state.asked.length, n + 2); await shot('5-欠费');
      server.state.fail = null; await page.locator('.job', { hasText: '第二支' }).locator('[data-act=queueRetry]').click(); await badge('第二支', '已完成'); await act('queueCheck'); await page.waitForSelector('.check-job'); for (const c of await page.locator('.check-job input').all()) await c.check(); await ok(); await badge('第三支', '已完成');
    });
    await step('重开软件还连着，配过的不再请求；移除密钥后照实提示', async () => {
      await app.close(); await start(); const n = server.state.asked.length; await act('go', 'queue'); await page.locator('.job', { hasText: '第一支' }).locator('[data-act=queueRetry]').click(); await act('queueCheck'); await page.waitForSelector('.check-job'); for (const c of await page.locator('.check-job input').all()) await c.check(); await ok(); await badge('第一支', '已完成'); assert.equal(server.state.asked.length, n);
      await act('settings'); await page.locator('[data-page=ai]').click(); await act('minimaxRemove'); await ok(); await page.waitForSelector('#toast >> text=密钥已移除'); await page.locator('.job', { hasText: '第一支' }).locator('[data-act=queueOpen]').click(); await page.waitForSelector('#film'); assert.match(await page.locator('#vv option:checked').innerText(), /现在不能用/);
    });
    await step('界面自己仍不能联网，没有意外报错', async () => { assert.equal(await page.evaluate(() => fetch('https://example.com').then(() => 'ok', () => 'blocked')), 'blocked'); assert.deepEqual(errors.filter(e => !/example\.com|Content Security|violates|Failed to load|密钥无效|余额不足/.test(e)), []); });
    console.log('\nMiniMax 配音全部通过');
  } catch (error) { console.error('✖', error.stack.slice(0, 1500), '\n界面报错', errors); await shot('失败').catch(() => {}); process.exitCode = 1; }
  finally { await app?.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app?.close().catch(() => {}); server?.close(); await new Promise(r => setTimeout(r, 1000)); await fs.promises.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); }
})();

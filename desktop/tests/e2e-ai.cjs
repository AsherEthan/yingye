'use strict';
// 模拟别人的电脑：没有 Claude Code、没有显卡加速、作品设置是从别处拷来的。AI 连本机假服务，不联网、不花钱。node tests/e2e-ai.cjs [截图目录]
const { _electron } = require('playwright-core'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), fake = require('./fake-ai.cjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yingye-ai-')), shots = process.argv[2] && path.resolve(process.argv[2]), errors = [];
let app, page, server;
async function start() {
  const flags = ['--disable-gpu', '--disable-accelerated-video-encode', '--disable-accelerated-video-decode'];
  app = await _electron.launch({ executablePath: process.env.YINGYE_EXE || require('electron'), args: process.env.YINGYE_EXE ? flags : [...flags, path.join(__dirname, '..')], env: { ...Object.fromEntries(['SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOME', 'TMPDIR', 'USER'].filter(k => process.env[k]).map(k => [k, process.env[k]])), PATH: process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32') : '/usr/bin:/bin', YINGYE_HOME: home, YINGYE_AI: server.host } });
  page = await app.firstWindow(); page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text())); await page.waitForSelector('body[data-ready]');
}
const act = (name, arg) => page.locator(`[data-act="${name}"]${arg === undefined ? '' : `[data-arg="${arg}"]`}`).first().click(), ok = () => page.locator('#modal .btn.primary').click(), closed = () => page.waitForFunction(() => !document.getElementById('modal').open);
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log('✔', name, Date.now() - t + 'ms'); }, shot = async name => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png') }); } };
const toast = text => page.waitForSelector(`#toast >> text=${text}`), link = name => page.locator(`[data-ai=${name}]`).click();
(async () => {
  try {
    server = await fake.start(); fs.mkdirSync(path.join(home, 'data'), { recursive: true }); fs.writeFileSync(path.join(home, 'data', 'settings.json'), JSON.stringify({ exportRoot: 'Q:\\别人的盘\\导出成品' })); await start();
    await step('旧电脑的导出位置不存在时，自动改用本机的，并说明', async () => { await toast('原来的导出位置'); assert.equal(await page.evaluate(async () => (await window.studio.info()).value.settings.exportRoot), path.join(home, 'exports')); });
    if (process.platform === 'darwin') await step('Mac 有菜单，复制粘贴快捷键能用', async () => { assert.deepEqual(await app.evaluate(({ Menu }) => ['copy', 'paste', 'quit'].filter(r => !Menu.getApplicationMenu().items.some(m => m.submenu.items.some(i => i.role === r)))), []); });
    await step('字体用软件自带的，不靠系统', async () => { assert.deepEqual(await page.evaluate(async () => (await document.fonts.load('900 80px "Noto Sans SC"', '字')).map(f => f.status)), ['loaded']); });
    await step('没连过时点「AI 写稿」直接到设置；填错会说明', async () => {
      await page.fill('#f-title', '早起'); await page.fill('#f-body', '早起半小时，先做最难的事。'); await act('makePost'); await act('ai'); await page.waitForSelector('#set-ai:visible'); await shot('1-还没连接');
      await page.selectOption('#ai-use', 'custom'); await page.waitForSelector('#ai-base'); await shot('2-其他接口'); await page.fill('#ai-base', 'http://example.com/v1'); await link('connect'); await toast('https://');
      await page.selectOption('#ai-use', 'deepseek'); await page.fill('#ai-key', 'bad-key'); await link('connect'); await toast('密钥无效');
    });
    await step('连上后选模型、试一下、写固定要求；界面拿不到密钥', async () => {
      await page.fill('#ai-key', 'good-key'); await link('connect'); await page.waitForSelector('#ai-model'); assert.equal(await page.inputValue('#ai-key'), ''); assert.deepEqual(await page.locator('#ai-model option').allInnerTexts(), ['deepseek-flash', 'deepseek-v4-pro', '手动填写…']);
      await page.selectOption('#ai-model', 'deepseek-v4-pro'); await page.waitForSelector('#ai-write p:has-text("deepseek-v4-pro")'); await link('test'); await toast('能用'); assert.equal(server.state.asked.at(-1).body.model, 'deepseek-v4-pro');
      await page.locator('#ai-more summary').click(); await page.fill('#ai-note', '语气平实'); await page.locator('#ai-wait').focus(); await shot('3-已连接'); await page.selectOption('#ai-wait', '60'); await ok(); await closed(); assert.ok(!JSON.stringify(await page.evaluate(() => window.studio.info())).includes('good-key'));
    });
    await step('写稿前说明发给谁，采纳后进稿件；断网时稿件不变', async () => {
      await act('ai'); await page.waitForSelector('#modal >> text=发送给 DeepSeek'); await shot('4-写稿'); await ok(); await page.waitForSelector('#modal >> text=选择要采纳的候选稿'); assert.match(server.state.asked.at(-1).body.messages[1].content, /语气平实/); await page.locator('#modal [name=use]').first().check(); await ok(); await closed();
      server.state.fail = { status: 402, body: { error: { message: 'x' } } }; await act('ai'); await ok(); await toast('余额不足'); await page.keyboard.press('Escape'); await closed(); server.state.fail = null;
    });
    await step('重开还连着', async () => { await app.close(); await start(); const { ai } = await page.evaluate(async () => (await window.studio.info()).value); assert.equal(ai.model, 'deepseek-v4-pro'); assert.equal(ai.wait, 60); assert.equal(ai.instruction, '语气平实'); });
    await step('没有显卡加速也能配音、导出视频', async () => {
      await page.fill('#f-title', '早起'); await page.fill('#f-body', '早起半小时。'); await act('makeVideo'); await page.waitForSelector('#film'); await act('go', 'publish'); for (const name of ['claimAll', 'claim']) { const b = page.locator(`[data-act=${name}]`); if (await b.count()) await b.first().click(); }
      await act('exportVideo'); await page.waitForFunction(() => document.getElementById('modal').innerText.includes('视频已导出'), null, { timeout: 90000 }); const out = path.join(home, 'exports'), dir = path.join(out, fs.readdirSync(out)[0]); assert.ok(fs.statSync(path.join(dir, '早起.mp4')).size > 5e4);
    });
    await step('没有意外报错', async () => { assert.deepEqual(errors.filter(e => !/密钥无效|余额不足|https:/.test(e)), []); });
    console.log('\nAI 服务与换电脑全部通过');
  } catch (error) { console.error('✖', error.stack.slice(0, 1500), '\n界面报错', errors); await shot('失败').catch(() => {}); process.exitCode = 1; }
  finally { await app?.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app?.close().catch(() => {}); server?.close(); await new Promise(r => setTimeout(r, 1000)); await fs.promises.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); }
})();

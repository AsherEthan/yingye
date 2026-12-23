'use strict';
// 批量出片端到端：真配音、真合成，用临时目录。node tests/e2e-queue.cjs [截图目录]
const { _electron } = require('playwright-core'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yingye-queue-')), shots = process.argv[2] && path.resolve(process.argv[2]), errors = [];
const demo = n => path.join(__dirname, '../renderer/demo', n + '.jpg'), root = path.join(home, 'data/projects'), out = path.join(home, 'exports');
let app, page;
async function start() {
  app = await _electron.launch({ executablePath: process.env.YINGYE_EXE || require('electron'), args: process.env.YINGYE_EXE ? [] : [path.join(__dirname, '..')], env: { ...process.env, YINGYE_HOME: home } });
  page = await app.firstWindow(); page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text())); await page.waitForSelector('body[data-ready]');
}
const act = (name, arg) => page.locator(`[data-act="${name}"]${arg === undefined ? '' : `[data-arg="${arg}"]`}`).first().click();
const ok = () => page.locator('#modal .btn.primary').click(), step = async (name, fn) => { const t = Date.now(); await fn(); console.log('✔', name, Date.now() - t + 'ms'); };
const saved = () => page.waitForFunction(() => document.getElementById('saved')?.textContent === '已保存到本机');
const projects = () => fs.readdirSync(root).map(id => JSON.parse(fs.readFileSync(path.join(root, id, 'project.json'), 'utf8'))), named = n => projects().find(p => p.name === n);
const job = name => page.locator('.job', { hasText: name }), badge = (name, text, timeout = 60000) => job(name).locator('.badge', { hasText: text }).waitFor({ timeout });
const folders = () => fs.existsSync(out) ? fs.readdirSync(out).filter(d => !d.startsWith('.')) : [], queue = () => JSON.parse(fs.readFileSync(path.join(home, 'data/queue.json'), 'utf8'));
const shot = async name => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png') }); } };
const tick = async names => { for (const n of names) await page.locator('.check-job', { hasText: n }).locator('input').check(); };
(async () => {
  try {
    await start();
    await step('一次粘贴四篇，各成一个作品', async () => {
      await act('go', 'queue'); await shot('1-空'); await act('queueAdd');
      await page.fill('#modal [name=text]', '院子的早晨\n推开门，先看到的是院子。\n---\n三百万的教训\n总价 1,200,000 元，当时没有谈。\n---\n安静的书房\n书房朝北，光线一整天都很匀。\n---\n会失败的一篇\n这一篇的照片会丢。');
      assert.match(await page.innerText('#queuecount'), /4 支/); await shot('2-加入'); await ok(); await page.waitForFunction(() => document.querySelectorAll('.job').length === 4);
      assert.equal(projects().length, 4); assert.equal(named('院子的早晨').video.title, '院子的早晨'); assert.equal(named('院子的早晨').sources.zh.body, '推开门，先看到的是院子。'); await shot('3-清单');
    });
    await step('没有中文的文案说明原因，不留空作品', async () => {
      await act('queueAdd'); await page.fill('#modal [name=text]', 'Quiet House\nA quiet house by the lake.'); await ok(); await page.waitForSelector('#modal[open] >> text=只有中文配音'); await ok(); await page.waitForFunction(() => /by the lake/.test(document.querySelector('#modal [name=text]')?.value)); await page.keyboard.press('Escape'); assert.equal(projects().length, 4);
    });
    await step('核对：有数字的默认不勾，不可公开的不能选', async () => {
      const p = named('会失败的一篇'); await act('queueOpen', (queue().find(x => x.projectId === p.id)).id); await page.waitForSelector('#film'); await act('go', 'edit'); await page.setInputFiles('#files', [demo('2')]); await page.waitForSelector('.thumb'); await page.waitForSelector('#busy', { state: 'hidden' });
      await act('makeVideo'); await page.locator('.shot').first().click(); await page.selectOption('#sc', 'photo'); await saved(); const file = path.join(root, p.id, 'project.json');
      await act('go', 'queue'); const now = JSON.parse(fs.readFileSync(file, 'utf8')), asset = Object.values(now.assets)[0]; assert.equal(now.video.shots[0].scene, 'photo');
      asset.publicOk = false; fs.writeFileSync(file, JSON.stringify(now)); await act('queueCheck'); await page.waitForSelector('.check-job'); assert.equal(await page.locator('.check-job', { hasText: '会失败的一篇' }).locator('input').isDisabled(), true);
      const claim = page.locator('.check-job', { hasText: '三百万的教训' }); assert.equal(await claim.locator('input').isChecked(), false); assert.match(await claim.innerText(), /1,200,000/); assert.equal(await page.locator('.check-job', { hasText: '院子的早晨' }).locator('input').isChecked(), true); await shot('4-核对');
      await page.keyboard.press('Escape'); delete asset.publicOk; fs.writeFileSync(file, JSON.stringify(now));
      // 核对通过之后照片文件才丢失，出片时应当报错而不是悄悄换成大字。
      const lost = fs.readdirSync(path.join(root, p.id), { recursive: true }).map(f => path.join(root, p.id, f)).filter(f => f.includes(asset.hash)); assert.ok(lost.length); for (const f of lost) if (fs.statSync(f).isFile()) fs.writeFileSync(f, 'broken');
    });
    await step('后台一支支做；期间改稿、换作品都不影响', async () => {
      await act('queueCheck'); await tick(['三百万的教训', '会失败的一篇']); await ok(); await badge('院子的早晨', '制作中'); assert.equal(await page.locator('.job .badge', { hasText: '制作中' }).count(), 1); await shot('5-制作中');
      const id = queue().find(x => x.name === '三百万的教训').id; await act('queueOpen', id); await page.waitForSelector('#film'); await page.locator('.shot').first().click(); await page.fill('#st', '排队之后改的内容。'); await saved(); assert.match(await page.innerText('#nav'), /剩 \d/);
      // 弹窗一直开着，直到后面的片子也开始做：进度更新不能把它们判成失败。
      await act('go', 'queue'); await act('queueAdd'); for (const t = Date.now(); Date.now() - t < 30000 && queue().filter(x => x.state === 'done').length < 2;) await page.waitForTimeout(200); await page.keyboard.press('Escape'); await badge('安静的书房', '已完成'); await badge('会失败的一篇', '没做成'); await badge('三百万的教训', '已完成'); await badge('院子的早晨', '已完成'); await shot('6-完成');
      assert.equal(folders().length, 3); const at = folders().find(d => d.includes('三百万的教训')); assert.match(fs.readFileSync(path.join(out, at, '三百万的教训_字幕.srt'), 'utf8'), /1,200,000/); assert.match(fs.readFileSync(path.join(out, at, '三百万的教训_发布文案.txt'), 'utf8'), /1,200,000/); assert.match(named('三百万的教训').video.shots[0].text, /排队之后改/);
      for (const d of folders()) assert.deepEqual(fs.readdirSync(path.join(out, d)).map(f => f.replace(/^[^_.]+/, '')).sort(), ['_发布文案.txt', '_字幕.srt', '_封面.jpg', '_封面3比4.jpg', '.mp4'].sort()); assert.equal(await page.locator('#jobs').count(), 0); assert.deepEqual((await page.locator('#nav [data-act=go]').allInnerTexts()).map(s => s.trim()), ['制作', '发布', '作品库']);
      // 没有打开过的作品和正开着的作品，成片都要记上；打了勾的说法算已确认。
      for (const n of ['安静的书房', '三百万的教训', '院子的早晨']) { const p = named(n); assert.equal(p.records.video?.length, 1, n + '没有记录'); assert.ok(fs.existsSync(path.join(root, p.id, 'snapshots', p.records.video[0].snapshotId + '.json'))); } assert.equal(named('三百万的教训').reviews.claims && Object.keys(named('三百万的教训').reviews.claims).length, 2); assert.match(named('三百万的教训').video.shots[0].text, /排队之后改/);
    });
    await step('失败后改过作品，重试前要重新核对；没改过可以直接重试', async () => {
      await job('会失败的一篇').locator('[data-act=queueRetry]').click(); await badge('会失败的一篇', '制作中', 1500).catch(() => {}); await badge('会失败的一篇', '没做成'); assert.match(await job('会失败的一篇').innerText(), /第 1 个镜头的照片读不出来/);
      await job('会失败的一篇').locator('[data-act=queueOpen]').click(); await page.waitForSelector('#film'); await page.waitForFunction(() => /照片读不出来/.test(document.getElementById('videonote').innerText)); await page.selectOption('#sc', 'statement'); await saved();
      await act('go', 'queue'); await job('会失败的一篇').locator('[data-act=queueRetry]').click(); await badge('会失败的一篇', '待核对'); await act('queueCheck'); await ok(); await badge('会失败的一篇', '已完成'); assert.equal(folders().length, 4);
      await fs.promises.rm(path.join(out, folders().find(d => d.includes('会失败的一篇'))), { recursive: true });
    });
    await step('连点两个作品的「打开」，不会互相冲掉', async () => {
      const [a, b] = ['院子的早晨', '安静的书房'].map(n => queue().find(x => x.name === n)); await page.evaluate(([a, b]) => { for (const id of [a, b]) document.querySelector(`[data-act=queueOpen][data-arg="${id}"]`).click(); }, [a.id, b.id]);
      await page.waitForSelector('#film'); await page.waitForSelector('#busy', { state: 'hidden' }); await page.fill('#vt', '改过的片名'); await saved(); assert.equal(projects().filter(p => p.video.title === '改过的片名').length, 1); await page.fill('#vt', '院子的早晨'); await saved(); await act('go', 'queue');
    });
    await step('做到一半停下，不留半支，可以再做', async () => {
      await job('院子的早晨').locator('[data-act=queueRetry]').click(); await badge('院子的早晨', '待核对'); await act('queueCheck'); await ok(); await badge('院子的早晨', '制作中'); await page.waitForTimeout(700); await act('queueStop'); await badge('院子的早晨', '待核对');
      await page.waitForTimeout(300); assert.equal(folders().length, 3); assert.equal(fs.readdirSync(out).filter(d => d.startsWith('.')).length, 0);
    });
    await step('同一支从清单移出，作品还在；关掉重开清单还在', async () => {
      await job('会失败的一篇').locator('[data-act=queueRemove]').click(); await page.waitForFunction(() => document.querySelectorAll('.job').length === 3); assert.ok(named('会失败的一篇'));
      await app.close(); await start(); await act('go', 'queue'); await page.waitForSelector('.job'); assert.equal(await page.locator('.job').count(), 3); await badge('院子的早晨', '待核对'); await badge('安静的书房', '已完成');
    });
    await step('从作品库加入；按文件加入', async () => {
      await act('queuePick'); await page.locator('#modal .pick', { hasText: '会失败的一篇' }).locator('input').check(); await ok(); await page.waitForFunction(() => document.querySelectorAll('.job').length === 4);
      const file = path.join(home, '窗边.txt'); fs.writeFileSync(file, '坐在窗边，能看到一棵老树。'); await page.setInputFiles('#files', [file]); await page.waitForSelector('#modal[open] >> text=加入 1 支视频'); await ok(); await page.waitForFunction(() => document.querySelectorAll('.job').length === 5); assert.equal(named('窗边').video.title, '窗边');
    });
    await step('在制作页一次贴几篇：提示批量，做完草稿收走；说是一篇就不拆', async () => {
      await act('go', 'library'); await act('new'); const n = projects().length, body = '晨光\n早上的光照进来。\n---\n暮色\n傍晚的风很轻。'; await page.fill('#f-body', body); assert.match(await page.innerText('#next'), /看到 2 篇文案/); await shot('7-贴多篇');
      await act('keepWhole'); assert.equal(await page.locator('.choice:not(:disabled)').count(), 2); await saved(); await act('go', 'library'); await act('new'); await page.fill('#f-body', body); await page.locator('input.house').fill('AI 行业评论'); await saved();
      await act('makeBatch'); await ok(); await page.waitForFunction(() => document.querySelectorAll('.job').length === 7); assert.equal(projects().length, n + 3); assert.equal(named('暮色').house, 'AI 行业评论'); assert.equal(fs.readdirSync(path.join(home, 'data/trash')).length, 1);
      // 还有英文稿的作品不是临时稿，批量之后要原样留着。
      await act('go', 'edit'); await page.fill('#f-body', '先占位。'); await saved(); await act('makePost'); await page.locator('[data-change=sourceLang]').selectOption('en'); await page.fill('#f-body', 'Keep this one.'); await saved(); const id = projects().find(p => p.sources.en.body === 'Keep this one.').id, file = path.join(root, id, 'project.json');
      await act('go', 'library'); await act('new'); const p = JSON.parse(fs.readFileSync(file, 'utf8')); delete p.kind; p.sources.zh.body = body; fs.writeFileSync(file, JSON.stringify(p)); await act('go', 'library'); await act('open', id); await act('makeBatch'); await ok(); await page.waitForFunction(() => document.querySelectorAll('.job').length === 9); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).sources.en.body, 'Keep this one.');
    });
    await step('全程没有意外报错', () => assert.deepEqual(errors.filter(e => !/图片无法解码|校验|损坏|hash|内容|镜头的照片|上一步还没有完成/.test(e)), []));
    console.log('\n批量出片全部通过');
  } catch (error) { console.error('✖', error.stack.slice(0, 1500), '\n界面报错', errors); await shot('失败').catch(() => {}); process.exitCode = 1; }
  finally { await app?.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app?.close().catch(() => {}); await new Promise(r => setTimeout(r, 1000)); await fs.promises.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); }
})();

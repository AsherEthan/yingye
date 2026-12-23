'use strict';
// 视频端到端：文案加照片，真配音、真合成。node tests/e2e-video.cjs [输出目录]
const { _electron } = require('playwright-core'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yingye-video-')), keep = process.argv[2] && path.resolve(process.argv[2]);
const demo = n => path.join(__dirname, '../renderer/demo', n + '.jpg'), errors = [];
const text = '推开门，先看到的是院子。客厅、餐厅和厨房连成一条线，早上的光能一直走到最里面。\n\n它不再是一个只用来睡觉的房子，而是一家人待得住的地方。\n\n好房子不用解释，住进去就知道。';
let app, page;
const act = (name, arg) => page.locator(`[data-act="${name}"]${arg === undefined ? '' : `[data-arg="${arg}"]`}`).first().click();
const idle = () => page.waitForSelector('#busy', { state: 'hidden', timeout: 60000 });
const snap = async name => { if (keep) { fs.mkdirSync(keep, { recursive: true }); await page.waitForTimeout(250); await page.screenshot({ path: path.join(keep, name + '.png') }); } };
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log('✔', name, Date.now() - t + 'ms'); };
const saved = () => page.waitForFunction(() => document.getElementById('saved')?.textContent === '已保存到本机');
const project = () => { const d = path.join(home, 'data/projects'); return JSON.parse(fs.readFileSync(path.join(d, fs.readdirSync(d)[0], 'project.json'), 'utf8')); };
(async () => {
  try {
    app = await _electron.launch({ executablePath: process.env.YINGYE_EXE || require('electron'), args: process.env.YINGYE_EXE ? [] : [path.join(__dirname, '..')], env: { ...process.env, YINGYE_HOME: home } });
    page = await app.firstWindow(); page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text())); await page.waitForSelector('body[data-ready]');
    await step('文案变分镜，有照片的先用照片', async () => {
      await page.fill('#f-title', '一座能住下来的院子'); await page.fill('#f-body', text);
      await page.setInputFiles('#files', ['cover', '2', '3'].map(demo)); await page.waitForFunction(() => document.querySelectorAll('.thumb').length === 3); await idle();
      await act('makeVideo'); await page.waitForSelector('#film'); await saved();
      const shots = project().video.shots; assert.equal(shots[0].scene, 'photo'); assert.ok(shots.some(s => s.scene === 'shift')); assert.equal(shots.map(s => s.text).join(''), text.replace(/\s+/g, ''));
    });
    await step('改旁白、拆分、合并、撤销都有效', async () => {
      const n = await page.locator('.shot').count(); await page.locator('.shot').first().click();
      await page.locator('#shotmore summary').click(); await page.evaluate(() => { const el = document.getElementById('st'); el.focus(); el.setSelectionRange(4, 4); }); await act('shotSplit'); assert.equal(await page.locator('.shot').count(), n + 1);
      await page.locator('.shot').nth(1).click(); await act('shotJoin'); assert.equal(await page.locator('.shot').count(), n); await saved(); assert.equal(project().video.shots.map(s => s.text).join(''), text.replace(/\s+/g, ''));
      await page.fill('#st', '推开门，就是院子。'); await saved(); assert.match(project().video.shots[0].text, /就是院子/); await act('go', 'edit'); await act('undo'); await act('makeVideo'); await saved(); assert.equal(project().video.shots.map(s => s.text).join(''), text.replace(/\s+/g, ''));
    });
    await step('清空旁白、换到缺字的画面都不会崩，会提示', async () => {
      await page.locator('.shot').nth(1).click(); const before = await page.inputValue('#st'); await page.fill('#st', ''); await page.waitForTimeout(500); await page.selectOption('#sc', 'fork'); await page.fill('#sw', ''); await page.waitForFunction(() => /画面文字不够/.test(document.getElementById('videonote').innerText));
      assert.deepEqual(errors, []); await act('go', 'edit'); for (let i = 0; i < 6 && (project().video.shots[1].text !== before || project().video.shots[1].scene === 'fork'); i++) { await act('undo'); await saved(); } await act('makeVideo'); assert.equal(project().video.shots[1].text, before);
    });
    await step('正文改过会提示视频还是旧稿', async () => {
      await act('go', 'edit'); await page.fill('#f-body', text + '新加的一句。'); await act('makeVideo'); await page.waitForFunction(() => /还是旧稿/.test(document.getElementById('videonote').innerText)); await act('go', 'edit'); await act('undo'); await act('makeVideo'); await page.waitForFunction(() => document.getElementById('videonote').hidden); await saved();
    });
    await step('配音准备好之前点了别处，不会冒出声音', async () => { await page.selectOption('#vp', 'brisk'); await act('play'); await idle(); await act('play').catch(() => {}); await page.waitForTimeout(100); await act('go', 'edit'); await page.waitForTimeout(400); assert.deepEqual(errors, []); await act('makeVideo'); });
    await step('讲述方式、停顿、听这一镜都有效，改完能撤销', async () => {
      const long = async () => +await page.getAttribute('#seek', 'max'), settle = async () => { await page.waitForTimeout(400); return long(); };
      await page.selectOption('#vp', 'calm'); await saved(); assert.equal(project().video.speed, .92); const slow = await settle(); await page.selectOption('#vp', 'brisk'); await saved(); assert.ok(await settle() < slow); await page.selectOption('#vp', 'talk');
      await page.locator('.shot').first().click(); await act('hear'); await idle(); await page.waitForFunction(() => /停下/.test(document.getElementById('play').innerText)); await page.waitForFunction(() => /播放/.test(document.getElementById('play').innerText), null, { timeout: 15000 });
      const base = await settle(); await page.selectOption('#sh', '3'); await saved(); assert.equal(project().video.shots[0].hold, 3); assert.ok(await settle() > base + 1.5); await page.selectOption('#sh', ''); 
      await page.evaluate(() => { const el = document.getElementById('st'); el.focus(); el.setSelectionRange(3, 3); }); await act('addRest'); await saved(); assert.equal(project().video.shots[0].rests.length, 1); assert.ok(!project().video.shots[0].text.includes('｜')); await page.fill('#st', (await page.inputValue('#st')).replace('｜', '')); await saved(); assert.ok(!project().video.shots[0].rests?.length); await snap('配音');
    });
    await step('在设置里调讲述方式：当前视频跟着变，能新建、恢复、删除，重开还在', async () => {
      const slide = (k, x) => page.evaluate(([k, x]) => { const el = document.querySelector(`[data-tune=${k}]`); el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); }, [k, x]), done = async () => { await page.locator('#modal .btn.primary').click(); await page.waitForFunction(() => !document.getElementById('modal').open); await page.waitForTimeout(300); await saved(); }, stored = () => JSON.parse(fs.readFileSync(path.join(home, 'data/settings.json'), 'utf8'));
      const open = () => act('settings', 'voice'); await open(); await page.waitForSelector('#tune .tunes'); assert.equal(await page.locator('#set-base').isVisible(), false); await snap('设置-配音'); await slide('stop', 2); await slide('level', .5); await done();
      assert.equal(project().video.gaps.stop, 2); assert.equal(project().video.level, .5); assert.equal(await page.inputValue('#vp'), 'talk'); assert.equal(stored().styles.find(s => s.id === 'talk').stop, 2);
      await open(); await page.locator('[data-new]').click(); await page.fill('#tn', '睡前故事'); await slide('speed', .8); await page.locator('#tplay').click(); await page.waitForFunction(() => /停下/.test(document.getElementById('tplay').innerText), null, { timeout: 60000 }); await page.locator('#tplay').click(); await done();
      assert.equal(project().video.speed, .95); const mine = stored().styles.at(-1); assert.equal(mine.name, '睡前故事'); await page.selectOption('#vp', { label: '睡前故事' }); await saved(); assert.equal(project().video.speed, .8); assert.equal(project().video.pace, mine.id);
      await open(); await page.locator('[data-drop]').click(); await page.locator('[data-style=talk]').click(); await page.locator('[data-reset]').click(); await done(); assert.equal(stored().styles.length, 3); assert.equal(stored().styles.find(s => s.id === 'talk').stop, .85); assert.equal(await page.inputValue('#vp'), 'own'); await page.selectOption('#vp', 'talk'); await saved();
    });
    await step('试听出声，进度往前走', async () => { await act('play'); await page.waitForTimeout(200); await idle(); await page.waitForTimeout(1500); assert.ok(+await page.inputValue('#seek') > .3 || !/^0:00/.test(await page.innerText('#clock'))); await act('play'); });
    if (keep) { fs.mkdirSync(keep, { recursive: true }); const url = await page.evaluate(() => { const c = document.createElement('canvas'), g = c.getContext('2d'), s = document.getElementById('seek'), f = document.getElementById('film'); c.width = 1920; c.height = 1281; for (let i = 0; i < 24; i++) { s.value = .2 + i * (s.max - .3) / 23; s.dispatchEvent(new Event('input', { bubbles: true })); g.drawImage(f, i % 8 * 240 + 2, Math.floor(i / 8) * 427 + 2, 236, 423); } return c.toDataURL('image/jpeg', .85); }); fs.writeFileSync(path.join(keep, '抽帧.jpg'), Buffer.from(url.split(',')[1], 'base64')); await page.screenshot({ path: path.join(keep, '界面.png') }); }
    await step('导出的文件齐全，视频能播、有画面有声音', async () => {
      const max = await page.getAttribute('#seek', 'max'); await act('go', 'publish'); assert.equal(await page.locator('.images figure.todo').count(), 3); assert.ok(!/请至少添加一张图片/.test(await page.innerText('#view')));
      await snap('待核对'); await act('publicAll'); assert.equal(await page.locator('.images figure.todo').count(), 0); while (await page.locator('.claim.todo').count()) await act('claim'); assert.ok(await page.getByText('核对完成').count()); await snap('核对'); await act('exportVideo');
      await page.waitForFunction(() => document.getElementById('modal').innerText.includes('视频已导出'), null, { timeout: 90000 }); await page.locator('#modal .df .btn').first().click();
      const root = path.join(home, 'exports'), dir = path.join(root, fs.readdirSync(root)[0]); assert.deepEqual(fs.readdirSync(dir).sort(), ['一座能住下来的院子.mp4', '一座能住下来的院子_发布文案.txt', '一座能住下来的院子_字幕.srt', '一座能住下来的院子_封面.jpg', '一座能住下来的院子_封面3比4.jpg'].sort());
      const b64 = fs.readFileSync(path.join(dir, '一座能住下来的院子.mp4')).toString('base64');
      const got = await page.evaluate(async b64 => { const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(b.buffer.slice(0)), x = a.getChannelData(0); let s = 0; for (const v of x) s += v * v;
        const el = document.createElement('video'); el.muted = true; el.src = URL.createObjectURL(new Blob([b], { type: 'video/mp4' })); await new Promise((o, f) => { el.onloadeddata = o; el.onerror = () => f(new Error('视频打不开')); });
        const c = Object.assign(document.createElement('canvas'), { width: 54, height: 96 }), g = c.getContext('2d', { willReadFrequently: true }), looks = []; for (let i = 0; i < 6; i++) { el.currentTime = .5 + i * (el.duration - 1) / 5; await new Promise(o => { el.onseeked = o; }); await new Promise(o => setTimeout(o, 60)); g.drawImage(el, 0, 0, 54, 96); const d = g.getImageData(0, 0, 54, 96).data; let n = 0; for (let k = 0; k < d.length; k += 4) n += d[k] * 3 + d[k + 1] * 5 + d[k + 2]; looks.push(n); }
        return { length: a.duration, level: Math.sqrt(s / x.length), size: [el.videoWidth, el.videoHeight], looks: new Set(looks).size, dark: Math.min(...looks) / 54 / 96 / 9 }; }, b64);
      assert.deepEqual(got.size, [1080, 1920]); assert.ok(got.looks >= 5, '画面没有变化'); assert.ok(got.dark > 8, '有黑屏');
      const raw = fs.readFileSync(path.join(dir, '一座能住下来的院子.mp4')).toString('latin1'); assert.ok(raw.includes('avc1') && raw.includes('mp4a')); assert.ok(got.level > .03, '声音太小 ' + got.level); assert.ok(got.length > 8 && Math.abs(got.length - max) < .3, '时长不对 ' + got.length);
      if (keep) for (const f of fs.readdirSync(dir)) fs.copyFileSync(path.join(dir, f), path.join(keep, f));
    });
    await step('作品库里有成片和版本，登记发布后状态跟着变', async () => {
      await saved(); const p = project(), r = p.records.video[0]; assert.equal(p.records.video.length, 1); assert.equal(r.status, 'exported'); const s = JSON.parse(fs.readFileSync(path.join(home, 'data/projects', p.id, 'snapshots', r.snapshotId + '.json'), 'utf8')); assert.equal(s.project.video.shots.length, p.video.shots.length); assert.equal(s.project.records, undefined); assert.ok(s.review.images.every(i => i.publicOk));
      await act('registerVideo'); await page.selectOption('#modal [name=site]', 'sph'); await page.fill('#modal [name=url]', 'https://channels.weixin.qq.com/demo'); await page.locator('#modal .btn.primary').click(); await page.waitForSelector('td:has-text("视频号")');
      await act('registerVideo'); await page.selectOption('#modal [name=site]', 'dy'); await page.locator('#modal .btn.primary').click(); await saved(); assert.deepEqual(project().records.video[0].posts.map(x => x.site), ['sph', 'dy']); await snap('登记');
      await act('go', 'library'); await page.waitForFunction(() => document.querySelector('[data-cover]')?.src.startsWith('blob:')); assert.match(await page.innerText('.work'), /已手动发布[\s\S]*视频 0:\d\d/); await snap('作品库');
      const dir = r.dir; fs.renameSync(dir, dir + '_挪走'); await act('playFilm'); await page.waitForFunction(() => /已被移动或删除/.test(document.getElementById('toast').textContent)); fs.renameSync(dir + '_挪走', dir);
      await act('history'); await page.waitForFunction(() => document.getElementById('modal').open && /视频[\s\S]*发布记录在用/.test(document.getElementById('modal').innerText)); await page.locator('#modal [value^="copy:"]').click(); await page.waitForSelector('#film'); const all = fs.readdirSync(path.join(home, 'data/projects')); assert.equal(all.length, 2); const copy = JSON.parse(fs.readFileSync(path.join(home, 'data/projects', all.find(x => x !== p.id), 'project.json'), 'utf8')); assert.deepEqual(copy.records, {}); assert.equal(copy.video.shots.length, p.video.shots.length);
      await act('go', 'library'); await act('open', p.id); await page.waitForSelector('#film'); await fs.promises.rm(path.join(home, 'data/projects', copy.id), { recursive: true });
      for (let i = errors.length; i--;) if (/已被移动或删除/.test(errors[i])) errors.splice(i, 1);
    });
    await step('封面能挑样子、改字、断行；各平台标题分开写，会写进文案和核对清单', async () => {
      await act('go', 'publish'); assert.equal(await page.locator('.looks button').count(), 5); const blank = await page.evaluate(() => { const c = document.querySelector('[data-look=night]'); return c.getContext('2d').getImageData(5, 5, 1, 1).data[0]; }); assert.ok(blank < 40, '黑底封面没有画出来');
      await snap('封面'); await act('look', 'photo'); await saved(); assert.equal(project().video.cover.look, 'photo'); await page.fill('#cv', '推开门\n先看到院子'); await page.locator('#info summary').click(); await page.fill('#t-xhs', '全网最好看的院子'); assert.match(await page.innerText('[data-count=xhs]'), /8 \/ 20/); await page.fill('#t-dy', '长'.repeat(31)); assert.equal(await page.locator('[data-count=dy] .red').count(), 1); assert.match(await page.innerText('#fits'), /抖音/); await page.fill('#t-dy', ''); await page.fill('#tg', '#院子 #日常');
      await page.locator('#tg').blur(); await page.waitForSelector('.claim:has-text("全网最好看")'); await saved(); await snap('封面-照片'); const claim = page.locator('.claim', { hasText: '全网最好看' }); await claim.locator('[data-act=fix]').click(); assert.equal(await page.evaluate(() => document.activeElement.id), 't-xhs'); await claim.locator('[data-act=claim]').click(); await saved();
    });
    await step('导出选项改了就生效；中途能取消，不留半截；早先的成片照样能找到', async () => {
      const out = path.join(home, 'exports'), closed = () => page.waitForFunction(() => !document.getElementById('modal').open), count = () => fs.readdirSync(out).length; await act('go', 'publish'); await act('settings', 'output'); await page.waitForSelector('#outset'); await snap('设置-导出');
      await page.locator('#outset summary').click(); await page.selectOption('#outset [name=order]', 'date'); await page.selectOption('#outset [name=quality]', 'small'); await page.selectOption('#outset [name=fps]', '60'); for (const k of ['4x3', '1x1']) await page.check(`#outset [value="${k}"]`); await page.uncheck('#outset [value="3x4"]'); await page.uncheck('#outset [name=srt]'); await page.uncheck('#outset [name=burn]'); await page.check('#outset [name=voice]');
      assert.equal(await page.isDisabled('#outset [value="9x16"]'), true); await page.locator('#modal .btn.primary').click(); await closed(); await page.waitForFunction(() => /纯旁白/.test(document.querySelector('.side').innerText)); assert.match(await page.innerText('.side'), /会得到：竖版视频、3 张封面、发布文案、纯旁白（底部字幕不放进画面）/);
      const before = count(); await act('exportVideo'); await page.waitForFunction(() => /正在合成视频/.test(document.getElementById('busytext').innerText)); await page.waitForTimeout(400); await snap('导出中'); await page.click('#busystop'); await page.waitForSelector('#toast >> text=已取消导出'); assert.equal(count(), before); assert.equal(await page.isHidden('#busy'), true);
      await act('exportVideo'); await page.waitForFunction(() => document.getElementById('modal').innerText.includes('视频已导出'), null, { timeout: 90000 }); await snap('导出完成'); // 只拦下最后写系统剪贴板那一步，不动这台电脑上复制着的东西。
      await app.evaluate(({ clipboard }) => { clipboard.write = async items => { globalThis.copied = {}; for (const type of items[0].types) globalThis.copied[type] = await (await items[0].getType(type)).text(); }; });
      const copied = () => app.evaluate(() => globalThis.copied); assert.deepEqual(await page.locator('[data-copy]').evaluateAll(l => l.map(x => x.dataset.copy)), ['标题', '小红书标题', '话题', '正文']); await page.locator('[data-copy=标题]').click(); await page.waitForSelector('[data-copy=标题]:has-text("已复制")'); assert.deepEqual(await copied(), { 'text/plain': '一座能住下来的院子' }); await page.locator('#modal .btn').filter({ hasText: '稍后' }).click(); await closed(); await saved(); await act('copyPost', 'video'); await page.waitForSelector('#toast >> text=已复制导出时的文案'); assert.match((await copied())['text/plain'], /^一座能住下来的院子\n\n推开门/);
      const r = project().records.video[0], files = fs.readdirSync(r.dir).sort(); assert.match(path.basename(r.dir), /^\d{4}-\d\d-\d\d \d{4} 一座能住下来的院子/); assert.deepEqual(files, ['.mp4', '_发布文案.txt', '_封面.jpg', '_封面1比1.jpg', '_封面4比3.jpg', '_旁白.wav'].map(x => '一座能住下来的院子' + x).sort());
      const w = fs.readFileSync(path.join(r.dir, '一座能住下来的院子_旁白.wav')); assert.equal(w.toString('latin1', 0, 4), 'RIFF'); assert.ok(Math.abs((w.length - 44) / 96000 - r.length) < .1);
      assert.match(fs.readFileSync(path.join(r.dir, '一座能住下来的院子_发布文案.txt'), 'utf8'), /【小红书标题】\n全网最好看的院子[\s\S]*【话题】\n#院子 #日常/);
      if (keep) for (const f of files) if (/jpg$/.test(f)) fs.copyFileSync(path.join(r.dir, f), path.join(keep, f));
      const read = () => page.evaluate(([id, s]) => window.studio.readCover(id, s), [project().id, r.snapshotId]), ok = await read(); assert.ok(!ok?.error, JSON.stringify(ok?.error));
      // 早先的版本用固定文件名，记录里写的是「封面.jpg」。
      const file = path.join(home, 'data/projects', project().id, 'snapshots', r.snapshotId + '.json'), s = JSON.parse(fs.readFileSync(file, 'utf8')); s.outputs[0].files = [{ path: '视频.mp4' }, { path: '封面.jpg' }]; fs.writeFileSync(file, JSON.stringify(s)); fs.renameSync(path.join(r.dir, '一座能住下来的院子_封面.jpg'), path.join(r.dir, '封面.jpg')); const old = await read(); assert.ok(!old?.error, JSON.stringify(old?.error));
    });
    await step('不可公开的照片不能进视频', async () => {
      const id = project().id, dir = path.join(home, 'exports'), before = fs.readdirSync(dir).length; await saved();
      const file = path.join(home, 'data/projects', id, 'project.json'), p = JSON.parse(fs.readFileSync(file, 'utf8')); const { exportVideo } = require('../main/video-export.cjs'); const used = p.video.shots.find(s => s.scene === 'photo').assetId; p.assets[used].publicOk = false;
      await assert.rejects(exportVideo({ project: p, exportRoot: dir, files: [{ name: '视频.mp4', bytes: 'x' }], assetIds: [used] }), /不可公开/); assert.equal(fs.readdirSync(dir).length, before);
    });
    assert.deepEqual(errors, []); console.log('\n视频端到端全部通过');
  } catch (error) { console.error('✖', error.stack.slice(0, 1500), '\n界面报错', errors); process.exitCode = 1; }
  finally { await app?.close().catch(() => {}); await new Promise(r => setTimeout(r, 1000)); await fs.promises.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); }
})();

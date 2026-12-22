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
      await page.evaluate(() => { const el = document.getElementById('st'); el.focus(); el.setSelectionRange(4, 4); }); await act('shotSplit'); assert.equal(await page.locator('.shot').count(), n + 1);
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
    await step('配音准备好之前点了别处，不会冒出声音', async () => { await page.selectOption('#vs', '1.1'); await act('play'); await idle(); await act('play').catch(() => {}); await page.waitForTimeout(100); await act('go', 'edit'); await page.waitForTimeout(400); assert.deepEqual(errors, []); await act('makeVideo'); });
    await step('试听出声，进度往前走', async () => { await act('play'); await page.waitForTimeout(200); await idle(); await page.waitForTimeout(1500); assert.ok(+await page.inputValue('#seek') > .3 || !/^0:00/.test(await page.innerText('#clock'))); await act('play'); });
    if (keep) { fs.mkdirSync(keep, { recursive: true }); const url = await page.evaluate(() => { const c = document.createElement('canvas'), g = c.getContext('2d'), s = document.getElementById('seek'), f = document.getElementById('film'); c.width = 1920; c.height = 1281; for (let i = 0; i < 24; i++) { s.value = .2 + i * (s.max - .3) / 23; s.dispatchEvent(new Event('input', { bubbles: true })); g.drawImage(f, i % 8 * 240 + 2, Math.floor(i / 8) * 427 + 2, 236, 423); } return c.toDataURL('image/jpeg', .85); }); fs.writeFileSync(path.join(keep, '抽帧.jpg'), Buffer.from(url.split(',')[1], 'base64')); await page.screenshot({ path: path.join(keep, '界面.png') }); }
    await step('导出的文件齐全，视频能播、有画面有声音', async () => {
      const max = await page.getAttribute('#seek', 'max'); await act('go', 'publish'); assert.equal(await page.locator('.images figure.todo').count(), 3); assert.ok(!/请至少添加一张图片/.test(await page.innerText('#view')));
      while (await page.locator('.images figure.todo').count()) await page.locator('.images figure.todo [data-v="1"]').first().click(); while (await page.locator('.claim.todo').count()) await act('claim'); assert.ok(await page.getByText('核对完成').count()); await snap('核对'); await act('exportVideo');
      await page.waitForFunction(() => document.getElementById('modal').innerText.includes('视频已导出'), null, { timeout: 90000 }); await page.locator('#modal .btn').first().click();
      const root = path.join(home, 'exports'), dir = path.join(root, fs.readdirSync(root)[0]); assert.deepEqual(fs.readdirSync(dir).sort(), ['发布文案.txt', '字幕.srt', '封面.jpg', '视频.mp4'].sort());
      const b64 = fs.readFileSync(path.join(dir, '视频.mp4')).toString('base64');
      const got = await page.evaluate(async b64 => { const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(b.buffer.slice(0)), x = a.getChannelData(0); let s = 0; for (const v of x) s += v * v;
        const el = document.createElement('video'); el.muted = true; el.src = URL.createObjectURL(new Blob([b], { type: 'video/mp4' })); await new Promise((o, f) => { el.onloadeddata = o; el.onerror = () => f(new Error('视频打不开')); });
        const c = Object.assign(document.createElement('canvas'), { width: 54, height: 96 }), g = c.getContext('2d', { willReadFrequently: true }), looks = []; for (let i = 0; i < 6; i++) { el.currentTime = .5 + i * (el.duration - 1) / 5; await new Promise(o => { el.onseeked = o; }); await new Promise(o => setTimeout(o, 60)); g.drawImage(el, 0, 0, 54, 96); const d = g.getImageData(0, 0, 54, 96).data; let n = 0; for (let k = 0; k < d.length; k += 4) n += d[k] * 3 + d[k + 1] * 5 + d[k + 2]; looks.push(n); }
        return { length: a.duration, level: Math.sqrt(s / x.length), size: [el.videoWidth, el.videoHeight], looks: new Set(looks).size, dark: Math.min(...looks) / 54 / 96 / 9 }; }, b64);
      assert.deepEqual(got.size, [1080, 1920]); assert.ok(got.looks >= 5, '画面没有变化'); assert.ok(got.dark > 8, '有黑屏');
      const raw = fs.readFileSync(path.join(dir, '视频.mp4')).toString('latin1'); assert.ok(raw.includes('avc1') && raw.includes('mp4a')); assert.ok(got.level > .03, '声音太小 ' + got.level); assert.ok(got.length > 8 && Math.abs(got.length - max) < .3, '时长不对 ' + got.length);
      if (keep) for (const f of fs.readdirSync(dir)) fs.copyFileSync(path.join(dir, f), path.join(keep, f));
    });
    await step('作品库里有成片和版本，登记发布后状态跟着变', async () => {
      await saved(); const p = project(), r = p.records.video[0]; assert.equal(p.records.video.length, 1); assert.equal(r.status, 'exported'); const s = JSON.parse(fs.readFileSync(path.join(home, 'data/projects', p.id, 'snapshots', r.snapshotId + '.json'), 'utf8')); assert.equal(s.project.video.shots.length, p.video.shots.length); assert.equal(s.project.records, undefined); assert.ok(s.review.images.every(i => i.publicOk));
      await act('registerVideo'); await page.selectOption('#modal [name=site]', 'sph'); await page.fill('#modal [name=url]', 'https://channels.weixin.qq.com/demo'); await page.locator('#modal .btn.primary').click(); await page.waitForSelector('text=视频号');
      await act('registerVideo'); await page.selectOption('#modal [name=site]', 'dy'); await page.locator('#modal .btn.primary').click(); await saved(); assert.deepEqual(project().records.video[0].posts.map(x => x.site), ['sph', 'dy']); await snap('登记');
      await act('go', 'library'); await page.waitForFunction(() => document.querySelector('[data-cover]')?.src.startsWith('blob:')); assert.match(await page.innerText('.work'), /已手动发布[\s\S]*视频 0:\d\d/); await snap('作品库');
      const dir = r.dir; fs.renameSync(dir, dir + '_挪走'); await act('playFilm'); await page.waitForFunction(() => /已被移动或删除/.test(document.getElementById('toast').textContent)); fs.renameSync(dir + '_挪走', dir);
      await act('history'); await page.waitForFunction(() => document.getElementById('modal').open && /视频[\s\S]*发布记录在用/.test(document.getElementById('modal').innerText)); await page.locator('#modal [value^="copy:"]').click(); await page.waitForSelector('#film'); const all = fs.readdirSync(path.join(home, 'data/projects')); assert.equal(all.length, 2); const copy = JSON.parse(fs.readFileSync(path.join(home, 'data/projects', all.find(x => x !== p.id), 'project.json'), 'utf8')); assert.deepEqual(copy.records, {}); assert.equal(copy.video.shots.length, p.video.shots.length);
      await act('go', 'library'); await act('open', p.id); await page.waitForSelector('#film'); await fs.promises.rm(path.join(home, 'data/projects', copy.id), { recursive: true });
      for (let i = errors.length; i--;) if (/已被移动或删除/.test(errors[i])) errors.splice(i, 1);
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

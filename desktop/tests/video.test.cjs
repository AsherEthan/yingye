'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const V = require('../core/video.cjs');
const article = fs.readFileSync(path.join(__dirname, 'video-article.txt'), 'utf8');
const bare = s => s.replace(/[^\p{L}\p{N}]/gu, '');
const fake = text => { const n = V.spoken(text) * .2; return { duration: n + .2, start: .1, end: n + .1, pauses: [] }; };

test('分镜不丢字、不加字：旁白连起来就是原文', () => {
  const said = bare(V.buildShots(article).map(s => s.text).join(''));
  let at = 0;
  const source = bare(article);
  for (const c of said) { at = source.indexOf(c, at); assert.ok(at >= 0, '旁白出现了原文没有的顺序：' + c); at++; }
  assert.equal(said, source);
});

test('画面上的字都出自这一镜的旁白（编号和短期、长期这类小标签除外）', () => {
  for (const s of V.buildShots(article)) for (const w of s.words) {
    if (/^\d$/.test(w)) continue;
    const parts = w.split('：').map(bare);
    for (const p of parts) assert.ok(bare(s.text).includes(p), `「${w}」不在「${s.text}」里`);
  }
});

test('句式能对上画面', () => {
  const scene = t => V.buildShots(t).map(s => s.scene);
  assert.ok(scene(article).includes('shift') && scene(article).includes('versus') && scene(article).includes('fork'));
  assert.deepEqual(scene('今天阳光很好。'), ['statement']);
  assert.deepEqual(V.buildShots(''), []);
});

test('字幕每条不超过 14 个字左右，连起来不缺字', () => {
  for (const s of V.buildShots(article)) {
    const caps = V.captions(s.text);
    assert.equal(bare(caps.map(c => c.text).join('')), bare(s.text));
    for (const c of caps) assert.ok(V.spoken(c.text) <= 15, c.text);
  }
});

test('逗号对到真正的停顿，而不是附近的小间隙', () => {
  // 数据取自真实配音：3.55–3.75 秒是逗号，4.20–4.30 秒只是字间间隙。
  const text = '说白了，这已经不只是笔记记得全不全的事，而是有没有用的事。';
  const at = V.align(text, { duration: 5.8, start: .07, end: 5.71, pauses: [{ start: .67, end: .86 }, { start: 2.26, end: 2.33 }, { start: 3.55, end: 3.75 }, { start: 4.2, end: 4.3 }] });
  assert.ok(Math.abs(at[text.indexOf('这已经')] - .86) < .05);
  assert.ok(Math.abs(at[text.indexOf('而是')] - 3.75) < .05, '「而是」对到了 ' + at[text.indexOf('而是')].toFixed(2));
});

test('时间轴首尾相接，字的时间只往后走，字幕文件不重叠', () => {
  const shots = V.buildShots(article), line = V.timeline(shots, V.runsOf(shots).map(r => fake(r.text)));
  line.shots.forEach((s, i) => {
    assert.ok(s.end > s.start, `第 ${i + 1} 镜没有时长`);
    if (i) assert.equal(s.start, line.shots[i - 1].end);
    s.times.forEach((t, k) => k && assert.ok(t >= s.times[k - 1] - 1e-9));
  });
  assert.ok(line.duration >= line.shots.at(-1).end);
  const sec = t => { const [h, m, s] = t.replace(',', '.').split(':').map(Number); return h * 3600 + m * 60 + s; };
  let last = 0;
  for (const [, a, b] of V.srt(shots, line).matchAll(/(\S+) --> (\S+)/g)) { assert.ok(sec(a) >= last - .002 && sec(b) > sec(a)); last = sec(b); }
});

test('有照片时首镜和大字镜换成照片，旁白不变', () => {
  const shots = V.buildShots(article), before = shots.map(s => s.text);
  V.usePhotos(shots, ['a', 'b']);
  assert.equal(shots[0].scene, 'photo');
  assert.deepEqual(shots.map(s => s.text), before);
});

test('列举的最后一项不带谓语，分不开就不当列举', () => {
  const words = t => V.buildShots(t)[0];
  assert.deepEqual(words('客厅、餐厅和厨房连成一条线。').words, ['客厅', '餐厅', '厨房']);
  assert.deepEqual(words('泳池、球场、会所都在楼下。').words, ['泳池', '球场', '会所']);
  assert.equal(words('光线、风声、雨点打在屋檐上很好听。').scene, 'statement');
});

test('去掉句首虚词时不切坏词语', () => {
  assert.deepEqual(V.buildShots('过去看重面积，现在更看重安静。')[0].words, ['过去：看重面积', '现在：更看重安静']);
  assert.deepEqual(V.buildShots('表面上是一扇门，实际上是把噪音、灰尘和热气挡在外面。')[0].words.slice(1, 4), ['噪音', '灰尘', '热气']);
  assert.equal(V.gist('会客厅的层高'), '会客厅的层高'); assert.equal(V.gist('其实是在悄悄练习新的写法'), '练习新的写法');
});

test('金额和时间不会被字幕拆碎', () => {
  assert.deepEqual(V.captions('总价1,200,000元，12:30看房。').map(c => c.text), ['总价1,200,000元', '12:30看房']);
  assert.deepEqual(V.buildShots('总价1,200,000元，12:30看房。').map(s => s.text), ['总价1,200,000元，12:30看房。']);
});
test('表情不丢，也不单独占一条字幕；分段的英文和数字不粘连', () => {
  assert.equal(V.buildShots('看房。🏠\n\n🌳').map(s => s.text).join(''), '看房。🏠🌳');
  assert.deepEqual(V.captions('你好，🙂，世界！').map(c => c.text), ['你好🙂', '世界！']); assert.ok(!/🏠/u.test(V.readable('看房🏠')));
  assert.deepEqual(V.runsOf(V.buildShots('Hello\n\nworld\n123\n456')).map(r => r.text), ['Hello', 'world', '123', '456']);
});
test('特长的一句会在分镜处换气，对齐不会卡住', () => {
  const runs = V.runsOf(V.buildShots('一，'.repeat(510) + '二')); assert.ok(runs.every(r => r.text.length < 500)); assert.equal(runs.map(r => r.text).join(''), '一，'.repeat(510) + '二');
  const text = runs[0].text, n = 160, t = Date.now(); V.align(text, { duration: n * .4 + .3, pauses: Array.from({ length: n }, (_, i) => ({ start: i * .4 + .3, end: i * .4 + .4 })) }); assert.ok(Date.now() - t < 3000);
});
test('没有声音的录音能识别出来，不会卡死', () => { assert.equal(V.listen(new Float32Array(2400), 24000), null); });
test('按钮上的字只取原文；只有标点就没有镜头', () => { assert.deepEqual(V.buildShots('点一下屏幕。')[0].words, ['点一下']); assert.deepEqual(V.buildShots('！！！'), []); });
test('删掉的旁白不会再出现在发布文案里', () => {
  const video = V.createVideo('总价 900 万。\n\n院子朝南。'); assert.equal(V.script(video), '总价 900 万。\n\n院子朝南。');
  video.shots = video.shots.filter(s => !/900/.test(s.text)); assert.equal(V.script(video), '院子朝南。');
});
test('一次粘贴多篇：按分隔线拆，第一行像标题才当片名', () => {
  assert.deepEqual(V.splitScripts('标题一\n正文一。\r\n---\n只有一段，没有标题。\n\n---\n# 标题三\n\n第一段。\n\n第二段。\n---\n  \n'), [{ title: '标题一', body: '正文一。' }, { title: '', body: '只有一段，没有标题。' }, { title: '标题三', body: '第一段。\n\n第二段。' }]);
  assert.deepEqual(V.splitScripts(''), []);
});

test('只动了空格也算改过旁白，发布文案跟着旁白走', () => {
  const video = V.createVideo('未来有望升 值。'); assert.equal(V.script(video), '未来有望升 值。'); video.shots[0].text = '未来有望升值。'; assert.equal(V.script(video), '未来有望升值。');
});
test('核对范围包括画面上另填的字，小标题分行填写的金额也算', () => {
  const code = require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '../renderer/produce.js')], bundle: true, write: false, format: 'cjs', platform: 'node' }).outputFiles[0].text, mod = { exports: {} }; new Function('module', 'exports', 'require', 'document', code)(mod, mod.exports, require, {});
  const p = (text, words, scene = 'chapter') => ({ name: '片子', video: { title: '', text, shots: [{ text, scene, words }] } }), claims = x => mod.exports.listClaims(x);
  assert.deepEqual(claims(p('今天看房。', ['1', '看房'])), []); assert.ok(claims(p('今天看房。', ['1', '900', '万'])).some(c => c.includes('900万'))); assert.deepEqual(claims(p('今天看房。', ['10', '900', '万'])), ['900万']); assert.deepEqual(claims(p('今天看房。', ['总价 900 万'], 'list')), ['总价 900 万']); assert.equal(claims(p('总价 900 万。', ['900 万'], 'statement')).length, 1);
});

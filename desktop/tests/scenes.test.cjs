'use strict';
// 用假画布把各种画面跑一遍：不许报错，字不许画到画面外。
const test = require('node:test'), assert = require('node:assert'), path = require('node:path'), V = require('../core/video.cjs');
const { code } = { code: require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '../renderer/scenes.js')], bundle: true, write: false, format: 'cjs', platform: 'node' }).outputFiles[0].text };
const mod = { exports: {} }; new Function('module', 'exports', 'require', code)(mod, mod.exports, require); const { film, cover } = mod.exports;
const wide = (text, size) => [...text].reduce((n, c) => n + (/[\u2E80-\uFFEF]/u.test(c) ? 1 : .56) * size, 0);
function paper(report) {
  let m = { x: 0, k: 1 }; const stack = [], own = { font: '10px x', textAlign: 'left' }; const size = () => +own.font.match(/([\d.]+)px/)[1];
  const fn = { save: () => stack.push({ ...m }), restore: () => { m = stack.pop(); }, translate: x => { m.x += x * m.k; }, scale: x => { m.k *= x; }, setTransform: (a = 1, b, c, d, e = 0) => { m = { x: e, k: a }; }, measureText: t => ({ width: wide(t, size()) }), createLinearGradient: () => ({ addColorStop() {} }),
    fillText(t, x, y, max) { assert.ok(Number.isFinite(x) && Number.isFinite(y), '坐标无效：' + t); const w = Math.min(max || 1e9, wide(t, size())) * m.k, from = m.x + x * m.k - (own.textAlign === 'center' ? w / 2 : 0); report(t, from, from + w); } };
  return new Proxy(own, { get: (o, k) => k in fn ? fn[k] : k in o ? o[k] : () => {}, set: (o, k, v) => { if (typeof v === 'number') assert.ok(!Number.isNaN(v), k + ' 是 NaN'); o[k] = v; return true; } });
}
function run(video, title) {
  const out = []; let moving = false;
  const ctx = paper((t, a, b) => { if (!moving && (a < -30 || b > 1110)) out.push(`${title}：「${t}」${Math.round(a)}~${Math.round(b)}`); });
  const line = V.timeline(video.shots, V.runsOf(video.shots).map(r => { const n = V.spoken(r.text) * .2 + .2; return { duration: n, start: 0, end: n, pauses: [] }; })), reel = film(ctx, video, line);
  // 列表条目会从画面外滑进来，所以只查每镜快结束时的画面。
  for (const s of line.shots) for (const k of [0, .2, .5, .97]) { moving = k < .97; reel.draw(null, s.start + (s.end - s.start) * k); }
  return out;
}
const words = [[], ['短'], ['客厅', '餐厅'], ['一段明显偏长的画面文字放不下一行', '另一段也很长的画面文字要自动换行', '再来一段', '四', '五', '六'], ['短期：效率很高', '长期：代价很大']];
test('每种画面配各种文字都能画出来，字不出画面', () => {
  const bad = []; for (const scene of Object.keys(V.SCENES)) for (const w of words) for (const text of ['一句普通的旁白。', '', '，']) bad.push(...run({ title: '片名', speed: 1, shots: [{ text, scene, words: w }, { text: '下一句。', scene: 'statement', words: [] }] }, scene + w.length));
  assert.deepEqual([...new Set(bad)], []);
});
test('片名和旁白特别长、有长网址时会缩小换行，不裁掉', () => {
  const long = '这是一个特别特别长的片名一直写到四十个字看看会不会超出画面边缘被裁掉一部分文字啊';
  assert.deepEqual(run({ title: long, speed: 1, shots: [{ text: long.repeat(4) + '。', scene: 'statement', words: [] }, { text: 'https://example.com/' + 'a'.repeat(90), scene: 'statement', words: [] }] }, '长文字'), []);
  assert.doesNotThrow(() => { run({ title: '   ', speed: 1, shots: [{ text: '好。', scene: 'statement', words: [] }] }, '空片名'); cover(paper(() => {}), '   '); });
});

test('封面每种样子、每种比例都不把字画出去；自己断的行照办', () => {
  for (const look of ['disc', 'red', 'night', 'paper', 'photo']) for (const [width, height] of [[1080, 1920], [1080, 1440], [1080, 1080], [1440, 1080]]) for (const title of ['短', '一个比较长的片名大概有二十个字左右吧', '第一行\n第二行写长一点\n第三行', '字'.repeat(60), ' ']) {
    const ctx = paper((text, a, b) => assert.ok(a >= -1 && b <= width + 1, `${look} ${width}×${height}「${text}」${Math.round(a)}~${Math.round(b)}`)); assert.doesNotThrow(() => cover(ctx, title, { width, height, look, image: { width: 800, height: 600 } }), look + title);
  }
});

// 视频画面。每一帧只由时间决定，预览和导出用同一套代码。红点贯穿全片，在镜头之间连续移动。
import { WIDTH as W, HEIGHT as H, wordsOf, breakCost, captions, quoted, spoken, heading } from '../core/video.cjs';

const PAPER = '#ecede8', INK = '#15171a', RED = '#ee4024', GREY = '#b7bab4', WHITE = '#fff';
const FACE = '"Noto Sans SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif', LEFT = 96, WIDE = 872, CAPTION_Y = 1452;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const ramp = (u, from, length) => clamp((u - from) / length);
const out = x => 1 - (1 - x) ** 3, inOut = x => x < .5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;
const pop = x => x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
// 大圆飞往下一镜时先收小，免得盖住刚出现的字。
const fly = (a, b, k, u) => ({ ...mix(a, b, k), r: a.r > 150 && b.r < a.r ? lerp(a.r, b.r, out(ramp(u, 0, .2))) : lerp(a.r, b.r, k) });
const mix = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), r: lerp(a.r, b.r, k) });
const type = (ctx, size, weight = 800) => { ctx.font = `${weight} ${size}px ${FACE}`; };

const HANG = /^[，。、；：？！）》」』”’…,.!?;:%)\]]/u, OPEN = /[（《「『“‘([]$/u;
// 排成若干行，返回每个词的位置。宁可字小一点，也不把词拆开。
const cache = new Map();
function layout(ctx, text, { width = WIDE, lines = 3, size = 120, min = 44, weight = 800, breaks = false } = {}) {
  const key = JSON.stringify([text, width, lines, size, min, weight, breaks]);
  if (cache.has(key)) return cache.get(key);
  if (cache.size > 800) cache.clear();
  let words = [];
  for (const { text: segment, at: index } of wordsOf(text)) {
    const last = words.at(-1);
    if (last && (HANG.test(segment) || OPEN.test(last.text))) last.text += segment; else if (segment.trim()) words.push({ text: segment, at: index });
  }
  if (!words.length) return { size, step: size * 1.3, weight, rows: [], height: 0 };
  // 一个词就超过一行时（如长网址），按字拆开，不能画到画面外。
  type(ctx, min, weight);
  words = words.flatMap(w => ctx.measureText(w.text).width <= width ? [w] : [...w.text].reduce((list, c) => { list.push({ text: c, at: list.length ? list.at(-1).at + list.at(-1).text.length : w.at }); return list; }, []));
  // 每种字号都找断行代价最小的排法；断得难看就再缩一号字。
  const breakable = words.map((w, i) => { const head = text.slice(0, w.at), inside = (head.match(/[“「『]/gu) || []).length > (head.match(/[”」』]/gu) || []).length; return i ? breakCost(words[i - 1].text, w.text) + (inside ? 10 : 0) : 0; });
  let result = null;
  for (let s = size; ; s -= 4) {
    type(ctx, s, weight);
    const full = words.map(w => ctx.measureText(w.text).width), bare = words.map(w => ctx.measureText(w.text.replace(/[，,、；;：:。]+$/u, '')).width);
    let found = null;
    // 到最小字号还排不下，就继续缩小并多排几行，总高度不变。
    const most = s >= min ? lines : Math.floor(lines * min / s);
    for (let k = 1; k <= most && !found; k++) {
      const goal = Math.min(width, full.reduce((x, y) => x + y, 0) / k * 1.04), memo = new Map();
      const best = (from, left) => {
        if (from === words.length) return left ? null : { cost: 0, cuts: [] };
        if (!left) return null;
        const id = from * 1000 + left; if (memo.has(id)) return memo.get(id);
        let pick = null, sum = 0;
        for (let to = from; to < words.length; to++) {
          if (sum + bare[to] > width) break;
          sum += full[to];
          const rest = best(to + 1, left - 1); if (!rest) { if (breaks && /[，,；;：:]$/u.test(words[to].text)) break; continue; }
          const cost = ((goal - sum) / width) ** 2 * 16 + (from ? Math.max(0, breakable[from] + 2) : 0) + (spoken(words.slice(from, to + 1).map(w => w.text).join('')) < 2 && words.length > 1 ? 9 : 0) + rest.cost;
          if (!pick || cost < pick.cost) pick = { cost, cuts: [to + 1, ...rest.cuts] };
          if (breaks && /[，,；;：:]$/u.test(words[to].text)) break;
        }
        memo.set(id, pick); return pick;
      };
      const r = best(0, k); if (r && (r.cost < 2 + k * .9 || s <= Math.max(min, size * .72))) found = r;
    }
    if (found || s <= 20) {
      const cuts = found?.cuts || words.map((_, i) => i + 1).filter(n => n % 12 === 0 || n === words.length); let from = 0;
      result = { size: s, step: s * 1.3, weight, rows: cuts.map(to => {
        const list = words.slice(from, to), start = from; from = to; let x = /^[“「『]/u.test(list[0]?.text || '') ? -s * .46 : 0;
        const row = list.map((w, i) => { const r = { ...w, x, wide: full[start + i] }; x += r.wide; return r; }), end = row.at(-1);
        end.text = end.text.replace(/[，,；;：:。]+$/u, ''); end.wide = ctx.measureText(end.text).width;
        return { words: row, width: end.x + end.wide };
      }) };
      break;
    }
  }
  result.height = result.rows.length * result.step;
  cache.set(key, result);
  return result;
}
// show(词) 返回 0–1 的出现进度。
function write(ctx, box, { x = LEFT, y, color = INK, align = 'left', show = () => 1, tint = () => null }) {
  type(ctx, box.size, box.weight); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  box.rows.forEach((row, i) => row.words.forEach(w => {
    const k = show(w); if (k <= 0) return;
    ctx.save(); ctx.globalAlpha *= clamp(k * 1.4); ctx.fillStyle = tint(w) || color;
    ctx.fillText(w.text, x - (align === 'center' ? row.width / 2 : 0) + w.x, y + (i + .5) * box.step + (1 - out(clamp(k))) * box.size * .35);
    ctx.restore();
  }));
}
function box(ctx, x, y, w, h, r, fill, stroke, line = 8) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(r, w / 2, Math.abs(h) / 2));
  if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
function disc(ctx, x, y, r, fill, stroke, line = 8) {
  if (r <= 0) return;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
const centered = (ctx, text, x, y, options, color, k = 1) => { const b = layout(ctx, text, options); ctx.save(); ctx.globalAlpha *= clamp(k); write(ctx, b, { x, y: y - b.height / 2, color, align: 'center' }); ctx.restore(); return b; };

// s: {text, words, T, at(下标), when(词, 第几个, 共几个)}，u 为镜头内的秒数。
// 各种画面至少要几行画面文字，不够就先按大字显示。
export const NEED = { shift: 2, swap: 2, chain: 2, list: 1, rise: 1, reveal: 2, button: 1, versus: 2, fork: 2, chapter: 1, lead: 1 };
const SCENE = {
  statement(ctx, s) {
    const text = s.text.replace(/[，,；;：:。—\s]+$/u, ''), b = layout(ctx, text, { size: 148, min: 76, lines: 5, breaks: true }), night = s.night;
    const y = 820 - b.height / 2, list = b.rows.flatMap((row, i) => row.words.map(w => ({ ...w, row: i })));
    const spots = list.map(w => ({ t: s.at(w.at), x: LEFT + w.x + w.wide, y: y + (w.row + .5) * b.step }));
    const reds = s.words.map(w => [s.text.indexOf(w), w.length]).filter(([i]) => i >= 0);
    const end = spots.at(-1) || { t: 0, x: LEFT, y: 820 }, rest = { x: Math.min(end.x + 44, 1000), y: end.y + b.size * .3, r: 26 };
    return {
      caption: false, dark: () => night,
      dot(u) { const i = spots.findLastIndex(p => p.t <= u); if (i < 0) return { x: LEFT + 20, y: y + b.step * .5, r: 34 }; if (i === spots.length - 1) return mix({ x: end.x + 44, y: end.y, r: 34 }, rest, out(ramp(u, end.t + .25, .3))); const a = spots[i], c = spots[i + 1]; const k = a.y === c.y ? ramp(u, a.t, Math.max(.01, c.t - a.t)) : inOut(ramp(u, c.t - .16, .16)); return { x: lerp(a.x, c.x, k) + 44, y: lerp(a.y, c.y, k), r: 34 }; },
      under(u) { if (night) { const k = inOut(ramp(u, 0, .34)); ctx.save(); ctx.fillStyle = INK; ctx.fillRect(0, H * (1 - k), W, H); ctx.restore(); } write(ctx, b, { y, color: night ? WHITE : INK, show: w => ramp(u, s.at(w.at) - .06, .2), tint: w => reds.some(([i, n]) => w.at + w.text.length > i && w.at < i + n) ? RED : null }); }
    };
  },
  lead(ctx, s) {
    const n = clamp(Math.round(+s.words[1] || 3), 1, 5), b = layout(ctx, s.words[0] || s.text, { size: 124, min: 72, lines: 3 }), last = s.at(s.text.length - 1), step = Math.min(270, 860 / n), x = i => 540 + (i - (n - 1) / 2) * step;
    return {
      caption: false, hits: Array.from({ length: n }, (_, i) => [last * .55 + i * .16, 'tick']),
      dot: u => { const k = u - last * .55, i = clamp(Math.floor(k / .16), 0, n - 1); return u < last * .55 ? { x: LEFT + 30, y: 1090, r: 34 } : mix({ x: x(i), y: 1090, r: 30 }, { x: x(0), y: 1090, r: 96 }, inOut(ramp(k, n * .16, .4))); },
      under(u) { write(ctx, b, { y: 620 - b.height / 2, show: w => ramp(u, s.at(w.at) - .06, .2) }); for (let i = 0; i < n; i++) { const k = pop(ramp(u, last * .55 + i * .16, .3)); disc(ctx, x(i), 1090, 96 * k, null, INK, 8); } },
      over(u) { for (let i = 0; i < n; i++) centered(ctx, String(i + 1), x(i), 1090, { size: 92, weight: 900, lines: 1 }, i ? INK : mixColor(u, last * .55 + n * .16 + .1), ramp(u, last * .55 + i * .16, .3)); }
    };
  },
  chapter(ctx, s) {
    const { no, title: said } = heading(s.words), title = said || s.text, b = layout(ctx, title, { size: 136, min: 84, lines: 4 }), off = Math.max(0, s.text.indexOf(title));
    return {
      caption: false, hits: [[0, 'swoosh']], cover: true, dot: () => ({ x: 540, y: 960, r: 1130 }),
      over(u) {
        const k = out(ramp(u, .22, .4)); ctx.save(); ctx.globalAlpha *= k; type(ctx, 520, 900); ctx.fillStyle = WHITE; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(no, LEFT - 26, 760 + (1 - k) * 80); ctx.restore();
        write(ctx, b, { y: 850, color: WHITE, show: w => ramp(u, Math.max(.25, s.at(off + w.at) - .06), .2) });
      }
    };
  },
  shift(ctx, s) {
    const [from, ...to] = s.words, a = layout(ctx, from || '', { size: 112, min: spoken(from || '') > 12 ? 60 : 72, lines: spoken(from || '') > 12 ? 2 : 1 }), times = to.map((w, i) => s.when(w, i + 1, to.length + 1)), top = 330;
    const size = i => lerp(300, 420, to.length < 2 ? .8 : i / (to.length - 1)), cy = 950;
    return {
      hits: times.map(t => [t - .1, 'thud']),
      dot(u) { const go = inOut(ramp(u, s.first ? 1.7 : .5, Math.max(.6, (times[0] ?? s.T) - (s.first ? 2.3 : 1.1)))); let d = { x: lerp(LEFT + 40, LEFT + Math.max(0, ...a.rows.map(r => r.width)) - 30, go), y: top + a.height + 62 - Math.abs(Math.sin(go * Math.PI * 4)) * 34 * (go < 1 ? 1 : 0), r: 34 }; times.forEach((t, i) => { d = mix(d, { x: 540, y: cy, r: size(i) }, pop(ramp(u, t - .22, .5))); }); return d; },
      under(u) {
        const g = out(ramp(u, s.first ? 1.7 : .25, .5)); if (g > 0 && times.length && u < times[0] + .2) { ctx.save(); ctx.setLineDash([26, 22]); ctx.lineDashOffset = -u * 40; disc(ctx, 540, cy, size(0) * g, null, GREY, 7); ctx.restore(); }
        const cut = ramp(u, (times[0] ?? 9e9) - .45, .35), lead = s.first ? 1.5 : .12;
        ctx.save(); ctx.globalAlpha *= lerp(1, .38, cut); write(ctx, a, { y: top, show: w => ramp(u, lead + w.at * .045, .22) }); ctx.restore();
        ctx.save(); ctx.strokeStyle = INK; ctx.lineWidth = 10; ctx.lineCap = 'round';
        a.rows.forEach((r, i) => { const k = ramp(cut, i / a.rows.length, 1 / a.rows.length); if (k > 0) { ctx.beginPath(); ctx.moveTo(LEFT - 8, top + (i + .52) * a.step); ctx.lineTo(LEFT - 8 + (r.width + 16) * k, top + (i + .52) * a.step); ctx.stroke(); } }); ctx.restore();
      },
      over(u) { to.forEach((w, i) => { const k = ramp(u, times[i] - .04, .2) * (1 - ramp(u, (times[i + 1] ?? 9e9) - .25, .15)); if (k > 0) centered(ctx, w, 540, cy, { size: 176, min: 60, lines: 3, width: size(i) * 1.62, weight: 900 }, WHITE, k); }); }
    };
  },
  swap(ctx, s) {
    const [a = 'A', b = 'B', note] = s.words, ta = s.when(a, 0, 3), tb = Math.max(ta + .3, s.when(b, 1, 3)), tn = note ? s.when(note, 2, 3) : 9e9, hop = .62, x = [286, 794], y = 800, h = 380;
    const leg = u => { if (u < tb - .3) return [0, 0, 0]; const n = (u - (tb - .3)) / hop, i = Math.floor(n); return [i % 2, 1 - i % 2, clamp((n - i) * 1.25)]; };
    return {
      hits: [[ta, 'tick'], ...Array.from({ length: Math.max(0, Math.floor((s.T - tb) / hop) + 1) }, (_, i) => [tb + i * hop, 'tick'])],
      dot(u) { const [p, q, k] = leg(u); return { x: lerp(x[p], x[q], inOut(k)), y: y - h / 2 - 78 - Math.sin(k * Math.PI) * 190, r: 58 }; },
      under(u) { const [p, q, k] = leg(u), on = u < ta ? -1 : k > .82 ? q : k < .12 ? p : -1; [a, b].forEach((w, i) => { const g = pop(ramp(u, i ? .18 : .08, .35)); if (g <= 0) return; const press = on === i ? 10 : 0; box(ctx, x[i] - 195 * g, y - h / 2 * g + press, 390 * g, h * g, 44, on === i ? INK : null, INK, 9); if (g > .8) centered(ctx, w, x[i], y + press, { size: 132, min: 48, width: 330, lines: 2, weight: 900 }, on === i ? WHITE : INK); }); if (note) { const n = layout(ctx, note, { size: 128, min: 64, lines: 2 }); write(ctx, n, { y: 1090, show: w => ramp(u, s.at(Math.max(0, s.text.indexOf(note)) + w.at) - .06, .2) }); } }
    };
  },
  chain(ctx, s) {
    const n = Math.max(2, s.words.length), times = s.words.map((w, i) => s.when(w, i, n)), done = times.at(-1) + .55, cx = 540, cy = 830, R = 322, node = n > 4 ? 100 : 124, angle = i => -Math.PI / 2 + i * Math.PI * 2 / n;
    return {
      hits: [...times.map(t => [t, 'tick']), [done + .3, 'thud']],
      dot(u) { const k = ramp(u, done + .3, .4), v = Math.max(0, u - done - .5), kick = Math.abs(Math.sin(v * 3.1)) * Math.exp(-(v % 1.01) * .6) * k; const dir = Math.floor(v / 1.013) * 2.2 - .6; return { x: cx + Math.cos(dir) * 96 * kick, y: cy + Math.sin(dir) * 96 * kick, r: 74 }; },
      under(u) {
        let arc = 0; times.forEach((t, i) => { const next = times[i + 1] ?? done + .3; arc += ramp(u, i === n - 1 ? done - .25 : t + .05, Math.max(.2, i === n - 1 ? .5 : next - t - .05)); });
        const turn = Math.max(0, u - done - .3) * .16;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(turn); ctx.strokeStyle = INK; ctx.lineWidth = 20; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, R, angle(0), angle(0) + arc * Math.PI * 2 / n + .001); if (u > times[0]) ctx.stroke(); ctx.restore();
        const ghost = out(ramp(u, .08, .4)); if (ghost > 0 && arc < n) { ctx.save(); ctx.globalAlpha *= .5 * ghost; disc(ctx, cx, cy, R, null, GREY, 6); for (let i = 0; i < n; i++) disc(ctx, cx + Math.cos(angle(i)) * R, cy + Math.sin(angle(i)) * R, node * .8, PAPER, GREY, 6); ctx.restore(); if (u > times[0]) { ctx.save(); ctx.strokeStyle = INK; ctx.lineWidth = 20; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, R, angle(0), angle(0) + arc * Math.PI * 2 / n); ctx.stroke(); for (let i = 0; i < n; i++) if (u < times[i] - .1) disc(ctx, cx + Math.cos(angle(i)) * R, cy + Math.sin(angle(i)) * R, node * .8, PAPER, GREY, 6); ctx.restore(); } }
        s.words.forEach((w, i) => { const k = pop(ramp(u, times[i] - .1, .35)), a = angle(i) + turn, px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R; if (k <= 0) return; disc(ctx, px, py, node * k + 14, PAPER); disc(ctx, px, py, node * k, INK); if (k > .7) centered(ctx, w, px, py, { size: 78, min: 34, width: node * 1.62, lines: 2 }, WHITE); });
      }
    };
  },
  list(ctx, s) {
    const n = s.words.length || 1, times = s.words.map((w, i) => s.when(w, i, n)), step = Math.min(236, 860 / n), top = 810 - step * n / 2, on = u => times.findLastIndex(t => u >= t - .08);
    return {
      hits: times.map(t => [t, 'tick']),
      dot(u) { const i = Math.max(0, on(u)), p = Math.max(0, i - 1), k = inOut(ramp(u, times[i] - .08, .28)); return { x: LEFT + 74, y: top + step * (lerp(p, i, i ? k : 1) + .5), r: 32 }; },
      under(u) { s.words.forEach((w, i) => { const g = out(ramp(u, .08 + i * .08, .3)) * (1 - ramp(u, times[i] - .1, .3)); if (g > 0) { ctx.save(); ctx.globalAlpha *= g; box(ctx, LEFT, top + i * step + 14, WIDE + 24, step - 28, 36, null, '#cfd1cc', 6); ctx.restore(); } const k = out(ramp(u, times[i] - .1, .32)), y = top + i * step, active = on(u) === i; if (k <= 0) return; box(ctx, LEFT - (1 - k) * 700, y + 14, WIDE + 24, step - 28, 36, active ? INK : null, active ? null : INK, 7); const b = layout(ctx, w, { size: 112, min: 50, width: WIDE - 170, lines: 1 }); ctx.save(); ctx.globalAlpha *= k; write(ctx, b, { x: LEFT + 138 - (1 - k) * 700, y: y + step / 2 - b.height / 2, color: active ? WHITE : INK }); ctx.restore(); }); }
    };
  },
  rise(ctx, s) {
    const n = s.words.length || 1, times = s.words.map((w, i) => s.when(w, i, n)), gap = 34, wide = (WIDE + 20 - gap * (n - 1)) / n, base = 1330, full = i => lerp(330, 860, n < 2 ? 1 : i / (n - 1)), x = i => LEFT + i * (wide + gap);
    const tall = (i, u) => full(i) * pop(ramp(u, times[i] - .1, .55)) * (1 + Math.max(0, u - times[i] - .45) * .012);
    return {
      hits: times.map(t => [t, 'thud']),
      dot(u) { const i = Math.max(0, times.findLastIndex(t => u >= t - .1)), p = Math.max(0, i - 1), k = inOut(ramp(u, times[i] - .1, .4)); return { x: lerp(x(p), x(i), i ? k : 1) + wide / 2, y: Math.min(lerp(base - tall(p, u), base - tall(i, u), i ? k : 1), base) - 64 - Math.sin(k * Math.PI) * (i ? 90 : 0), r: 50 }; },
      under(u) { ctx.fillStyle = INK; ctx.fillRect(LEFT, base, WIDE + 20, 9); s.words.forEach((w, i) => { const g = out(ramp(u, .08 + i * .08, .35)); if (g > 0 && u < times[i] + .3) { ctx.beginPath(); ctx.roundRect(x(i), base - full(i) * g, wide, full(i) * g, [26, 26, 0, 0]); ctx.strokeStyle = '#cfd1cc'; ctx.lineWidth = 6; ctx.stroke(); } const h = tall(i, u); if (h <= 1) return; ctx.beginPath(); ctx.roundRect(x(i), base - h, wide, h, [26, 26, 0, 0]); ctx.fillStyle = INK; ctx.fill(); if (h > 200) { const b = layout(ctx, w, { size: 84, min: 38, width: wide - 36, lines: spoken(w) <= 5 ? 1 : 4 }); ctx.save(); ctx.globalAlpha *= ramp(u, times[i] + .08, .2); write(ctx, b, { x: x(i) + wide / 2, y: base - h + 34, color: WHITE, align: 'center' }); ctx.restore(); } }); }
    };
  },
  reveal(ctx, s) {
    const words = s.words, front = words[0] || '', inner = words.slice(1, -1), hold = words.length > 1 ? words.at(-1) : '', n = inner.length + 1;
    const open = Math.max(.9, (inner.length ? s.when(inner[0], 1, n + 1) : s.T * .5) - .95), times = inner.map((w, i) => s.when(w, i + 1, n + 1)), tl = s.when(hold, n, n + 1), close = Math.max(tl + .35, s.T - 1.15);
    const X = 130, WD = 820, top = 620, HT = 640, lid = 132, y0 = 420, cols = inner.length > 3 ? 2 : 1, slot = Math.min(150, 420 / Math.max(1, Math.ceil(inner.length / cols)));
    return {
      hits: [[open, 'swoosh'], ...times.map(t => [t + .22, 'tick']), [close + .3, 'thud']],
      dot(u) { const k = inOut(ramp(u, open, .4)); let d = mix({ x: X + WD - 96, y: y0 + 96, r: 40 }, { x: X + WD - 96, y: 300 + lid / 2, r: 30 }, k); return mix(d, { x: 540, y: top + 14, r: 78 }, pop(ramp(u, close + .05, .42))); },
      under(u) {
        const k = inOut(ramp(u, open, .45)), c = out(ramp(u, close, .3));
        if (k > 0) {
          box(ctx, X, top, WD, HT, 40, INK);
          inner.forEach((w, i) => { const f = ramp(u, times[i] - .12, .34), r = Math.floor(i / cols), col = i % cols, wd = cols > 1 ? 340 : 560, x = cols > 1 ? X + 60 + col * 360 : 540 - wd / 2, yy = top + 70 + r * slot; if (f <= 0) return; ctx.save(); ctx.globalAlpha *= clamp(f * 2); const drop = f < 1 ? (1 - f * f) * -260 : -Math.abs(Math.sin((u - times[i] - .22) * 11)) * 22 * Math.exp(-(u - times[i] - .22) * 7); box(ctx, x, yy + drop, wd, slot - 26, 30, WHITE); centered(ctx, w, x + wd / 2, yy + drop + (slot - 26) / 2, { size: 78, min: 36, width: wd - 50, lines: 1 }, INK); ctx.restore(); });
          if (hold) centered(ctx, hold, 540, top + HT - 92, { size: 92, min: 44, width: WD - 90, lines: 1 }, WHITE, ramp(u, tl - .05, .25));
        }
        const y = lerp(lerp(y0, 300, k), top - lid + 26, c), h = lerp(top + HT - y0, lid, k), g = pop(ramp(u, .05, .35));
        box(ctx, X - 14 * k, y, WD + 28 * k, h, 40, WHITE, INK, 9);
        const b = layout(ctx, front, { size: 144, min: 70, width: WD - 90, lines: spoken(front) > 9 ? 2 : 1, weight: 900 }), small = lerp(1, Math.min(.36, lid * .78 / b.height), k);
        ctx.save(); ctx.globalAlpha *= g; ctx.translate(lerp(540, X + 30 + (b.rows[0]?.width || 0) * .18, k), y + h / 2); ctx.scale(small, small); write(ctx, b, { x: 0, y: -b.height / 2, align: 'center', show: w => ramp(u, .2 + w.at * .05, .2) }); ctx.restore();
      },
      over(u) { const k = ramp(u, close + .3, .15); if (k > 0) { ctx.save(); ctx.globalAlpha *= k; disc(ctx, 540, top + 2, 17, WHITE); box(ctx, 532, top + 4, 16, 44, 8, WHITE); ctx.restore(); } }
    };
  },
  button(ctx, s) {
    const label = s.words[0] || '', t = s.when(label, 1, 3), press = t + .55, y = 960, bars = [[620, 380], [500, 476], [560, 572]];
    const down = u => ramp(u, press, .09) - out(ramp(u, press + .14, .3));
    return {
      hits: [[press, 'thud']],
      dot: u => ({ x: 540, y: y + down(u) * 22, r: 268 * (1 - down(u) * .05) }),
      under(u) {
        bars.forEach(([w, by], i) => { const g = out(ramp(u, .1 + i * .1, .3)), k = inOut(ramp(u, press + .04 + i * .05, .36)); if (g > 0 && k < 1) box(ctx, 540 - w * g * (1 - k) / 2, lerp(by, y, k), w * g * (1 - k), 58, 29, null, INK, 8); });
        disc(ctx, 540, y, 330 * pop(ramp(u, .1, .4)), PAPER, INK, 16); const r = ramp(u, press, .6); if (r > 0 && r < 1) { ctx.save(); ctx.globalAlpha *= 1 - r; disc(ctx, 540, y, 330 + r * 110, null, RED, 14); ctx.restore(); }
      },
      over(u) { centered(ctx, label, 540, y + down(u) * 22, { size: 124, min: 50, width: 440, lines: 2, weight: 900 }, WHITE, ramp(u, .3, .25)); }
    };
  },
  versus(ctx, s) {
    const cut = w => { const m = (w || '').match(/^(.{1,6}?)[：:](.+)$/u); return m ? [m[1], m[2]] : ['', w || '']; }, [a, b] = [cut(s.words[0]), cut(s.words[1])];
    const ta = s.when(a[0] || a[1], 0, 2), tb = Math.max(ta + .8, s.when(b[0] || b[1], 1, 2)), mid = { x: 512, y: 760 }, low = { x: 940, y: 1320 };
    const up = k => ({ x: lerp(LEFT + 10, mid.x, k), y: 1180 - (1180 - mid.y) * out(k) }), fall = k => ({ x: lerp(mid.x, low.x, k), y: mid.y + (low.y - mid.y) * k ** 2.1 });
    const p1 = u => ramp(u, ta, Math.max(.6, tb - ta - .15)), p2 = u => inOut(ramp(u, tb + .1, Math.max(.8, s.T - tb - .9)));
    const line = (f, k, color) => { if (k <= 0) return; ctx.beginPath(); for (let i = 0; i <= 60; i++) { const p = f(k * i / 60); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); } ctx.strokeStyle = color; ctx.lineWidth = 20; ctx.lineCap = ctx.lineJoin = 'round'; ctx.stroke(); };
    const label = (pair, x, y, t, u, color, width) => { const k = ramp(u, t, .22); if (k <= 0) return; ctx.save(); ctx.globalAlpha *= k; type(ctx, 50, 700); ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(pair[0], x, y); ctx.restore(); const l = layout(ctx, pair[1], { size: 100, min: 50, width, lines: 3 }), i = Math.max(0, s.text.indexOf(pair[1])); write(ctx, l, { x, y: y + 44, color, show: w => ramp(u, s.at(i + w.at) - .06, .2) }); };
    return {
      hits: [[ta, 'tick'], [tb + .1, 'swoosh']],
      dot(u) { const p = p2(u) > 0 ? fall(p2(u)) : up(p1(u)); return { ...p, r: 46 }; },
      under(u) { ctx.fillStyle = GREY; ctx.fillRect(LEFT, 1344, WIDE, 6); line(up, p1(u), INK); line(fall, p2(u), RED); label(a, LEFT, 420, ta, u, INK, 410); label(b, 566, 420, tb, u, RED, 400); }
    };
  },
  fork(ctx, s) {
    const [a = '', b = ''] = s.words, ia = Math.max(0, s.text.indexOf(a)), ib = Math.max(0, s.text.indexOf(b)), ta = s.at(ia), tb = s.when(b, 1, 2), stamp = quoted(b).at(-1) || '', end = s.spokenEnd + .2;
    const A = layout(ctx, a, { size: 96, min: 60, lines: 2 }), B = layout(ctx, b, { size: 96, min: 60, lines: 2 }), cy = 722, belt = 1580, gap = 220, land = tb + .75;
    // 传送带匀速往左走，红点落上去以后跟着走，成为其中一个。
    const carry = u => 790 - (clamp(u, tb, end) - land) * Math.min(120, 460 / Math.max(.5, end - land)), label = { width: stamp.length > 3 ? 100 : 124, lines: 2 };
    return {
      caption: false, hits: [[ta, 'tick'], [tb - .15, 'swoosh'], [land, 'thud'], [end + .35, 'thud']],
      dot(u) { const k = ramp(u, tb + .1, .65), d = k <= 0 ? { x: 540, y: cy, r: 84 } : { x: lerp(540, carry(Math.max(u, land)), k), y: k < 1 ? lerp(cy, belt - 96, k * k) : belt - 96, r: 88 }; return mix(d, { x: 540, y: 960, r: 78 + Math.sin(Math.max(0, u - end - .6) * 4) * 4 }, inOut(ramp(u, end, .6))); },
      under(u) {
        const k = inOut(ramp(u, tb - .3, .5)), split = lerp(H + 10, 960, k);
        write(ctx, A, { y: 262, show: w => ramp(u, s.at(ia + w.at) - .06, .2) });
        // 四块零件围着红点，能拆开也能装回去。
        const away = lerp(10 + 62 * (.5 - .5 * Math.cos(Math.max(0, u - ta) * 2.1)), 8, ramp(u, end, .5)); ctx.save(); ctx.globalAlpha *= ramp(u, .3, .4);
        for (let i = 0; i < 4; i++) { const q = i * Math.PI / 2 + Math.PI / 4; ctx.beginPath(); ctx.arc(540 + Math.cos(q) * away, cy + Math.sin(q) * away, 122, q - Math.PI / 4 + .07, q + Math.PI / 4 - .07); ctx.strokeStyle = INK; ctx.lineWidth = 46; ctx.lineCap = 'butt'; ctx.stroke(); } ctx.restore();
        if (k <= 0) return;
        ctx.fillStyle = INK; ctx.fillRect(0, split, W, H - split); ctx.save(); ctx.beginPath(); ctx.rect(0, split, W, H); ctx.clip();
        write(ctx, B, { y: 1100, color: WHITE, show: w => ramp(u, s.at(ib + w.at) - .06, .2) });
        ctx.fillStyle = '#4a4e53'; ctx.fillRect(0, belt, W, 10);
        for (let i = -5; i < 7; i++) { const x = carry(u) + i * gap; if (x < -100 || x > W + 100 || (!i && u > tb + .35 && u < end + .1)) continue; disc(ctx, x, belt - 96, 84, null, '#7c8187', 7); if (stamp) centered(ctx, stamp, x, belt - 96, { ...label, size: 46, min: 24, weight: 700 }, '#a4a8ad'); } ctx.restore();
      },
      over(u) { const k = ramp(u, land + .02, .15) * (1 - ramp(u, end, .15)); if (stamp && k > 0) centered(ctx, stamp, carry(u), belt - 96, { ...label, size: 48, min: 26, weight: 800 }, WHITE, k); }
    };
  },
  photo(ctx, s) {
    const b = s.words[0] && layout(ctx, s.words.join('，'), { size: 108, min: 56, lines: 3, breaks: true });
    return {
      dark: () => true, dot: () => ({ x: LEFT + 14, y: 1140 - (b ? b.height : 0) - 40, r: b ? 18 : 0 }),
      under(u) {
        ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H); const img = s.image; if (!img) return;
        const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, z = Math.max(W / iw, H / ih) * (1.04 + .07 * clamp(u / Math.max(2, s.T))), side = (iw * z - W) / 2;
        ctx.drawImage(img, W / 2 - iw * z / 2 + side * .5 * (s.odd ? 1 : -1) * (1 - 2 * clamp(u / Math.max(2, s.T))) * .5, H / 2 - ih * z / 2, iw * z, ih * z);
        const g = ctx.createLinearGradient(0, 760, 0, H); g.addColorStop(0, '#0000'); g.addColorStop(.5, '#0009'); g.addColorStop(1, '#000c'); ctx.fillStyle = g; ctx.fillRect(0, 760, W, H - 760);
        const sky = ctx.createLinearGradient(0, 0, 0, 420); sky.addColorStop(0, '#0009'); sky.addColorStop(1, '#0000'); ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 420);
        if (b) write(ctx, b, { y: 1140 - b.height + 30, color: WHITE, show: () => ramp(u, .25, .3) });
      }
    };
  }
};
const mixColor = (u, t) => ramp(u, t, .3) > .5 ? WHITE : INK;

// 组合成一条片子：draw(ctx, 秒)。images: 素材编号 → 图片。
export function film(ctx, video, line, images = new Map(), { burn = true } = {}) {
  // 大字镜头隔一个换成深底，避免一路浅色。
  let turn = 0;
  const night = video.shots.map(x => x.scene === 'statement' && turn++ % 2 === 1);
  const poster = video.title?.trim() && layout(ctx, video.title, { size: 160, min: 84, width: 830, lines: 4, weight: 900 }), OPEN_DISC = { x: 540, y: 850, r: 500 };
  const shots = video.shots.map((shot, i) => {
    const { start, end, times, spokenEnd } = line.shots[i], T = end - start, at = k => (times[clamp(k, 0, times.length - 1)] ?? start) - start;
    const when = (word, k, n) => { const hit = word ? shot.text.indexOf(word) : -1; return hit >= 0 ? at(hit) : T * (k + .4) / (n + .6); };
    const photo = shot.scene === 'photo', name = photo && !images.has(shot.assetId) || !SCENE[shot.scene] || shot.words.length < (NEED[shot.scene] || 0) ? 'statement' : shot.scene;
    const s = { first: !i && !!poster, night: night[i], text: shot.text, words: name !== shot.scene ? [] : shot.words, T, at, when, spokenEnd: spokenEnd - start, get image() { return images.get(shot.assetId); }, odd: i % 2 };
    return { start, T, s, scene: SCENE[name](ctx, s), captions: captions(shot.text).map(c => ({ ...c, t: at(c.from) })) };
  });
  function draw(target, t) {
    const c = ctx, i = Math.max(0, shots.findLastIndex(x => t >= x.start)), now = shots[i], u = Math.max(0, t - now.start), before = shots[i - 1];
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.fillStyle = PAPER; c.fillRect(0, 0, W, H);
    const cover = now.scene.cover, leaving = before && u < (cover ? .5 : .24), k = before ? inOut(ramp(u, 0, cover || before.scene.cover ? .5 : .42)) : 1;
    const opening = poster && t < 1.75, dot = opening ? mix(OPEN_DISC, now.scene.dot(u), inOut(ramp(t, 1.15, .5))) : k < 1 ? fly(before.scene.dot(before.T), now.scene.dot(u), k, u) : now.scene.dot(u);
    const layer = (shot, name, time, alpha) => { if (!shot.scene[name] || alpha <= 0) return; c.save(); c.globalAlpha = alpha; shot.scene[name](time); c.restore(); };
    if (leaving && !before.scene.cover) layer(before, 'under', before.T, cover || now.s.night ? 1 : 1 - ramp(u, 0, .22));
    if (!cover && !(opening && t < 1.2)) layer(now, 'under', u, before && !before.scene.cover && !now.s.night ? ramp(u, .04, .2) : 1);
    disc(c, dot.x, dot.y, dot.r, RED);
    if (leaving) layer(before, 'over', before.T, 1 - ramp(u, 0, .08));
    if (!opening) layer(now, 'over', u, 1);
    else write(c, poster, { x: 540, y: 850 - poster.height / 2, color: WHITE, align: 'center', show: () => 1 - ramp(t, 1.12, .18) });
    if (poster && t > 1.7 && !cover && !(before?.scene.cover && u < .3)) { type(c, 34, 700); c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = now.scene.dark?.(u) ? '#fffc' : '#15171a99'; c.fillText(video.title, LEFT, 196, WIDE); }
    if (now.scene.caption === false || !burn) return;
    const n = now.captions.findLastIndex(x => u >= x.t - .05), cap = now.captions[n];
    if (!cap || u > now.s.spokenEnd + .3) return;
    c.save(); c.globalAlpha = n ? 1 : ramp(u, cap.t - .05, .12); type(c, 58, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = now.scene.dark?.(u) && !(opening && t < 1.2) ? WHITE : INK; c.fillText(cap.text, W / 2, CAPTION_Y, 940); c.restore();
  }
  return { draw, hits: shots.flatMap(x => (x.scene.hits || []).filter(([t]) => t < x.T).map(([t, kind]) => ({ t: x.start + Math.max(0, t), kind }))) };
}
// 封面。版式按 1080 宽的一栏来排，画布是别的比例时整栏居中（横版靠左的样子就靠左），横版和方形缩小一点。
// 竖版在主页会被裁成 3:4，所以字都放在中间那一块。用户自己分了行就照他的分。
export function cover(ctx, title, { width = W, height = H, look = 'disc', image = null } = {}) {
  if (look === 'photo' && !image) look = 'disc';
  const k = Math.min(1, height / 1340), left = look !== 'disc', color = look === 'paper' ? INK : WHITE;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = { red: RED, night: INK, photo: INK }[look] || PAPER; ctx.fillRect(0, 0, width, height);
  if (look === 'photo') {
    const z = Math.max(width / image.width, height / image.height), w = image.width * z, h = image.height * z; ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
    const g = ctx.createLinearGradient(0, height * .2, 0, height); g.addColorStop(0, '#15171a00'); g.addColorStop(.55, '#15171ab8'); g.addColorStop(1, '#15171ae6'); ctx.fillStyle = g; ctx.fillRect(0, 0, width, height);
  }
  ctx.setTransform(k, 0, 0, k, left && width > W ? 20 : width / 2 - 540 * k, height / 2 - 960 * k); if (look === 'disc') disc(ctx, 540, 960, 620, RED);
  const own = String(title).split('\n').map(x => x.trim()).filter(Boolean).slice(0, 5), fit = { size: left ? 176 : 188, min: 90, width: left ? 860 : 960, weight: 900 };
  let boxes = own.length > 1 ? own.map(x => layout(ctx, x, { ...fit, min: 48, lines: 1 })) : [layout(ctx, own[0] || '', { ...fit, lines: 4 })];
  if (boxes.length > 1) { const size = Math.min(...boxes.map(b => b.size)); boxes = own.map(x => layout(ctx, x, { ...fit, size, min: Math.min(48, size), lines: 1 })); }
  const tall = boxes.reduce((n, b) => n + b.height, 0); let y = look === 'photo' ? Math.min(960 + height / k / 2 - 110, 1600) - tall : 960 - tall / 2;
  for (const b of boxes) { write(ctx, b, left ? { y, color } : { x: 540, y, color, align: 'center' }); y += b.height; }
  const end = boxes.at(-1)?.rows.at(-1); if (left && end) disc(ctx, LEFT + end.width + 52, y - boxes.at(-1).step * .3, 30, look === 'red' ? WHITE : RED);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

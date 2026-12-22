'use strict';
// 文案 → 分镜 → 时间轴。全部是本地规则，画面文字只从原文里取，不替用户编内容。
const newId = () => globalThis.crypto.randomUUID();
const FPS = 30, WIDTH = 1080, HEIGHT = 1920, GAP = .34, TAIL = 1.6;

// 每种画面怎么用「画面文字」：一行一条。
const SCENES = {
  statement: { name: '大字', hint: '填要标红的词，不填就不标' },
  chapter: { name: '小标题', hint: '第一行是序号，后面是标题' },
  lead: { name: '引子', hint: '第一行是文字，第二行是后面有几点' },
  shift: { name: '从旧到新', hint: '第一行是旧说法，后面每行一个新说法' },
  swap: { name: '两边来回换', hint: '前两行是两个对象，第三行是补充' },
  chain: { name: '环环相扣', hint: '每行一个环节' },
  list: { name: '逐条列出', hint: '每行一条' },
  rise: { name: '往上涨', hint: '每行一条' },
  reveal: { name: '表面与里面', hint: '第一行是表面，最后一行是容器，中间是装进去的东西' },
  button: { name: '一键按下', hint: '填按钮上的字' },
  versus: { name: '短期与长期', hint: '两行，写成「短期：效率很高」' },
  fork: { name: '二选一', hint: '两行，每行一个选项' },
  photo: { name: '照片', hint: '填压在照片上的字，可不填' }
};

const strip = s => s.replace(/^[\s，,、；;：:。！？!?—…]+|[\s，,、；;：:。！？!?—…]+$/gu, '');
const quoted = s => [...s.matchAll(/[“「『"]([^”」』"]+)[”」』"]/gu)].map(m => m[1]);
// 朗读长度：汉字算一个音节，英文字母缩写逐个读，单词大约两个音节。
const syllables = token => /^\p{Script=Han}$/u.test(token) ? 1 : /^[A-Z]{1,5}$/.test(token) ? token.length : /^\d+$/.test(token) ? token.length * 1.2 : /^[\p{L}\d'’]+$/u.test(token) ? Math.max(1, token.length / 2.6) : 0;
const tokens = text => [...text.matchAll(/\p{Script=Han}|[A-Za-z]+(?:['’][A-Za-z]+)?|\d+|[\s\S]/gu)].map(m => ({ at: m.index, end: m.index + m[0].length, n: syllables(m[0]), text: m[0] }));
// 金额、时间里的逗号和冒号不是断句，先换成占位符，等长所以位置不变。
const shield = s => s.replace(/(?<=\d)[,:](?=\d)/g, c => c === ',' ? '\uE000' : '\uE001'), unshield = s => s.replace(/\uE000/g, ',').replace(/\uE001/g, ':');
const PICTURE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/gu;
const spoken = text => tokens(text).reduce((sum, t) => sum + t.n, 0);

// 前面的否定判断保护「看重」「会议」「成本」这类词，不被当成虚词切掉。
const HEAD = /^(?:(?!看[重点见清中好法]|会[客所员面议]|成[熟本品就长套]|能[耗量力源]|想[象法]|要[求点素]|在[意乎场]|把[握手]|将[来军]|做[法工]|这样|那样|才[能华]|都市)(?:其实|本质上|实际上|而且|甚至|乃至|并且|这|那|它|就|又|也|只|才|都|已经|慢慢|悄悄|普遍|真正|究竟|到底|看|是|在|想|要|会|能|把|将|做|变成|成为|成|了|一个|一种|一把|你的|我们的|人们的|满足于|不敢))+/u;
// 取一段话里最能上屏的几个字：有引号用引号里的，否则去掉虚词。
function gist(text, max = 14) {
  const inQuotes = quoted(text);
  if (inQuotes.length) return inQuotes[inQuotes.length - 1];
  const s = strip(text).replace(HEAD, '').replace(/的?问题$/u, '');
  if (spoken(s) <= max) return s || strip(text);
  const parts = s.split(/的(?=[^的]{2,}$)/u);
  return parts.length > 1 && spoken(parts.at(-1)) <= max ? parts.at(-1) : s;
}
// 「在阅读、整理、写作的每一步里」→ 阅读 / 整理 / 写作
function enumerate(clause) {
  if (!clause.includes('、')) return [];
  const raw = strip(clause).split(/、|和|及|与/u).map(strip).filter(Boolean);
  if (raw.length < 3) return [];
  // 最后一项常带着谓语，如「执行连成一条线」，只留前面的名词；分不开就不当列举。
  const most = Math.max(...raw.slice(1, -1).map(spoken)), last = raw.at(-1);
  if (spoken(last) > most + 1) {
    const noun = strip(last.replace(/(?:连成|连在|围成|组成|构成|形成|变成|合成|都|各|一起|同时|全部|一应|应有|朝|面向|[挡关放摆装留藏收塞搬带隔](?:在|进|到|给|去|住)).*$/u, ''));
    if (noun) raw[raw.length - 1] = noun;
    if (noun === last && spoken(last) >= most * 2 + 2 && !last.includes('的')) return [];
  }
  return raw.map((item, i) => {
    let s = item;
    if (i === 0) s = s.replace(/^.*(?:在|把|将|拿到|力推|推出|包括|包含|有|是|用|让|你的|我的|它的)(?=[^在把将]{2,}$)/u, '');
    if (i === raw.length - 1 && spoken(s) > 10) s = s.replace(/(?:沉淀|的|里|都|等|放|存|留).*$/u, '');
    return strip(s) || strip(item);
  });
}

const PAIRS = [
  ['fork', /(?:究竟|到底)?是(.+?)[，,]\s*还是(.+)/u, /究竟是|到底是|还是/u],
  ['shift', /(?:不再|不只是|不仅是|不仅仅是|并不是|不是|并非)(.+?)[，,]?\s*(?:而是|而变成|而成了|却是|就是)(.+)/u, /不再|不只是|不仅是|不仅仅是|并不是|不是|并非/u],
  ['reveal', /表面上?看?是?(.+?)[，,]\s*(?:但|其实|而)?(?:本质上|实际上|实质上|背地里|背后)(.+)/u, /表面/u],
  ['versus', /(短期|过去|以前|从前|眼前|白天)(.+?)[，,]\s*(?:但|而)?(长期|现在|如今|以后|夜里)(.+)/u, /短期|过去|以前|从前|眼前|白天/u],
  ['swap', /今天\S*?用?(.+?)[、，,]\s*明天(.+)/u, /今天/u]
];
function wordsFor(scene, m, text) {
  if (scene === 'fork') return [strip(m[1]), strip(m[2])];
  if (scene === 'shift') return [gist(m[1]), ...strip(m[2]).split(/[，,]/u).map(s => gist(s)).filter(Boolean)].slice(0, 4);
  if (scene === 'versus') return [m[1] + '：' + gist(m[2]), m[3] + '：' + gist(m[4])];
  if (scene === 'swap') { const [b, ...rest] = strip(m[2]).split(/[，,]/u); const bare = s => strip(s).replace(/^(?:用|换|去|选|买|试|到)+/u, ''); return [bare(m[1]), bare(b), ...rest.slice(0, 1).map(strip)]; }
  const inside = m[2], box = inside.match(/(?:在|进|到)(?:它的|你的|自己的)?([^，、]{2,8}?)(?:里|中|内)/u);
  return [gist(m[1]), ...enumerate(inside), box ? box[1] : gist(inside)];
}

// 一句话切成几个画面。先找成对的句式，再看列举，剩下的短句合并成大字。
const shotsOf = sentence => cut(shield(sentence)).map(s => ({ ...s, text: unshield(s.text), words: s.words.map(unshield) }));
function cut(sentence) {
  const clauses = sentence.match(/[^，,；;：:—]+(?:[，,；;：:]|—+|$)/gu) || [sentence], out = [];
  let loose = '';
  const push = (scene, text, words) => { out.push({ text, scene, words }); };
  const drop = () => { if (loose.trim()) push('statement', loose, quoted(loose)); loose = ''; };
  for (let i = 0; i < clauses.length;) {
    let hit = null;
    for (const [scene, rule, first] of PAIRS) {
      if (!first.test(clauses[i])) continue;
      for (let k = 1; k <= 4 && i + k <= clauses.length && !hit; k++) {
        const m = clauses.slice(i, i + k).join('').match(rule);
        if (m) hit = { scene, rule, k };
      }
      if (hit) break;
    }
    if (hit) {
      const next = () => clauses[i + hit.k];
      while (next() && (/^(?:甚至|乃至|并且?|还|更)/u.test(next()) || (hit.scene === 'swap' && spoken(next()) <= 8))) hit.k++;
      const text = clauses.slice(i, i + hit.k).join('');
      if (spoken(loose) > 5) drop();
      push(hit.scene, loose + text, wordsFor(hit.scene, text.match(hit.rule), text)); loose = '';
      i += hit.k; continue;
    }
    const items = enumerate(clauses[i]);
    if (items.length >= 3 && items.every(s => spoken(s) <= 12)) {
      if (spoken(loose) > 5) drop();
      const scene = /链路|流程|闭环|循环|离不开|环节/u.test(clauses[i]) ? 'chain' : items.filter(s => /高|增|涨|升|更多/u.test(s)).length >= 2 ? 'rise' : 'list';
      push(scene, loose + clauses[i], items.slice(0, 5)); loose = '';
    } else if (/一键|按钮|点一下/u.test(clauses[i])) {
      if (spoken(loose) > 5) drop();
      push('button', loose + clauses[i], [quoted(clauses[i]).find(q => /一键|按钮/u.test(q)) || clauses[i].match(/一键[\p{Script=Han}]{0,2}|按钮|点一下/u)[0]]); loose = '';
    } else {
      if (spoken(loose) && spoken(loose + clauses[i]) > 24) drop();
      loose += clauses[i];
    }
    i++;
  }
  drop();
  return out;
}

const sentences = paragraph => (paragraph.match(/(?:[^。！？!?.…]|\.(?!\s|$))+(?:[。！？!?…]+|\.(?=\s|$))?[”’"」』）)]*/gu) || []).map(s => s.trim())
  // 单独的表情或符号不能朗读，跟着前一句走，不丢掉。
  .reduce((list, s) => { if (spoken(s) || !list.length) list.push(s); else list[list.length - 1] += s; return list; }, []);

function buildShots(text) {
  const paragraphs = String(text ?? '').replace(/\r\n?/g, '\n').split(/\n+/).map(s => s.trim()).filter(Boolean)
    .reduce((list, p) => { if (spoken(p)) list.push(p); else if (list.length && PICTURE.test(p)) list[list.length - 1] += p; PICTURE.lastIndex = 0; return list; }, []).map(sentences);
  // 段首有一句不带逗号的短句，且至少两段如此，就当作分点标题。
  const isHead = p => p.length > 1 && spoken(p[0]) <= 24 && !/[，,：:；;]/u.test(p[0]);
  const heads = paragraphs.filter(isHead).length, chapters = heads >= 2;
  let n = 0;
  const shots = [];
  for (const p of paragraphs) { p.forEach((s, i) => {
    if (chapters && i === 0 && isHead(p)) shots.push({ text: s, scene: 'chapter', words: [String(++n), strip(s)] });
    else if (chapters && n === 0 && /[：:]$/u.test(s)) shots.push({ text: s, scene: 'lead', words: [strip(s), String(heads)] });
    else shots.push(...shotsOf(s));
  }); if (shots.length) shots.at(-1).stop = true; }
  return shots.map(s => ({ id: newId(), ...s, words: s.words.map(strip).filter(Boolean) }));
}
function createVideo(text, { title = '', voice = 'm1', speed = 1, music = true } = {}) {
  return { text, title, voice, speed, music, shots: buildShots(text) };
}

// 有照片时，开头和大字镜头改用照片，其余图形画面保留。
function usePhotos(shots, assetIds) {
  let n = 0;
  if (assetIds.length) shots.forEach((s, i) => { if (!i || s.scene === 'statement') Object.assign(s, { scene: 'photo', assetId: assetIds[n++ % assetIds.length], words: [] }); });
  return shots;
}

// 有句末标点才断开朗读；一句话分成几个画面时，仍然一口气读完。
// 太长的一句在分镜处换气，语音引擎一次读不了太长。
const BREATH = 150;
function runsOf(shots) {
  const runs = [];
  let open = null;
  shots.forEach((shot, i) => {
    if (!open) runs.push(open = { text: '', shots: [] });
    open.shots.push({ i, from: open.text.length });
    open.text += shot.text;
    if (shot.stop || spoken(open.text) > BREATH || /[。！？!?.…：:][”’"」』）)]*\s*$/u.test(shot.text.replace(PICTURE, ''))) open = null;
  });
  return runs;
}

// 把每个字对到录音里的时间。先用标点处的停顿定位，中间按音节数均分。
function align(text, { duration, start = 0, end = duration, pauses = [] }) {
  const list = tokens(shield(text)), total = spoken(text) || 1, times = new Array(text.length + 1).fill(end);
  const anchors = [{ n: 0, out: start, back: start }], marks = [];
  let sum = 0;
  for (const t of list) {
    // 没有停顿也常见，尤其是顿号，所以允许标点对不上任何停顿。
    if (!t.n && sum && sum < total && /[，,、；;：:。！？!?—…“]/u.test(t.text) && marks.at(-1)?.n !== sum) marks.push({ n: sum, weight: /[、“]/u.test(t.text) ? .5 : 1 });
    sum += t.n;
  }
  // 去掉停顿后的发声时间与音节数大致成正比，据此给标点和停顿配对，整句一起取最优。
  let silent = 0;
  const gaps = pauses.filter(p => p.start > start && p.end < end).map(p => { const g = { ...p, at: p.start - start - silent, long: Math.min(.5, p.end - p.start) }; silent += p.end - p.start; return g; });
  const rate = Math.max(.01, (end - start - silent) / total), wide = gaps.length;
  // 每格是「第 i 个标点配第 j 个停顿」的最好得分。用定长数组存，长句也不会卡界面。
  const score = new Float64Array(marks.length * wide), drift = new Float64Array(score.length), prev = new Int32Array(score.length);
  let top = -1, high = 0;
  marks.forEach((m, i) => gaps.forEach((g, j) => {
    const cell = i * wide + j, off = drift[cell] = m.n * rate - g.at, own = m.weight * .25 + g.long * 4.5 - Math.abs(off) * .25;
    let best = own - Math.abs(off) * 1.1, from = -1;
    for (let row = 0; row < cell - j; row += wide) for (let c = row; c < row + j; c++) { const n = score[c] + own - Math.abs(off - drift[c]) * 1.1; if (n > best) { best = n; from = c; } }
    score[cell] = best; prev[cell] = from;
    const last = best - Math.abs((total - m.n) * rate - (end - start - silent - g.at)) * .8;
    if (last > high) { high = last; top = cell; }
  }));
  const chain = []; for (let c = top; c >= 0; c = prev[c]) chain.unshift({ n: marks[Math.floor(c / wide)].n, out: gaps[c % wide].start, back: gaps[c % wide].end });
  anchors.push(...chain);
  anchors.push({ n: total, out: end, back: end });
  let k = 0; sum = 0;
  for (const t of list) {
    while (k < anchors.length - 2 && sum >= anchors[k + 1].n) k++;
    const a = anchors[k], b = anchors[k + 1], at = n => a.back + (b.out - a.back) * Math.min(1, (n - a.n) / Math.max(.001, b.n - a.n));
    for (let i = t.at; i < t.end; i++) times[i] = at(sum + t.n * (i - t.at) / (t.end - t.at));
    sum += t.n;
  }
  return times;
}

// 有逐词时间戳时直接用：两边的字按最长公共部分对上，没对上的（如数字读法不同）在前后之间按音节均分。
function alignWords(text, words, { start, end }) {
  // 时间超出录音、前后倒着走或只盖住一小半，说明这份时间不可信，改用停顿推算。
  if (words.some((w, i) => w.start > end + .3 || w.end > end + .8 || (i && w.start < words[i - 1].start - .05)) || !(words.at(-1)?.end > start + (end - start) * .6)) return null;
  const fit = t => Math.min(end, Math.max(start, t));
  const a = [...text.matchAll(/[\p{L}\p{N}]/gu)].map(m => ({ i: m.index, c: m[0].toLowerCase() }));
  const b = words.flatMap(w => { const cs = [...w.text].filter(c => /[\p{L}\p{N}]/u.test(c)); return cs.map((c, k) => ({ c: c.toLowerCase(), t: fit(w.start + (w.end - w.start) * k / cs.length), z: fit(w.start + (w.end - w.start) * (k + 1) / cs.length) })); });
  if (!a.length || !b.length || a.length * b.length > 4e6) return null;
  const wide = b.length + 1, best = new Uint16Array((a.length + 1) * wide);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i * wide + j] = a[i].c === b[j].c ? best[(i + 1) * wide + j + 1] + 1 : Math.max(best[(i + 1) * wide + j], best[i * wide + j + 1]);
  if (best[0] < a.length * .6) return null;
  const hit = new Map(); for (let i = 0, j = 0; i < a.length && j < b.length;) { if (a[i].c === b[j].c) { hit.set(a[i].i, b[j]); i++; j++; } else if (best[(i + 1) * wide + j] >= best[i * wide + j + 1]) i++; else j++; }
  const times = new Array(text.length + 1).fill(end), list = tokens(text); let before = start;
  for (let k = 0; k < list.length;) {
    const got = hit.get(list[k].at);
    if (got) { for (let i = list[k].at; i < list[k].end; i++) { const h = hit.get(i); if (h) before = Math.max(before, h.t); times[i] = before; if (h) before = Math.max(before, h.z); } k++; continue; }
    let n = k, sum = 0; while (n < list.length && !hit.get(list[n].at)) sum += list[n++].n;
    const until = Math.max(before, n < list.length ? hit.get(list[n].at).t : end), from = before; let done = 0;
    for (; k < n; k++) { const t = list[k]; for (let i = t.at; i < t.end; i++) times[i] = sum ? from + (until - from) * (done + t.n * (i - t.at) / (t.end - t.at)) / sum : from; done += t.n; }
    before = until;
  }
  return times;
}
// MiniMax 的计费字符：汉字算 2 个，其余算 1 个。
const billed = text => [...text].reduce((n, c) => n + (/\p{Script=Han}/u.test(c) ? 2 : 1), 0);

// 在两个词之间断行有多难看，数值越大越不该断。字幕和画面大字共用。
const LINK = /^(?:和|在|把|是|还|被|而|就|让|也|都|从|向|用|替|它|你|我|人|的|了|又|很|不|只|会|要|能|给|用完)$/u;
// 系统分词会把这些词切开，补成整词。
const WHOLE = /流水线|上下文|智能体|工作流|订阅费|代理人|主导权|判断力|必要时|全链路|长期记忆|好不好用/gu;
function wordsOf(text) {
  const inside = [...text.matchAll(WHOLE)].map(m => [m.index, m.index + m[0].length]), out = [];
  for (const { segment, index } of new Intl.Segmenter('zh', { granularity: 'word' }).segment(text)) {
    let from = index;
    for (const cut of inside.flat().filter(n => n > index && n < index + segment.length)) { out.push({ at: from, text: text.slice(from, cut) }); from = cut; }
    out.push({ at: from, text: text.slice(from, index + segment.length) });
  }
  return out.reduce((list, w) => { const last = list.at(-1); if (last && inside.some(([a, b]) => w.at > a && w.at < b)) last.text += w.text; else list.push({ ...w }); return list; }, []);
}
function breakCost(before, next) {
  let cost = 0;
  if (/[“「『（《]$/u.test(before) || /^[”」』）》、，。]/u.test(next)) cost += 50;
  if (/^(?:的|了|吗|呢|吧|们|于|着|过|[里上中个地得时后前内](?=$|[，,。]))/u.test(next)) cost += 20;
  if (/^[“「『（《]/u.test(next)) cost -= 6;
  if (spoken(next) === 1 && !LINK.test(strip(next))) cost += 2;
  if (spoken(before) === 1 && !LINK.test(strip(before)) && !/[，,、；;：:”」]$/u.test(before)) cost += 6;
  if (/^(?:和|在|把|被|而|却|还是|但|以及|是|从|让|替|应该|正在)$/u.test(next)) cost -= 2;
  if (/[、的了”」]$/u.test(before)) cost -= 2;
  if (/[，,；;：:]$/u.test(before)) cost -= 8;
  if (/^(?:和|一|不|很|可|再|个|是|在|把|不敢|一个|最|更|让|替)$/u.test(before)) cost += 6;
  return cost;
}

// 字幕按意群切成一行，去掉行尾标点，字不改。太长的分句挑最顺的地方断开。
function captions(text, max = 14) {
  const out = [];
  const add = (from, to) => { const raw = text.slice(from, to), clean = raw.replace(/^[\s，,、；;：:。—…]+|[\s，,、；;：:。—…]+$/gu, ''); if (!clean) return; if (!spoken(clean) && out.length) { out.at(-1).text += clean; out.at(-1).to = to; } else out.push({ from: from + raw.indexOf(clean), to, text: clean }); };
  const split = (from, to) => {
    const part = text.slice(from, to), total = spoken(part);
    if (total <= max) return add(from, to);
    const lines = Math.ceil(total / max), segments = wordsOf(part);
    let best = null, n = 0;
    segments.forEach((seg, i) => {
      const before = segments[i - 1]?.text || '';
      if (i && n <= max && total - n <= max * (lines - 1)) {
        const head = part.slice(0, seg.at), inside = (head.match(/[“「『]/gu) || []).length > (head.match(/[”」』]/gu) || []).length;
        const cost = Math.abs(n - total / lines) * .55 + breakCost(before, seg.text) + (inside ? 8 : 0);
        if (!best || cost < best.cost) best = { cost, at: from + seg.at };
      }
      n += spoken(seg.text);
    });
    if (!best) return add(from, to);
    split(from, best.at); split(best.at, to);
  };
  let from = 0;
  for (const m of shield(text).matchAll(/[，,；;：:。！？!?…]+[”’"」』）)]*|—+/gu)) { split(from, m.index + m[0].length); from = m.index + m[0].length; }
  if (from < text.length) split(from, text.length);
  return out;
}

// clips[i] 是第 i 段朗读：{duration, start, end, pauses}。返回每个镜头的起止和逐字时间。
function timeline(shots, clips) {
  const runs = runsOf(shots), out = [];
  let clock = .25;
  const audio = runs.map((run, r) => {
    const clip = clips[r], times = (clip.words && alignWords(run.text, clip.words, clip)) || align(run.text, clip), at = clock - clip.start, begin = clock;
    run.shots.forEach(({ i, from }, k) => {
      const next = run.shots[k + 1], to = next ? next.from : run.text.length;
      const lead = Math.max(0, run.text.slice(from).search(/[\p{L}\p{N}]/u));
      out[i] = { start: k ? at + times[from + lead] - .06 : begin, times: Array.from(times.slice(from, to), t => at + t), spokenEnd: at + (next ? times[to] : clip.end) };
    });
    // 小标题和刚揭晓的结论多停一拍，让人看清。
    clock = at + clip.end + GAP + ({ chapter: .2, shift: .45, reveal: .35 }[shots[run.shots.at(-1).i].scene] || 0);
    return { at, run: r };
  });
  out.forEach((s, i) => { s.start = i ? s.start - (shots[i].text && out[i - 1].spokenEnd < s.start ? Math.min(.18, (s.start - out[i - 1].spokenEnd) / 2) : 0) : 0; });
  const duration = clock - GAP + TAIL;
  out.forEach((s, i) => { s.end = out[i + 1]?.start ?? duration; });
  return { shots: out, audio, duration };
}
// 小标题：第一行够短才当序号，其余几行拼成标题。画面和核对共用。
const heading = words => { const no = /^[\p{L}\d]{1,2}$/u.test(words[0] || '') ? words[0] : ''; return { no, title: words.slice(no ? 1 : 0).join('') }; };
// 发布用的文案。旁白没动过就用原文，动过就以旁白为准，免得删掉的话又出现在文案里。
function script(video) {
  const all = shots => shots.map(s => s.text).join('');
  return video.text && all(video.shots) === all(buildShots(video.text)) ? video.text : runsOf(video.shots).map(r => r.text.trim()).filter(Boolean).join('\n');
}
// 批量粘贴的文案：用单独一行的 --- 隔开；第一行像标题就当片名。
function splitScripts(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').split(/^\s*(?:-{3,}|={3,}|—{2,}|\*{3,})\s*$/mu).map(part => {
    const lines = part.trim().split('\n'), first = lines[0].replace(/^#+\s*/, '').trim(), rest = lines.slice(1).join('\n').trim();
    const head = rest && spoken(first) && spoken(first) <= 26 && !/[。，,；;：:]$/u.test(first);
    return head ? { title: first, body: rest } : { title: '', body: part.trim() };
  }).filter(s => spoken(s.body));
}
function srt(shots, line) {
  const p = (n, w = 2) => String(Math.floor(n)).padStart(w, '0'), clock = t => `${p(t / 3600)}:${p(t / 60 % 60)}:${p(t % 60)},${p(t * 1000 % 1000, 3)}`;
  const rows = shots.flatMap((shot, i) => captions(shot.text).map(c => ({ text: c.text, start: line.shots[i].times[c.from], i })));
  return rows.map((r, n) => { const next = rows[n + 1], end = Math.min(next?.start ?? Infinity, r.i === next?.i ? Infinity : line.shots[r.i].spokenEnd + .15); return `${n + 1}\n${clock(r.start)} --> ${clock(end)}\n${r.text}\n`; }).join('\n');
}

// 朗读前的整理：长引文前留个停顿，破折号当逗号读。只影响声音，不改字幕。
const readable = text => text.replace(PICTURE, '').replace(/(?<=[\p{L}\p{N}])[“「『](?=[^”」』]{6,}[”」』])/gu, '，').replace(/[“”「」『』]/gu, '').replace(/—+/gu, '，').trim();

// 找出一段录音里的起止和停顿。
function listen(samples, rate) {
  const hop = Math.round(rate / 100), level = [];
  for (let i = 0; i + hop <= samples.length; i += hop) { let sum = 0; for (let j = i; j < i + hop; j++) sum += samples[j] * samples[j]; level.push(Math.sqrt(sum / hop)); }
  const loud = [...level].sort((a, b) => a - b)[Math.floor(level.length * .9)] || 0, quiet = Math.max(loud * .045, .0015);
  const voiced = level.map(v => v > quiet); if (!voiced.includes(true)) return null; const first = Math.max(0, voiced.indexOf(true)), last = Math.max(first, voiced.lastIndexOf(true));
  const pauses = [];
  for (let i = first; i <= last; i++) if (!voiced[i]) { let j = i; while (j < last && !voiced[j]) j++; if (j - i >= 7) pauses.push({ start: i / 100, end: j / 100 }); i = j; }
  return { duration: samples.length / rate, start: first / 100, end: (last + 1) / 100, pauses };
}

module.exports = { alignWords, billed, heading, script, splitScripts, breakCost, wordsOf, usePhotos, readable, listen, quoted, FPS, WIDTH, HEIGHT, SCENES, buildShots, createVideo, runsOf, align, captions, timeline, srt, spoken, strip, gist, enumerate };

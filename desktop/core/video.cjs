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

// 稿子里常带 Markdown 排版符号，不能念出来，也不该出现在画面上。--- 和小标题表示换了一节，朗读时多停一会儿。
const RULE = /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,}|={3,}|—{2,})\s*$/u, HEAD_LINE = /^\s{0,3}#{1,6}\s+/;
const tidyLine = line => line.replace(HEAD_LINE, '').replace(/^\s*(?:>\s?)+/, '').replace(/^\s*[-*+]\s+(?=\S)/, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)\s]*\)/g, '$1').replace(/(\*\*|__|~~|`)(?=\S)(.+?)\1/g, '$2').replace(/"([^"\n]+)"/g, '“$1”');
// 第一行写成「# 标题」时当作片名，不再念一遍。
function topTitle(text) { const lines = String(text ?? '').replace(/\r\n?/g, '\n').trim().split('\n'), title = HEAD_LINE.test(lines[0]) && spoken(lines.slice(1).join('')) ? tidyLine(lines[0]).trim() : ''; return { title, rest: title ? lines.slice(1).join('\n') : lines.join('\n') }; }
const tidy = text => topTitle(text).rest.split('\n').filter(l => !RULE.test(l)).map(tidyLine).join('\n').replace(/\n{3,}/g, '\n\n').trim();

function buildShots(text) {
  const parts = new Set(), lines = topTitle(text).rest.split('\n').flatMap(l => RULE.test(l) ? [null] : HEAD_LINE.test(l) ? [null, tidyLine(l)] : [tidyLine(l)]).map(l => l && l.trim()).filter(l => l !== '');
  const kept = []; for (const l of lines) if (l === null) { if (kept.length) parts.add(kept.length - 1); } else if (spoken(l)) kept.push(l); else if (kept.length && PICTURE.test(l)) kept[kept.length - 1] += l;
  PICTURE.lastIndex = 0;
  const paragraphs = kept
    .map(sentences);
  // 段首有一句不带逗号的短句，且至少两段如此，就当作分点标题。
  const isHead = p => p.length > 1 && spoken(p[0]) <= 24 && !/[，,：:；;]/u.test(p[0]);
  const heads = paragraphs.filter(isHead).length, chapters = heads >= 2;
  let n = 0;
  const shots = [];
  for (const [k, p] of paragraphs.entries()) { p.forEach((s, i) => {
    if (chapters && i === 0 && isHead(p)) shots.push({ text: s, scene: 'chapter', words: [String(++n), strip(s)] });
    else if (chapters && n === 0 && /[：:]$/u.test(s)) shots.push({ text: s, scene: 'lead', words: [strip(s), String(heads)] });
    else shots.push(...shotsOf(s));
  }); if (shots.length) { shots.at(-1).stop = true; if (parts.has(k) && k < paragraphs.length - 1) shots.at(-1).part = true; } }
  return shots.map(s => ({ id: newId(), ...s, words: s.words.map(strip).filter(Boolean) }));
}
// 讲述方式：一套参数，用户可以在设置里改、也可以自己加。line、stop、part 是句子、段落、换节之间听到的停顿秒数。
// 选用时把参数抄进作品，之后改设置不影响做好的片子。早先做的片子没有 flow，仍按原来的方式配。
const PACES = {
  calm: { name: '沉下来讲', hint: '慢，停顿长，适合观点和感悟', speed: .92, line: .55, stop: .95, part: 1.55, mood: 'calm', pitch: 0, level: 1 },
  talk: { name: '自然讲解', hint: '不急不慢，适合评论和知识', speed: .95, line: .5, stop: .85, part: 1.4, mood: '', pitch: 0, level: 1 },
  brisk: { name: '明快', hint: '节奏紧，适合资讯和清单', speed: 1.1, line: .45, stop: .7, part: 1.05, mood: '', pitch: 0, level: 1 }
};
const MOODS = { calm: '平静', happy: '高兴', sad: '低沉', angry: '严厉', surprised: '惊讶', fluent: '生动' };
// 设置里存的讲述方式先过一遍：超出范围的收回来，缺的补默认，内置的几种始终都在。
function cleanStyles(list) {
  const out = {}, num = (x, min, max, or, by) => { const n = typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : or; return Math.round(n * by) / by; };
  for (const id of Object.keys(PACES)) out[id] = { id, ...PACES[id] };
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || typeof x.id !== 'string' || !(Object.hasOwn(PACES, x.id) || /^my-[a-z0-9]{1,20}$/.test(x.id)) || (!out[x.id] && Object.keys(out).length >= 20)) continue;
    const base = PACES[x.id] || PACES.talk;
    out[x.id] = { id: x.id, name: (typeof x.name === 'string' && x.name.trim().slice(0, 12)) || base.name, hint: PACES[x.id]?.hint || '', speed: num(x.speed, .7, 1.3, base.speed, 100), line: num(x.line, .2, 1.5, base.line, 100), stop: num(x.stop, .2, 3, base.stop, 100), part: num(x.part, .2, 4, base.part, 100), mood: x.mood === '' || Object.hasOwn(MOODS, x.mood) ? x.mood : base.mood, pitch: num(x.pitch, -6, 6, 0, 1), level: num(x.level, 0, 2, 1, 10) };
  }
  return Object.values(out);
}
const styleFor = s => ({ pace: s.id, speed: s.speed, flow: 1, mood: s.mood, pitch: s.pitch, level: s.level, gaps: { line: s.line, stop: s.stop, part: s.part } });
// 作品现在用的是哪一种；参数和设置里对不上就是 own，早先的片子是空。
function paceOf(video, styles = Object.fromEntries(cleanStyles().map(s => [s.id, s]))) {
  if (!video.flow) return '';
  const same = s => s && s.speed === video.speed && s.mood === (video.mood || '') && s.pitch === (video.pitch || 0) && s.level === (video.level ?? 1) && !!video.gaps && ['line', 'stop', 'part'].every(k => s[k] === video.gaps[k]);
  return same(styles[video.pace]) ? video.pace : Object.keys(styles).find(k => same(styles[k])) || 'own';
}
function createVideo(text, { title = '', voice = 'm1', speed = 1, music = true, flow, mood, pace, pitch, level, gaps } = {}) {
  return { text, title: title || topTitle(text).title.slice(0, 40), voice, speed, music, ...(flow && { flow, mood: mood || '', ...(gaps && { pace, pitch: pitch || 0, level: level ?? 1, gaps }) }), shots: buildShots(text) };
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
const ENDS = /[。！？!?.…：:][”’"」』）)]*\s*$/u;
const asVideo = x => Array.isArray(x) ? { shots: x } : x, cloud = video => String(video.voice || '').startsWith('mm:');
// 旁白里的「｜」表示停一下。存的时候和文字分开，字幕、核对和发布文案里都不会出现。
const REST = .4;
const rawOf = shot => { let out = '', from = 0; for (const at of shot.rests || []) { out += shot.text.slice(from, at) + '｜'; from = at; } return out + shot.text.slice(from); };
function setRaw(shot, raw) { let text = ''; const rests = []; for (const c of raw) if (c === '｜') rests.push(text.length); else text += c; shot.text = text; if (rests.length) shot.rests = rests; else delete shot.rests; return shot; }
const tail = shot => (shot.rests || []).filter(at => !spoken(shot.text.slice(at))).length * REST;
// 这个镜头念完之后多停几秒：换节最长，换段其次，句子之间最短。手动定过的以手动为准。
const breakOf = s => s.part ? 'part' : s.stop ? 'stop' : ENDS.test(s.text.replace(PICTURE, '')) ? 'line' : '';
function restAfter({ shots, flow, gaps }, i) {
  const s = shots[i], kind = breakOf(s); if (typeof s.hold === 'number') return s.hold + tail(s);
  if (gaps) return (kind ? gaps[kind] - .3 : 0) + tail(s);
  const base = { part: 1.1, stop: .55, line: .2 }[kind] || 0;
  return (base ? (base + ({ chapter: .15, shift: .25, reveal: .2 }[s.scene] || 0)) * (flow || 1) : 0) + tail(s);
}
// say 是真正送去朗读的内容：文字和停顿秒数交替排列。开头结尾不留停顿，停顿两边都要有能念的字。
function saying(list) {
  const out = [];
  for (const x of list) {
    if (typeof x === 'number') { if (x > 0 && out.length) { if (typeof out.at(-1) === 'number') out[out.length - 1] += x; else out.push(x); } }
    else if (!spoken(x)) { if (typeof out.at(-1) === 'string') out[out.length - 1] += x; else if (out.length) out[out.length - 2] += x; }
    else if (typeof out.at(-1) === 'string') out[out.length - 1] += x; else out.push(x);
  }
  if (typeof out.at(-1) === 'number') out.pop();
  return out.map(x => typeof x === 'number' ? Math.round(Math.min(10, x) * 100) / 100 : x).filter(x => typeof x === 'string' || x >= .05);
}
function pieces(shot) { const out = []; let from = 0; for (const at of shot.rests || []) { out.push(shot.text.slice(from, at), REST); from = at; } return [...out, shot.text.slice(from)]; }
// MiniMax 能连着念几段，语气才接得上：短段并到一起，换节、换语气时才断开。本机语音没有逐词时间，仍一句一句念。
function runsOf(source) {
  const video = asVideo(source), { shots, flow } = video, whole = !!flow && cloud(video), moodOf = s => cloud(video) ? s.mood ?? video.mood ?? '' : '', runs = [];
  let open = null;
  shots.forEach((shot, i) => {
    if (open && open.mood !== moodOf(shot)) open = null;
    if (!open) runs.push(open = { text: '', shots: [], say: [], mood: moodOf(shot), take: '' });
    open.shots.push({ i, from: open.text.length }); open.text += shot.text; open.say.push(...pieces(shot)); if (shot.take) open.take += `${open.shots.length}:${shot.take} `;
    const n = spoken(open.text), end = ENDS.test(shot.text.replace(PICTURE, ''));
    if (whole ? shot.part || (shot.stop && n >= 60) || (end && n >= 120) || n > 200 : shot.stop || n > BREATH || end) open = null;
  });
  for (const r of runs) { r.say = saying(r.say); if (flow) r.say = r.say.map(x => typeof x === 'string' ? x.replace(/["*`~]|^[#>\s]+/g, '').replace(/\s*[=＝]\s*/g, '等于') : x); }
  return runs;
}
// 发给 MiniMax 的样子。文案里自带的括号和停顿标记当普通文字，只有「｜」换成的停顿才是指令。
const wire = say => say.map(x => typeof x === 'number' ? `<#${x}#>` : readable(x).replace(/<#[^#]*#>/g, '，').replace(/\(/g, '（').replace(/\)/g, '）')).join('');
// 还没配音时按语速估算时长。
const guess = (run, speed) => { const duration = spoken(run.text) / (4.7 * speed) + .3 + run.say.reduce((n, x) => n + (typeof x === 'number' ? x : 0), 0); return { duration, start: 0, end: duration, pauses: [], rough: true }; };
// 配好之后量一量：整片每秒几个字，哪几个镜头念得太赶。
function measure(source, line) {
  const { shots } = asVideo(source), fast = []; let n = 0, time = 0;
  line.shots.forEach((l, i) => { const k = spoken(shots[i].text); if (!k) return; const first = shots[i].text.search(/[\p{L}\p{N}]/u), long = l.spokenEnd - l.times[Math.max(0, first)]; n += k; if (k >= 6 && k / Math.max(.1, long) > 7) fast.push(i + 1); });
  for (const s of line.shots) time += s.end - s.start;
  return { pace: n / Math.max(1, time - TAIL), fast };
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
// 配音服务给的字词时间常比录音早 0.2 到 0.6 秒，停顿也算进了后一个字。
// 标点处以录音里真正安静的那一段为准，中间的字按比例挪过去。
function settle(words, { start, end, pauses = [] }) {
  const heard = w => /[\p{L}\p{N}]/u.test(w.text), said = words.filter(heard); if (!said.length) return words;
  const still = pauses.reduce((out, p) => { const last = out.at(-1); if (last && p.start - last.end < .04) last.end = p.end; else out.push({ ...p }); return out; }, []).filter(p => p.end - p.start >= .12 && p.start > start && p.end < end);
  const head = w => Math.max(w.start, w.end - .2 * [...w.text].length), marks = [[head(said[0]), start]]; let used = 0;
  words.forEach((w, i) => {
    if (heard(w) || !i || !heard(words[i - 1])) return;
    const next = words.slice(i).find(heard); if (!next) return;
    const e = words[i - 1].end, fit = p => p.end - p.start - Math.abs(p.start - e - .2);
    const hit = still.filter(p => p.start >= used && p.start > e - .12 && p.start < e + .6).sort((a, b) => fit(b) - fit(a))[0];
    if (hit) { used = hit.end; marks.push([e, hit.start], [Math.max(e, head(next)), hit.end]); }
  });
  marks.push([said.at(-1).end, end]);
  const line = marks.filter((m, i) => !i || (m[0] >= marks[i - 1][0] && m[1] >= marks[i - 1][1]));
  const put = (t, late) => { let k = 0; while (k < line.length - 2 && (late ? t >= line[k + 1][0] : t > line[k + 1][0])) k++; const [a, b] = [line[k], line[k + 1]]; return b[0] - a[0] < .001 ? (late ? b[1] : a[1]) : a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))); };
  return words.map(w => heard(w) ? { ...w, start: put(head(w), true), end: put(w.end, false) } : w).map((w, i, all) => heard(w) ? w : { ...w, start: all[i - 1]?.end ?? start, end: all[i - 1]?.end ?? start });
}
function alignWords(text, given, clip) {
  const { start, end } = clip;
  // 时间超出录音、前后倒着走或只盖住一小半，说明这份时间不可信，改用停顿推算。
  if (given.some((w, i) => w.start > end + .3 || w.end > end + .8 || (i && w.start < given[i - 1].start - .05)) || !(given.at(-1)?.end > start + (end - start) * .6)) return null;
  const words = settle(given, clip);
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
function timeline(source, clips) {
  const video = asVideo(source), { shots, flow, gaps } = video, runs = runsOf(video), out = [];
  let clock = .25, gap = GAP;
  const audio = runs.flatMap((run, r) => {
    const clip = clips[r], times = (clip.words && alignWords(run.text, clip.words, clip)) || align(run.text, clip), at = clock - clip.start, begin = clock;
    const edges = run.shots.map(({ from }) => from + Math.max(0, run.text.slice(from).search(/[\p{L}\p{N}]/u)));
    // 段内的停顿在本机拉长或缩短，不用重新配音。只动两句之间本来就安静的地方。
    const cuts = [], quiet = [];
    run.shots.slice(0, -1).forEach(({ i }, k) => {
      const fixed = typeof shots[i].hold === 'number', rest = restAfter(video, i); if (!fixed && !(flow && (rest || (gaps && breakOf(shots[i]))))) return;
      const t = times[edges[k + 1]], said = [...run.text.slice(0, run.shots[k + 1].from).matchAll(/[\p{L}\p{N}]/gu)].at(-1), near = clip.pauses.filter(p => p.end > (said ? times[said.index] : t - .3) && p.start < t + .2 && p.start >= (cuts.at(-1)?.b ?? 0)).sort((a, b) => b.end - b.start - a.end + a.start)[0];
      if (!near && !fixed && !clip.rough) return;
      const p = near || { start: t, end: t }, more = rest + .3 - (p.end - p.start), mid = (p.start + p.end) / 2, less = Math.min(-more, p.end - p.start - .12) / 2;
      quiet[k] = p.start; if (more > .04) cuts.push({ a: mid, b: mid, gap: more }); else if (less > .02) cuts.push({ a: mid - less, b: mid + less, gap: 0 });
    });
    const put = t => { let moved = 0; for (const c of cuts) { if (t >= c.b) moved += c.gap - (c.b - c.a); else if (t > c.a) return at + c.a + moved; else break; } return at + t + moved; };
    run.shots.forEach(({ i, from }, k) => {
      const next = run.shots[k + 1], to = next ? next.from : run.text.length;
      out[i] = { start: k ? put(times[edges[k]]) - .06 : begin, times: Array.from(times.slice(from, to), put), spokenEnd: next ? put(quiet[k] ?? times[to]) : put(clip.end) };
    });
    // 小标题和刚揭晓的结论多停一拍，让人看清。
    const last = run.shots.at(-1).i;
    clock = put(clip.end) + (gap = flow || typeof shots[last].hold === 'number' ? restAfter(video, last) + .3 : GAP + ({ chapter: .2, shift: .45, reveal: .35 }[shots[last].scene] || 0) + tail(shots[last]));
    // 每一截：录音里 from 到 to 这部分，放在时间轴的 at + from 处。
    let from = 0, moved = 0; const parts = [];
    for (const c of cuts) { parts.push({ at: at + moved, run: r, from, to: c.a }); moved += c.gap - (c.b - c.a); from = c.b; }
    return cuts.length ? [...parts, { at: at + moved, run: r, from, to: clip.duration }] : [{ at, run: r }];
  });
  out.forEach((s, i) => { s.start = i ? s.start - (shots[i].text && out[i - 1].spokenEnd < s.start ? Math.min(.18, (s.start - out[i - 1].spokenEnd) / 2) : 0) : 0; });
  const duration = clock - gap + TAIL;
  out.forEach((s, i) => { s.end = out[i + 1]?.start ?? duration; });
  return { shots: out, audio, duration };
}
// 小标题：第一行够短才当序号，其余几行拼成标题。画面和核对共用。
const heading = words => { const no = /^[\p{L}\d]{1,2}$/u.test(words[0] || '') ? words[0] : ''; return { no, title: words.slice(no ? 1 : 0).join('') }; };
// 发布用的文案。旁白没动过就用原文，动过就以旁白为准，免得删掉的话又出现在文案里。
function script(video) {
  const all = shots => shots.map(s => s.text).join('');
  return video.text && all(video.shots) === all(buildShots(video.text)) ? tidy(video.text) : runsOf(video.shots).map(r => r.text.trim()).filter(Boolean).join('\n');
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

module.exports = { PACES, MOODS, cleanStyles, styleFor, paceOf, rawOf, setRaw, restAfter, wire, guess, measure, topTitle, tidy, alignWords, billed, heading, script, splitScripts, breakCost, wordsOf, usePhotos, readable, listen, quoted, FPS, WIDTH, HEIGHT, SCENES, buildShots, createVideo, runsOf, align, captions, timeline, srt, spoken, strip, gist, enumerate };

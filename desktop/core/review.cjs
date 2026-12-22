'use strict';
const { unmark } = require('./platforms.cjs');
const { parseTweet } = require('twitter-text');

// NFKC 还会把 m² 和 m2 变成同一个键。
const narrow = s => s.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248))
  .replace(/￥/g, '¥').replace(/　/g, ' ');
const normalize = s => narrow(s).trim().replace(/\s+/gu, ' ').toLowerCase();
function claimKey({ platform, field, pageId, text }) {
  return JSON.stringify([platform, field, pageId ?? null, normalize(text)]);
}

const digits = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const value = `(?:(?<!\\d)` + digits + '|[零〇一二两三四五六七八九十百千万亿]+(?:点[零一二三四五六七八九]+)?)';
const zhUnit = /(?:万亿|[百千]万|万|亿)(?:美元|人民币|元)?|平方米|平米|平方英尺|英尺|公里|千米|厘米|米|平(?!时|常|台)|分钟|小时|年|个月|天|亩|美元|元|%/;
const enUnit = /m²|㎡|sq\.?\s*ft\.|(?:sq\.?\s*(?:ft|feet|m)|square\s+(?:feet|foot|meters?|metres?)|ft|feet|foot|m2|m|km|meters?|metres?|miles?|mins?|minutes?|hours?|years?|units?|acres?|million|billion|usd|rmb|yuan|percent)\b/;
const context = /(?:面积|总价|单价|售价|\b(?:price|area)\b)\s*[:约为]?\s*/;
const number = new RegExp([
  String.raw`(?:[$¥€£]|\b(?:USD|RMB|CNY)\b)\s*` + value + String.raw`(?:\s*(?:[万亿]|million|billion|[mk]\b))?`,
  '百分之' + value,
  value + '\\s*(?:' + zhUnit.source + ')',
  value + '[ -]*(?:' + enUnit.source + ')',
  '\\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[ -]+(?:' + enUnit.source + ')',
  '(?<=' + context.source + ')' + digits
].join('|'), 'giu');
const promise = /全天|随时|永久|唯一|第一(?!\s*[张幅次眼页步段章天站期套层楼个间处组])|最(?!近|后|初|早|新|终|好先|开始)|绝对|保证(?!金)|顶级|稀缺|升值|(?<![\d.])100\s*%|\b(?:all[- ]day|always|guaranteed?|best|no\.\s*1|forever|exclusive|the\s+only(?!\s+(?:thing|time|way|reason)\b))\b/giu;
const topic = /#[^\s#，,。！？!?；;、]+/gu;

function extractClaims(text) {
  const claims = [];
  // 等长遮盖话题，保留原文中的字形和位置。
  const masked = narrow(text).replace(topic, m => '_'.repeat(m.length));
  const end = /[。!?;]+[”’"」』]*|(?<!\bno)(?<!\bsq)\.(?=\s|$)|[\r\n]+|$/giu;
  let start = 0;
  for (const boundary of masked.matchAll(end)) {
    const stop = boundary.index + boundary[0].length;
    const sentence = masked.slice(start, stop);
    const hits = [];
    for (const [kind, rule] of [['number', number], ['promise', promise]]) {
      for (const m of sentence.matchAll(rule)) {
        const pos = start + m.index;
        hits.push({ pos, kind, word: text.slice(pos, pos + m[0].length) });
      }
    }
    if (hits.length) claims.push({
      text: text.slice(start, stop).trim(),
      hits: hits.sort((a, b) => a.pos - b.pos).map(({ word, kind }) => ({ word, kind }))
    });
    start = stop;
  }
  return claims;
}

function* fields(d) {
  if (!['x', 'ig'].includes(d.platform)) yield ['title', d.title];
  if (d.platform === 'wx') yield ['summary', d.summary];
  yield ['body', d.platform === 'wx' ? unmark(d.body) : d.body];
  yield ['tags', d.tags];
  for (const [i, p] of d.pages.entries()) {
    if (d.platform === 'wx') yield ['note', p.note, p.id, i];
    else if (d.platform !== 'x' && !d.passthrough && p.style !== 'plain') {
      if (d.showBrand) yield ['kicker', d.kicker, p.id, i];
      yield ['title', p.title, p.id, i];
      yield ['caption', p.caption, p.id, i];
    }
  }
}

function collect(resolvedList) {
  const groups = new Map();
  for (const d of resolvedList) {
    for (const [field, raw, pageId = null, pageIndex = null] of fields(d)) {
      if (!raw || field === 'tags') continue;
      for (const c of extractClaims(raw)) {
        const id = normalize(c.text);
        if (!groups.has(id)) groups.set(id, { id, ...c, places: [] });
        const place = { platform: d.platform, lang: d.lang, field, pageId, pageIndex };
        groups.get(id).places.push({ ...place, key: claimKey({ ...place, text: c.text }) });
      }
    }
  }
  return [...groups.values()];
}

const warnings = [
  [/(?:^|[^\d])1[3-9]\d(?:[-\s]?\d){8}(?!\d)|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i, '可能包含联系方式'],
  [/密码|身份证|银行卡|家庭住址|门牌/u, '可能包含个人隐私'],
  [/待核实|待确认|待补充|未核实|未确认|待填写|TODO|\[占位/i, '存在尚未确认的表述']
];

function limitsFor({ platform, pages, title = '', body = '', tags = '' }) {
  const issues = [];
  const add = (code, message, level = 'error') => issues.push({ platform, level, code, message });
  const max = (code, label, count, cap) => {
    if (count > cap) add(code, label + '最多 ' + cap + '，当前 ' + count,
      ['xhs', 'dy'].includes(platform) ? 'warn' : 'error');
  };
  const n = pages.length;
  if (platform === 'wx') {
    if (!title.trim()) add('title', '请填写标题');
    if (!body.trim()) add('body', '请填写正文');
  } else {
    if (!n && platform !== 'x') add('images', '请至少添加一张图片');
    max('images', '图片张数', n, { xhs: 18, dy: 35, x: 20, ig: 20, tt: 35 }[platform]);
  }
  // 与导出端 copyText 的换行和空白处理保持一致。
  const combined = [body, tags].map(s => s.replace(/\r\n?/g, '\n').trim()).filter(Boolean).join('\n\n');
  if (platform === 'xhs') {
    max('title', '标题字数', [...title].length, 20);
    max('body', '正文字数', [...body].length, 1000);
  } else if (platform === 'tt') {
    max('title', '标题长度', title.length, 90);
    max('body', '正文长度', body.length, 4000);
  } else if (platform === 'x') {
    if (!n && !body.trim()) add('empty', '请填写正文或添加图片');
    max('body', '计数单位', parseTweet(combined).weightedLength, 280);
  } else if (platform === 'ig') {
    max('body', '正文和话题字符数', [...combined].length, 2200);
    const inline = narrow(body).match(/#[\p{L}\p{N}_]+/gu) || [];
    max('tags', '话题数', inline.length + tags.split(/[\s#＃,，、]+/u).filter(Boolean).length, 30);
  }
  if (!issues.length) add('ok', '符合平台限制', 'ok');
  return issues;
}

function reviewState(project, resolvedList) {
  const saved = project.reviews?.claims || {};
  const claims = collect(resolvedList).map(c => {
    const records = c.places.map(p => saved[p.key]);
    return { ...c, confirmed: records.every(r => r?.status === 'ok'),
      note: records.find(r => r?.note)?.note || '' };
  });
  const assets = new Map();
  const privacy = [];
  for (const d of resolvedList) {
    const { platform } = d;
    for (const [pageIndex, { assetId }] of d.pages.entries()) {
      if (!assetId) continue;
      const publicOk = project.assets?.[assetId]?.publicOk ?? null;
      if (!assets.has(assetId)) assets.set(assetId, { assetId, publicOk, places: [] });
      assets.get(assetId).places.push({ platform, pageIndex });
    }
    for (const [field, raw, pageId = null] of fields(d)) {
      for (const [rule, message] of warnings) {
        if (raw && rule.test(raw)) privacy.push({ platform, field, pageId, message });
      }
    }
  }
  const images = [...assets.values()];
  const blocked = images.filter(i => i.publicOk === false).map(i => i.assetId);
  const checks = resolvedList.map(limitsFor);
  const limits = checks.flat();
  const passed = checks.filter(items => items.every(l => l.level !== 'error')).length;
  const total = claims.length + images.length + resolvedList.length;
  const done = claims.filter(c => c.confirmed).length + images.filter(i => i.publicOk === true).length
    + passed;
  const canExport = !blocked.length && passed === checks.length;
  return { claims, images, limits, privacy, total, done, blocked, canExport, complete: canExport && done === total };
}

module.exports = { extractClaims, claimKey, collect, reviewState };

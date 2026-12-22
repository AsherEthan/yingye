'use strict';
const { ORDER, PLATFORMS, unmark } = require('./platforms.cjs');

const SCHEMA = 2;
const BASE = 'xhs'; // 图集画面默认以小红书为准
const FIELDS = ['title', 'body', 'tags'];
const PAGE_TEXT = ['title', 'caption', 'note'];
const clamp = (n, min, max, fallback) => Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
const newId = () => globalThis.crypto.randomUUID();
const clone = value => structuredClone(value);
// changed 记录每个字段最后一次改动时的 rev，改正文不会让标题也提示更新。
const emptySource = () => ({ title: '', body: '', tags: '', rev: 0, changed: { title: 0, body: 0, tags: 0 } });
const crop = (c = {}) => ({ x: clamp(c.x, 0, 1, .5), y: clamp(c.y, 0, 1, .5), zoom: clamp(c.zoom, 1, 2.5, 1) });

function createVariant(platform) {
  const text = {};
  for (const field of FIELDS) text[field] = { linked: true, value: '', baseRev: 0 };
  if (platform === 'wx') text.summary = { linked: false, value: '', baseRev: 0 };
  return {
    lang: PLATFORMS[platform].lang, text,
    pagesFrom: platform === BASE ? null : BASE, pages: [], overrides: {},
    showBrand: PLATFORMS[platform].brand, passthrough: false
  };
}

function createProject({ id = newId(), now = new Date().toISOString(), name = '未命名作品', platforms = ORDER, house = '' } = {}) {
  return {
    schemaVersion: SCHEMA, id, name, house, demo: false, createdAt: now, updatedAt: now,
    platforms: ORDER.filter(p => platforms.includes(p)), kicker: '', kickerEn: '',
    sources: { zh: emptySource(), en: emptySource() }, assets: {},
    variants: Object.fromEntries(ORDER.map(p => [p, createVariant(p)])),
    reviews: { claims: {} }, records: {}
  };
}

function createPage(assetId, values = {}) {
  return {
    id: values.id || newId(), assetId, style: values.style || 'cinema',
    // null 表示没有单独写过，封面会显示这一版的标题
    title: values.title ?? null, caption: values.caption ?? '', note: values.note ?? '',
    crop: crop(values.crop), after: Number.isInteger(values.after) ? values.after : null
  };
}

function textOf(project, platform, field) {
  const variant = project.variants[platform], entry = variant.text[field];
  if (!entry) return '';
  if (!entry.linked) return entry.value;
  const text = project.sources[variant.lang][field];
  return field === 'body' && platform !== 'wx' ? unmark(text) : text;
}

function basePages(project, platform) {
  const variant = project.variants[platform];
  return variant.pagesFrom ? project.variants[variant.pagesFrom].pages : variant.pages;
}

// 跟随时合并单页差异。语言不同的图上文字和图注不能沿用，否则英文版会带出中文。
function pagesOf(project, platform) {
  const variant = project.variants[platform];
  const from = variant.pagesFrom && project.variants[variant.pagesFrom];
  return basePages(project, platform).map(page => {
    if (!from) return { ...page, crop: { ...page.crop } };
    const own = variant.overrides[page.id] || {};
    const { alt, ...shared } = page;
    const base = from.lang === variant.lang ? shared : { ...shared, title: null, caption: '', note: '' };
    return { ...base, ...own, id: page.id, assetId: page.assetId, style: page.style, crop: { ...(own.crop || page.crop) } };
  });
}

function resolve(project, platform) {
  const variant = project.variants[platform];
  const title = textOf(project, platform, 'title');
  return {
    platform, lang: variant.lang, title,
    body: textOf(project, platform, 'body'), tags: textOf(project, platform, 'tags'),
    summary: textOf(project, platform, 'summary'), kicker: (variant.lang === 'en' ? project.kickerEn : project.kicker) || '',
    showBrand: variant.showBrand, passthrough: variant.passthrough,
    pages: pagesOf(project, platform).map(({ alt, ...page }, i) => ({ ...page, title: page.title ?? (i === 0 ? title : '') }))
  };
}

const resolveAll = project => project.platforms.map(p => resolve(project, p));

function setSource(project, lang, field, value) {
  const source = project.sources[lang];
  if (source[field] === value) return;
  source[field] = value;
  source.rev++;
  source.changed[field] = source.rev;
}

// 改平台稿即脱离原稿。baseRev 记下脱离时的原稿版本，用来提示后续差异。
function setText(project, platform, field, value) {
  const variant = project.variants[platform], entry = variant.text[field];
  if (textOf(project, platform, field) === value) return;
  if (entry.linked) ownText(project, platform, field, value);
  else entry.value = value;
}

// 明确要求独立时，文字和原稿相同也脱离。
function ownText(project, platform, field, value) {
  const variant = project.variants[platform];
  variant.text[field] = { linked: false, value, baseRev: project.sources[variant.lang].rev };
}

function relinkText(project, platform, field) {
  project.variants[platform].text[field] = { linked: true, value: '', baseRev: 0 };
}

function keepText(project, platform, field) {
  const variant = project.variants[platform];
  variant.text[field].baseRev = project.sources[variant.lang].rev;
}

function linkState(project, platform, field) {
  const variant = project.variants[platform], entry = variant.text[field];
  if (entry.linked) return 'linked';
  const source = project.sources[variant.lang];
  return source.changed[field] > entry.baseRev && source[field] !== entry.value ? 'outdated' : 'own';
}

function setLang(project, platform, lang) {
  const variant = project.variants[platform];
  if (variant.lang === lang) return;
  const old = variant.lang;
  variant.lang = lang;
  // 每种语言各记各的比较基准，来回切换不会吞掉“原稿已更新”。
  for (const field of FIELDS) {
    const entry = variant.text[field];
    if (entry.linked) continue;
    entry.revs = { ...entry.revs, [old]: entry.baseRev };
    entry.baseRev = entry.revs[lang] ?? project.sources[lang].rev;
  }
  if (variant.passthrough) return;
  // 图上文字和图注按语言各存一份，切到英文不会带出中文，切回来还在。
  for (const page of variant.pagesFrom ? Object.values(variant.overrides) : variant.pages) {
    const words = {};
    for (const key of PAGE_TEXT) if (key in page) { words[key] = page[key]; delete page[key]; }
    const next = page.alt?.[lang] || (variant.pagesFrom ? {} : { title: null, caption: '', note: '' });
    page.alt = { ...page.alt, [old]: words };
    Object.assign(page, next);
  }
}

// 需要英文稿却还没有内容的平台，界面据此提示粘贴或改用中文。
const missingSource = project => project.platforms.filter(p => {
  const variant = project.variants[p], source = project.sources[variant.lang];
  return FIELDS.slice(0, 2).every(f => variant.text[f].linked && !source[f].trim());
});

function detachPages(project, platform) {
  const variant = project.variants[platform];
  if (!variant.pagesFrom) return;
  variant.pages = pagesOf(project, platform);
  variant.pagesFrom = null;
  variant.overrides = {};
}

// 重新跟随时丢弃本平台的图序，但保留仍存在的单页文字和取景。
function followPages(project, platform) {
  const variant = project.variants[platform];
  if (platform === BASE || variant.pagesFrom) return;
  const base = project.variants[BASE], known = new Set(base.pages.map(p => p.id));
  const same = base.lang === variant.lang;
  variant.overrides = {};
  for (const page of variant.pages) {
    if (!known.has(page.id)) continue;
    const from = base.pages.find(p => p.id === page.id), own = {};
    for (const key of [...PAGE_TEXT, 'after']) if (page[key] !== (same || key === 'after' ? from[key] : key === 'title' ? null : '')) own[key] = page[key];
    if (JSON.stringify(page.crop) !== JSON.stringify(from.crop)) own.crop = page.crop;
    if (page.alt) own.alt = page.alt;
    if (Object.keys(own).length) variant.overrides[page.id] = own;
  }
  variant.pages = [];
  variant.pagesFrom = BASE;
  variant.passthrough = false;
}

// 文字、取景、插图位置是单页差异，不影响继续跟随图序；换版式才需要脱离。
function setPage(project, platform, pageId, patch) {
  const variant = project.variants[platform];
  const values = { ...patch };
  if (values.crop) values.crop = crop(values.crop);
  if (variant.pagesFrom && 'style' in values) detachPages(project, platform);
  if (variant.pagesFrom) {
    variant.overrides[pageId] = { ...variant.overrides[pageId], ...values };
    return;
  }
  const page = variant.pages.find(p => p.id === pageId);
  if (page) Object.assign(page, values);
}

function setStyle(project, platform, style, pageId = null) {
  detachPages(project, platform);
  for (const page of project.variants[platform].pages) if (!pageId || page.id === pageId) page.style = style;
}

function movePage(project, platform, from, to) {
  const count = basePages(project, platform).length;
  if (from === to || ![from, to].every(n => Number.isInteger(n) && n >= 0 && n < count)) return false;
  detachPages(project, platform);
  const pages = project.variants[platform].pages;
  pages.splice(to, 0, ...pages.splice(from, 1));
  return true;
}

function removePage(project, platform, pageId) {
  detachPages(project, platform);
  const variant = project.variants[platform];
  variant.pages = variant.pages.filter(p => p.id !== pageId);
  if (platform === BASE) for (const p of ORDER) if (project.variants[p].pagesFrom === BASE) delete project.variants[p].overrides[pageId];
}

function addAsset(project, asset) {
  const found = Object.values(project.assets).find(a => a.hash === asset.hash);
  if (found) return found.id;
  const id = asset.id || newId();
  project.assets[id] = { publicOk: null, legacy: false, ...asset, id };
  return id;
}

// 新图加到每个版本，已脱离的版本也追加在末尾，用户可以自行移除。
function addPages(project, assetIds, values = {}) {
  const pages = assetIds.map(id => createPage(id, values));
  for (const p of ORDER) {
    const variant = project.variants[p];
    if (!variant.pagesFrom && !variant.passthrough) variant.pages.push(...clone(pages));
  }
  return pages.map(p => p.id);
}

// 已有成品直接进入某个平台：文字独立、图片原样、不参与跟随。
function importFinished(project, platform, { title = '', body = '', tags = '', assetIds = [] }) {
  const variant = project.variants[platform];
  detachBase(project, platform);
  for (const [field, value] of Object.entries({ title, body, tags })) ownText(project, platform, field, value);
  if (variant.text.summary) variant.text.summary.value = ''; // 上一份稿件的摘要不能混进来
  Object.assign(variant, { pagesFrom: null, overrides: {}, passthrough: true, showBrand: false, pages: assetIds.map(id => createPage(id, { style: 'plain', title: '' })) });
  if (!project.platforms.includes(platform)) setPlatforms(project, [...project.platforms, platform]);
}

// 小红书被成品覆盖前，让跟随它的版本先存下自己的画面。
function detachBase(project, platform) {
  if (platform !== BASE) return;
  for (const p of ORDER) if (p !== BASE) detachPages(project, p);
}

function setPlatforms(project, platforms) {
  project.platforms = ORDER.filter(p => platforms.includes(p));
}

function usedAssets(project, platforms = ORDER) {
  return [...new Set(platforms.flatMap(p => basePages(project, p).map(page => page.assetId)))];
}

function lift(project, lang, take) {
  const source = project.sources[lang], next = take(source);
  if (next) for (const field of FIELDS) if (field in next) setSource(project, lang, field, next[field]);
  return !!next;
}

// 两个整理动作都由用户点击触发，默认不改原稿。
const firstLineToTitle = (project, lang) => lift(project, lang, ({ body }) => {
  const match = body.match(/^\s*([^\n]+)(?:\n+([\s\S]*))?$/u);
  return match && { title: match[1].replace(/^#{1,6}\s+/u, '').trim(), body: match[2] || '' };
});
const liftTags = (project, lang) => lift(project, lang, ({ body, tags }) => {
  const lines = body.trimEnd().split('\n'), found = [];
  while (lines.length && (!lines.at(-1).trim() || /^(?:[#＃][^#＃\s]+[\s，,]*)+$/u.test(lines.at(-1).trim()))) found.unshift(lines.pop());
  const list = [...tags.split(/\s+/u), ...found.join(' ').split(/[\s#＃,，]+/u)].map(t => t.replace(/^[#＃]+/u, '')).filter(Boolean);
  return found.some(l => l.trim()) && { body: lines.join('\n').trimEnd(), tags: [...new Set(list)].map(t => '#' + t).join(' ') };
});

// 从快照另存为新草稿：换新 ID，发布记录留在原作品。
function fromSnapshot(snapshot, { id = newId(), now = new Date().toISOString() } = {}) {
  return { ...clone(snapshot.project), id, name: snapshot.project.name + '（恢复）', createdAt: now, updatedAt: now, records: {} };
}

function addRecord(project, platform, record) {
  (project.records[platform] ||= []).unshift({ status: 'exported', url: '', publishedAt: '', changed: false, remark: '', ...record });
}

// 图注之外的发布状态，作品库和发布页共用。
function statusOf(project, platform) {
  const latest = project.records[platform]?.[0];
  return latest ? latest.status : 'none';
}

module.exports = {
  SCHEMA, BASE, FIELDS, newId, createProject, createVariant, createPage, crop, resolve, resolveAll, textOf, pagesOf,
  setSource, setText, ownText, relinkText, keepText, linkState, setLang, missingSource, detachPages, followPages, setPage, setStyle,
  movePage, removePage, addAsset, addPages, importFinished, setPlatforms, usedAssets, firstLineToTitle, liftTags,
  fromSnapshot, addRecord, statusOf
};

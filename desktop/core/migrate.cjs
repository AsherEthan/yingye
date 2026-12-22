'use strict';
const model = require('./model.cjs');

// 旧草稿来自 local-studio 的 .zj.json。校验口径与旧工具一致，避免迁移时放进损坏内容。
function readLegacy(data) {
  const fail = () => { throw new Error('无法识别这个草稿。请选择旧工作台保存的 .zj.json 文件。'); };
  if (!data || data.version !== 1 || !Array.isArray(data.photos) || data.photos.length > 24 || !data.xhs || !data.wechat) fail();
  const str = (value, max) => typeof value === 'string' && value.length <= max ? value : fail();
  return {
    source: str(data.source, 100000), kicker: str(data.kicker, 48), demo: data.demo === true,
    xhs: { title: str(data.xhs.title, 360), body: str(data.xhs.body, 100000), tags: str(data.xhs.tags, 1000) },
    wechat: { title: str(data.wechat.title, 360), body: str(data.wechat.body, 100000) },
    photos: data.photos.map(p => {
      if (typeof p?.src !== 'string' || p.src.length >= 16500000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(p.src)
        || !['paper', 'cinema', 'plain'].includes(p.style) || ![p.x, p.y, p.zoom].every(Number.isFinite)) fail();
      return { src: p.src, name: str(p.name, 512), style: p.style, crop: { x: p.x, y: p.y, zoom: p.zoom }, title: str(p.title, 240), caption: str(p.caption, 520), note: str(p.note, 360) };
    })
  };
}

// addAsset(photo) 由调用方提供，负责落盘并返回 {hash, ext, bytes, width, height}。
async function migrate(data, { addAsset, lang = 'zh', id, now } = {}) {
  const old = readLegacy(data);
  const name = old.xhs.title || old.wechat.title || old.source.trim().split('\n')[0].slice(0, 40) || '旧草稿';
  const project = model.createProject({ id, now, name: name.replace(/\s+/gu, ' ').trim(), platforms: ['xhs', 'wx'] });
  project.demo = old.demo;
  project[lang === 'en' ? 'kickerEn' : 'kicker'] = old.kicker;
  // 原文整段放进正文，不替用户拆标题和话题。
  model.setSource(project, lang, 'body', old.source);

  const pages = [];
  for (const photo of old.photos) {
    const stored = await addAsset(photo);
    const assetId = model.addAsset(project, { ...stored, name: photo.name, legacy: true });
    pages.push(model.createPage(assetId, photo));
  }
  const xhs = project.variants.xhs, wx = project.variants.wx;
  xhs.lang = wx.lang = lang;
  xhs.pages = pages;
  // 旧数据没有记录是否改过，只能按已独立编辑处理，否则改原稿会覆盖成果。
  const own = (variant, values) => {
    for (const [field, value] of Object.entries(values)) variant.text[field] = { linked: false, value, baseRev: project.sources[lang].rev };
  };
  own(xhs, old.xhs);
  own(wx, { ...old.wechat, tags: '' });
  // 旧工具里两个平台共用图序，迁移后各存一份，之后互不影响。
  model.detachPages(project, 'wx');
  return project;
}

module.exports = { readLegacy, migrate };

import * as v from '../core/video.cjs';
import { unmark } from '../core/platforms.cjs';
import * as m from '../core/model.cjs';
import { extractClaims, claimKey, reviewState } from '../core/review.cjs';
import { film, cover } from './scenes.js';
import { mixdown, encode } from './mp4.js';
import { withOriginal, shrink, toBlob } from './images.js';
import { call } from './bridge.js';
import { S, record } from './state.js';

// 新片子用上次选的声音；没选过就用 MiniMax 的第一个，没填密钥用本机的。
export const usual = () => { const { voices, settings } = S.info; return (voices.find(x => x.id === settings.voice) || voices.find(x => x.group === 'MiniMax') || voices[0])?.id; };
export const remember = voice => { if (S.info.settings.voice === voice) return; S.info.settings.voice = voice; call('saveSettings', { voice }).catch(console.error); };
// 按官网 2026 年 12 月的单价估算，只算用 MiniMax 的片子。
export const price = videos => (videos.filter(x => x.voice.startsWith('mm:')).reduce((n, x) => n + v.billed(x.shots.map(s => s.text).join('')), 0) / 1e4 * (S.info.minimax.model.endsWith('turbo') ? 2 : 3.5)).toFixed(2);
// 用某个平台的稿子拆出分镜，直接写进传来的作品。
export function draft(project, platform, { voice, speed, music } = {}) {
  const r = m.resolve(project, platform), body = unmark(r.body).trim();
  if (!v.spoken(body)) throw new Error('先填写正文，再做成视频。');
  if (!/\p{Script=Han}/u.test(body)) throw new Error('正文没有中文。目前只有中文配音。');
  if (v.spoken(body) > 3000) throw new Error('正文太长。视频最多约 10 分钟，请先精简。');
  const video = v.createVideo(body, { title: r.title.trim().slice(0, 40), voice, speed, music });
  v.usePhotos(video.shots, r.pages.map(p => p.assetId)); project.video = { ...video, platform };
  if (project.name === '未命名作品') project.name = (video.title || v.strip(body.split('\n')[0])).slice(0, 24) || project.name;
}
export const zhPlatform = p => p.platforms.find(k => p.variants[k].lang === 'zh') || Object.keys(p.variants).find(k => p.variants[k].lang === 'zh') || 'xhs';
// 做视频之后正文又改过：老作品没记平台，不提示。
export const changed = p => !!p.video?.platform && unmark(m.resolve(p, p.video.platform).body).trim() !== p.video.text;
// 要人核对的是最终交付的全部文字：片名、旁白、发布文案，以及画面上另填的字（小标题会把几行拼在一起显示）。
export function listClaims(p) {
  const { video } = p, find = list => list.flatMap(t => extractClaims(t)).map(c => c.text);
  const shown = video.shots.flatMap(s => (s.scene === 'chapter' ? Object.values(v.heading(s.words)) : s.words).filter(w => w && !s.text.includes(w) && !/^\d{1,2}$/.test(w)));
  const base = find([video.title || p.name, v.script(video)]), said = find(v.runsOf(video.shots).map(r => r.text)).filter(c => !base.some(d => d.includes(c)));
  return [...new Set([...base, ...said, ...find(shown)])];
}
// 和图文的核对结果同一种格式，发布页共用一套界面。
export function reviewVideo(p) {
  const { video } = p, saved = p.reviews?.claims || {}, limits = [], add = (level, message) => limits.push({ platform: 'video', level, message });
  const claims = listClaims(p).map(text => { const key = claimKey({ platform: 'video', field: 'body', pageId: null, text }), old = saved[key]; return { text, hits: extractClaims(text).flatMap(c => c.hits), places: [{ platform: 'video', field: 'body', pageId: null, pageIndex: null, key }], confirmed: old?.status === 'ok', note: old?.note || '' }; });
  const photos = [...new Set(video.shots.filter(s => s.scene === 'photo').map(s => s.assetId))].filter(id => p.assets[id]), images = photos.map(assetId => ({ assetId, publicOk: p.assets[assetId].publicOk ?? null }));
  if (!video.shots.length) add('error', '还没有镜头，请回到分镜重新拆分');
  video.shots.forEach((s, i) => { if (s.scene === 'photo' && !p.assets[s.assetId]) add('error', `第 ${i + 1} 个镜头还没有选照片`); });
  if (!S.info.voices.some(x => x.id === video.voice)) add('error', '原来选的配音现在不能用，请换一个');
  if (changed(p)) add('warn', '正文改过了，这支视频还是旧稿');
  if (!video.title.trim()) add('warn', '没写片名，开头没有标题画面');
  const errors = limits.some(l => l.level === 'error'); if (!limits.length) add('ok', '可以导出');
  const { privacy } = reviewState(p, [{ platform: 'wx', title: video.title, body: v.script(video), tags: '', summary: '', kicker: '', pages: [] }]);
  const blocked = images.filter(i => i.publicOk === false).map(i => i.assetId), total = claims.length + images.length + 1, done = claims.filter(c => c.confirmed).length + images.filter(i => i.publicOk).length + !errors, canExport = !blocked.length && !errors;
  return { claims, images, limits, privacy: privacy.map(x => ({ ...x, platform: 'video' })), blocked, total, done, canExport, complete: canExport && done === total };
}
// 批量核对时打了勾，就等于逐条确认过，到发布页不再要求确认一遍。
export function confirmAll(p) { const at = new Date().toISOString(), fresh = {}; for (const c of reviewVideo(p).claims) if (!c.confirmed) fresh[c.places[0].key] = { status: 'ok', note: '', at, text: c.text }; Object.assign(p.reviews.claims, fresh); return fresh; }
// 大字用的字体要先到位，否则量出来的字宽不对，会排错行。
export const fonts = () => Promise.all([700, 800, 900].map(w => document.fonts.load(`${w} 80px "Noto Sans SC"`, '字').catch(() => {})));
// 做一支片子。只认传进来的这份作品，不碰界面上正在编辑的内容，所以可以在后台跑。
// settle：写文件前等界面把最近的修改存好，这时才改成不可公开的照片也拦得住。
export async function produce(project, { say = () => {}, cancelled = () => false, settle = async () => true, fresh = {} } = {}) {
  const video = structuredClone(project.video), runs = v.runsOf(video.shots), clips = [], images = new Map(), job = crypto.randomUUID(), canvas = document.createElement('canvas');
  const check = () => { if (cancelled()) throw new Error('已取消导出'); }, until = job => new Promise((ok, no) => { const t = setInterval(() => { if (cancelled()) { clearInterval(t); no(new Error('已取消导出')); } }, 150); job.then(ok, no).finally(() => clearInterval(t)); }), drop = id => { const c = images.get(id); if (c) c.width = c.height = 0; images.set(id, null); };
  const photo = (i, use) => withOriginal(project.id, project.assets[video.shots[i].assetId], use).catch(error => { console.error(error); throw new Error(`第 ${i + 1} 个镜头的照片读不出来，请打开作品换一张。`); });
  try {
    // 先逐张确认能读，不留在内存里；画到哪一镜再载入哪几张。
    for (const [i, shot] of video.shots.entries()) if (shot.scene === 'photo' && !images.has(shot.assetId)) {
      if (!project.assets[shot.assetId]) throw new Error(`第 ${i + 1} 个镜头还没有选照片。`);
      await photo(i, () => {}); images.set(shot.assetId, null); check();
    }
    for (const [i, r] of runs.entries()) { say(`正在配音 ${i + 1} / ${runs.length}`, i / runs.length * .65); clips.push(await until(call('speak', { text: r.text, voice: video.voice, speed: video.speed, job }))); }
    await fonts();
    Object.assign(canvas, { width: v.WIDTH, height: v.HEIGHT });
    const ctx = canvas.getContext('2d'), line = v.timeline(video.shots, clips), reel = film(ctx, video, line, images), title = video.title.trim() || project.name;
    let near = -1;
    const draw = async t => {
      const i = Math.max(0, line.shots.findLastIndex(s => t >= s.start));
      if (i !== near) {
        near = i; const want = new Map([i - 1, i, i + 1].filter(k => video.shots[k]?.scene === 'photo').map(k => [video.shots[k].assetId, k]));
        for (const id of images.keys()) if (!want.has(id)) drop(id);
        for (const [id, k] of want) if (!images.get(id)) images.set(id, await photo(k, img => shrink(img, 2600)));
      }
      reel.draw(null, t);
    };
    say('正在混音…', .65);
    const audio = await mixdown({ line, clips, hits: reel.hits, music: video.music }); check();
    const bytes = await encode({ canvas, draw, duration: line.duration, audio, cancelled, say: k => say(`正在合成视频 ${Math.round(k * 100)}%`, .67 + k * .31) });
    cover(ctx, title); const poster = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', .94)).arrayBuffer());
    if (!await settle()) throw new Error('最近的修改没有保存成功，这支没有导出。');
    check(); say('正在写入文件…', 1);
    const { claims, images: used } = reviewVideo(project);
    const { dir, snapshotId, exportedAt } = await call('exportVideo', project.id, [{ name: '视频.mp4', bytes }, { name: '封面.jpg', bytes: poster }, { name: '字幕.srt', bytes: '\uFEFF' + v.srt(video.shots, line) }, { name: '发布文案.txt', bytes: '\uFEFF' + [title, v.script(video)].join('\n\n') }], [...images.keys()], project, { claims: claims.map(({ text, confirmed, note }) => ({ text, confirmed, note })), images: used });
    // 成片已经写好，记录没存上也不能当成没做出来，如实说明即可。
    let noted = true;
    try { await record(project.id, p => { m.addRecord(p, 'video', { snapshotId, exportedAt, dir, length: line.duration, posts: [] }); for (const [k, c] of Object.entries(fresh)) p.reviews.claims[k] ||= c; }); } catch (error) { console.error(error); noted = false; }
    return { dir, snapshotId, noted, size: bytes.length, length: line.duration };
  } finally { call('speakStop', job).catch(console.error); canvas.width = canvas.height = 0; for (const id of images.keys()) drop(id); }
}

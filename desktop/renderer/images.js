import { call } from './bridge.js';
const PREVIEW = 1600, previews = new Map();
const mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const MAX_PIXELS = 80000000;
async function decode(blob) {
  const url = URL.createObjectURL(blob), img = new Image();
  try {
    // 读到尺寸先判断大小，再完整解码。
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
    if (img.naturalWidth * img.naturalHeight > MAX_PIXELS) throw new RangeError('图片像素过大，请先缩小到 8000 万像素以内。');
    await img.decode();
  } catch (error) { URL.revokeObjectURL(url); throw error instanceof RangeError ? error : new Error('图片无法解码，可能已损坏。'); }
  return { img, url };
}
export async function toBlob(canvas, type = 'image/jpeg', quality = .93) {
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('图片生成失败，可能是内存不足。')), type, quality));
}
export function shrink(img, max) {
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}
// 出成品用原图，放大取景时才不会发虚；用完即释放。
// 同时最多解码 3 张原图，几十张大图一起打开也不会撑爆内存。
let slots = 3; const waiting = [];
export async function withOriginal(projectId, asset, use) {
  if (slots) slots--; else await new Promise(go => waiting.push(go));
  try { return await openOriginal(projectId, asset, use); } finally { if (waiting.length) waiting.shift()(); else slots++; }
}
async function openOriginal(projectId, asset, use) {
  const bytes = await call('readAsset', projectId, asset.hash);
  const { img, url } = await decode(new Blob([bytes], { type: mime[asset.ext] }));
  try { return await use(img, bytes); } finally { URL.revokeObjectURL(url); }
}
export async function measure(bytes) {
  const { img, url } = await decode(new Blob([bytes]));
  URL.revokeObjectURL(url);
  return { width: img.naturalWidth, height: img.naturalHeight };
}
// 编辑时只保留缩小后的预览，几十张大图也不会占满内存。
export function preview(projectId, asset) {
  const key = asset.hash;
  if (!previews.has(key)) {
    const task = withOriginal(projectId, asset, async img => decode(await toBlob(shrink(img, PREVIEW), 'image/jpeg', .9)));
    task.catch(() => previews.delete(key));
    previews.set(key, task);
  }
  return previews.get(key);
}
export function clearPreviews() {
  for (const task of previews.values()) task.then(p => URL.revokeObjectURL(p.url), () => {});
  previews.clear();
}

import { paint } from './render.js';
import { document as articleDocument, copyText } from './article.js';
import { withOriginal, shrink, toBlob } from './images.js';
import { resolve } from '../core/model.cjs';
import { PLATFORMS, unmark } from '../core/platforms.cjs';

const X_LIMIT = 5 * 1024 * 1024;
const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());
const dataUrl = blob => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });
const number = i => String(i + 1).padStart(2, '0');

export const pageOptions = (r, i) => ({ ...r.pages[i].crop, style: r.pages[i].style, title: r.pages[i].title, caption: r.pages[i].caption, kicker: r.showBrand ? r.kicker : '', index: i, total: r.pages.length, height: PLATFORMS[r.platform].height });
export const postText = r => copyText(r.platform === 'x' || r.platform === 'ig' ? [r.body, r.tags] : [r.title, r.platform === 'wx' ? unmark(r.body) : r.body, r.tags]);

// 逐张处理并及时释放，避免一次把所有原图放进内存。
export async function build(project, platform, step = () => {}) {
  const r = resolve(project, platform), kind = PLATFORMS[platform].kind, files = [], overflow = [];
  const asset = page => project.assets[page.assetId];
  const text = postText(r);
  if (kind === 'article') {
    const sources = new Map();
    for (const [i, page] of r.pages.entries()) {
      step(i, r.pages.length);
      const blob = await withOriginal(project.id, asset(page), img => toBlob(shrink(img, 2200)));
      sources.set(page.id, await dataUrl(blob));
      files.push({ path: '配图/' + number(i) + '.jpg', bytes: await bytesOf(blob), assetHash: asset(page).hash });
    }
    files.push({ path: '图文排版.html', bytes: articleDocument(r, page => sources.get(page.id)) });
    files.push({ path: '正文.txt', bytes: '\uFEFF' + text });
    if (r.summary.trim()) files.push({ path: '摘要.txt', bytes: '\uFEFF' + r.summary.trim() });
    return { platform, files, overflow };
  }
  for (const [i, page] of r.pages.entries()) {
    step(i, r.pages.length);
    const source = asset(page);
    files.push(await withOriginal(project.id, source, async (img, bytes) => {
      const base = { assetHash: source.hash };
      if (kind === 'post' || r.passthrough) {
        if (kind === 'post' && bytes.length > X_LIMIT) return { ...base, path: number(i) + '.jpg', bytes: await bytesOf(await toBlob(shrink(img, 4096), 'image/jpeg', .88)) };
        return { ...base, path: number(i) + '.' + source.ext };
      }
      const canvas = document.createElement('canvas');
      if (paint(canvas, img, pageOptions(r, i)).overflow) overflow.push(i + 1);
      const blob = await toBlob(canvas);
      canvas.width = canvas.height = 1;
      return { ...base, path: number(i) + (i ? '_内页.jpg' : '_封面.jpg'), bytes: await bytesOf(blob) };
    }));
  }
  if (text) files.push({ path: '发布文案.txt', bytes: '\uFEFF' + text });
  return { platform, files, overflow };
}

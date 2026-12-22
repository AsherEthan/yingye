// 公众号长文。排版规则见 docs/公众号排版规则.md，数值取自用户指定的参考文章。
import { BOLD } from '../core/platforms.cjs';
const clean = value => String(value ?? '').replace(/\r\n?/g, '\n').trim();
const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => escapes[ch]);
export const paragraphs = body => clean(body).split('\n').map(p => p.trim()).filter(Boolean);
export const copyText = parts => parts.map(clean).filter(Boolean).join('\n\n');

// after 为图片前面的段落数，null 时在正文里均匀分布，不放在最开头。返回每张图实际所在位置。
export function placements(count, pages) {
  return pages.map((page, i) => page.after === null || page.after === undefined
    ? Math.min(count, Math.max(1, Math.round((i + 1) * count / (pages.length + 1)))) : Math.min(count, Math.max(0, page.after)));
}

// 样式全部写在行内，后台粘贴时才不会丢；只用 p、strong、img，公众号编辑器都认。
const TEXT = 'margin:0 0 12px;font-size:15px;line-height:1.75;color:#333;text-align:justify', NOTE = 'font-size:12px;line-height:1.75;color:#888';
const FURTHER = /^(?:延伸阅读|往期|上一篇|下一篇|上一期|下一期|参考资料)/u, RULE = /^(?:-{3,}|={3,}|—{2,}|\*{3,})$/u;
const strong = text => esc(text).replace(BOLD, '<strong style="color:#000;font-weight:bold">$1</strong>');
const figure = (src, note) => { const said = clean(note); return `<p style="margin:0 0 ${said ? 12 : 28}px;text-align:center"><img src="${src}" alt="${esc(said)}" style="display:block;width:100%;max-width:100%;height:auto;margin:0 auto"></p>${said ? `\n<p style="margin:0 0 28px;${NOTE};text-align:center">${esc(said)}</p>` : ''}`; };

export function markup({ body, tags, pages, lang }, src) {
  const text = paragraphs(body), at = placements(text.length, pages), out = [];
  // 从结尾往前数，连着的「延伸阅读」「下一期」用小灰字。
  let end = text.length; while (end > 1 && FURTHER.test(text[end - 1])) end--;
  for (let i = 0; i <= text.length; i++) {
    const line = text[i - 1];
    if (i) out.push(RULE.test(line) ? '<p style="margin:16px 0 28px;font-size:12px;line-height:1.75;color:#888;text-align:center">· · ·</p>' : i > end ? `<p style="margin:${i === end + 1 ? 28 : 0}px 0 0;${NOTE}">${strong(line)}</p>` : `<p style="${TEXT}">${strong(line)}</p>`);
    pages.forEach((page, n) => { if (at[n] === i) out.push(figure(src(page), page.note)); });
  }
  if (clean(tags)) out.push(`<p style="margin:28px 0 0;${NOTE}">${esc(clean(tags))}</p>`);
  return `<section lang="${lang === 'en' ? 'en' : 'zh-CN'}" style="font-family:'PingFang SC','Microsoft YaHei',sans-serif;background:#fff;overflow-wrap:anywhere">\n${out.join('\n')}\n</section>`;
}
// 标题在公众号后台单独填写，所以只给人看，全选复制时不会带进正文。
export const heading = title => clean(title) ? `<h1 style="margin:0 0 20px;font-size:22px;font-weight:bold;line-height:1.4;color:#000;user-select:none">${esc(clean(title))}</h1>` : '';

// 对照参考文章找出不合规则的地方，只提示，不替用户改稿。
export function habits({ body, pages }) {
  const text = paragraphs(body), long = text.flatMap((p, i) => [...p].length > 160 ? [i + 1] : []), bold = (body.match(BOLD) || []).length, many = text.flatMap((p, i) => (p.match(BOLD) || []).length > 2 ? [i + 1] : []), wide = (body.match(BOLD) || []).some(b => [...b].length > 16), bare = pages.flatMap((p, i) => clean(p.note) ? [] : [i + 1]), out = [];
  if (!text.length) return out;
  const which = list => list.slice(0, 5).join('、') + (list.length > 5 ? ' 等' : '');
  if (long.length) out.push(`第 ${which(long)} 段超过 160 字，建议拆开`);
  if (text.length >= 6 && !bold) out.push('还没有加粗，可以挑几个关键词');
  if (many.length || bold > Math.max(3, text.length / 2)) out.push(`加粗偏多${many.length ? `（第 ${which(many)} 段）` : ''}，每段一处就够`);
  if (wide) out.push('有整句加粗，只加粗关键词更清楚');
  if (text.length >= 12 && pages.length < Math.floor(text.length / 12)) out.push(`${text.length} 段配了 ${pages.length} 张图，建议大约 ${Math.round(text.length / 9)} 张`);
  if (bare.length) out.push(`第 ${which(bare)} 张图没有图注`);
  return out;
}

export const document = (resolved, src) => `<!doctype html>
<html lang="${resolved.lang === 'en' ? 'en' : 'zh-CN'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(clean(resolved.title)) || '图文稿'}</title><style>body{margin:0;background:#fff}main{max-width:677px;margin:0 auto;padding:32px 20px}</style></head>
<body><main>${heading(resolved.title)}${markup(resolved, src)}</main></body></html>`;

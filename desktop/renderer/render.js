// 由 local-studio/render.js 改来：画布高度可变（Instagram 为 4:5）。
const W = 1080, MARGIN = 78;
const SERIF = 'Georgia, "Noto Serif SC", "Source Han Serif SC", "Songti SC", STSong, SimSun, serif';
const SANS = 'Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const segmenter = typeof Intl.Segmenter === 'function' && new Intl.Segmenter('zh');
const letters = str => segmenter
  ? Array.from(segmenter.segment(str), item => item.segment)
  : Array.from(str);
const clamp = (value, min, max, fallback) =>
  Number.isFinite(value) ? Math.max(min, Math.min(value, max)) : fallback;

function photo(ctx, image, options, left, top, width, height) {
  const iw = image.naturalWidth, ih = image.naturalHeight;
  const zoom = clamp(options.zoom, 1, 2.5, 1);
  const scale = Math.max(width / iw, height / ih) * zoom;
  const sw = Math.min(iw, width / scale), sh = Math.min(ih, height / scale);
  const sx = (iw - sw) * clamp(options.x, 0, 1, .5);
  const sy = (ih - sh) * clamp(options.y, 0, 1, .5);
  // 透明图片统一垫白底，预览和成品才一致。
  ctx.save(); ctx.fillStyle = '#fff'; ctx.fillRect(left, top, width, height); ctx.restore();
  ctx.drawImage(image, sx, sy, sw, sh, left, top, width, height);
  return {x:Math.max(0,iw*scale-width),y:Math.max(0,ih*scale-height)};
}

// 保护英文单词与中文行首、行尾标点。超长单词没有合法断点时按字形分行。
function canBreak(a, b) {
  return !/[（《「『“‘【(\[]/u.test(a) && !/[，。、；：？！）】》」』”’…,.!?;:%)\]]/u.test(b)
    && !(/[\p{Script=Latin}\d']/u.test(a) && /[\p{Script=Latin}\d']/u.test(b));
}

function wrap(ctx, paragraphs, width, limit) {
  const lines = [];
  for (const chars of paragraphs) {
    if (lines.length >= limit) return { lines, overflow: true };
    if (!chars.length) lines.push('');
    let start = 0;
    while (start < chars.length) {
      if (lines.length >= limit) return { lines, overflow: true };
      let end = start, last = start, line = '';
      while (end < chars.length) {
        const next = line + chars[end];
        if (ctx.measureText(next).width > width && end > start) break;
        line = next;
        end++;
        if (end === chars.length || canBreak(chars[end - 1], chars[end])) last = end;
      }
      if (last > start) end = last;
      lines.push(chars.slice(start, end).join('').trimEnd());
      start = end;
      while (start < chars.length && /\s/u.test(chars[start])) start++;
    }
  }
  return { lines, overflow: false };
}

function fit(ctx, value, width, font, sizes, maxLines, leading, balance = false) {
  const source = String(value ?? '').trim();
  if (!source) return { lines: [], overflow: false, height: 0 };
  const paragraphs = source.split(/\r\n?|\n/u).map(p => letters(p.trim()));
  let layout, size;
  for (size of sizes) {
    ctx.font = font(size);
    layout = wrap(ctx, paragraphs, width, maxLines);
    if (!layout.overflow) break;
  }
  let { lines, overflow } = layout;
  if (overflow) {
    while (lines.length > 1 && !lines.at(-1)) lines.pop();
    const tail = letters(lines.pop());
    while (tail.length && ctx.measureText(tail.join('') + '…').width > width) tail.pop();
    lines.push(tail.join('').trimEnd() + '…');
  } else if (lines.length > 1 && paragraphs.length === 1) {
    // 避免标题最后一行只剩一两个字。手动分行始终优先。
    const lastWidth = ctx.measureText(lines.at(-1)).width;
    if (balance || lastWidth < width * .25) {
      const ideal = ctx.measureText(source).width / lines.length;
      for (let w = Math.ceil(ideal); w < width; w += size / 2) {
        const trial = wrap(ctx, paragraphs, w, lines.length);
        if (!trial.overflow) { lines = trial.lines; break; }
      }
    }
  }
  const step = Math.round(size * leading);
  return { lines, overflow, step, font: ctx.font, height: step * lines.length };
}

function textBlock(ctx, options, paper) {
  const width = W - MARGIN * 2;
  const headline = size => '600 ' + size + 'px ' + SERIF;
  const sizes = paper ? [88, 82, 76] : [104, 98, 92, 84];
  let title = fit(ctx, options.title, width, headline, sizes, 1, 1.28, true);
  if (title.overflow) title = fit(ctx, options.title, width, headline, sizes, 2, 1.28, true);
  if (title.overflow) title = fit(ctx, options.title, width, headline, [76, 70, 64, 58], 3, 1.28, true);
  const caption = fit(ctx, options.caption, width, size => '400 ' + size + 'px ' + SANS,
    paper ? [39, 36, 33, 30] : [42, 39, 36, 33], 5, 1.56);
  const gap = title.height && caption.height ? 25 : 0;
  const height = title.height + gap + caption.height;
  return {
    height, overflow: title.overflow || caption.overflow,
    draw(top) {
      for (const part of [title, caption]) {
        if (!part.height) continue;
        ctx.font = part.font;
        ctx.fillStyle = paper ? (part === title ? '#282920' : '#515147') : '#fffef9';
        for (const line of part.lines) {
          ctx.fillText(line, MARGIN, top + part.step / 2);
          top += part.step;
        }
        top += gap;
      }
    }
  };
}

function header(ctx, options, paper) {
  const total = Math.max(1, Math.trunc(options.total) || 1);
  const index = Math.max(0, Math.trunc(options.index) || 0);
  const current = String(index + 1).padStart(2, '0');
  const pages = String(total).padStart(2, '0');
  const y = 88;
  ctx.font = '400 38px Georgia, "Times New Roman", serif';
  const lastX = W - MARGIN - ctx.measureText(pages).width;
  const firstX = lastX - 100 - ctx.measureText(current).width;
  ctx.fillStyle = paper ? '#46483d' : '#fffef9';
  ctx.fillText(current, firstX, y);
  ctx.fillText(pages, lastX, y);
  ctx.fillRect(lastX - 80, y, 60, 2);
  ctx.letterSpacing = '4px';
  const kicker = fit(ctx, options.kicker, firstX - MARGIN - 42,
    size => '500 ' + size + 'px ' + SANS, [33, 30, 27], 1, 1);
  if (kicker.lines.length) ctx.fillText(kicker.lines[0], MARGIN, y);
  ctx.letterSpacing = '0px';
  return kicker.overflow;
}

function shade(ctx, from, to, textEdge, strength) {
  const gradient = ctx.createLinearGradient(0, from, 0, to);
  // 用文字边缘定位色阶，长标题向上延伸时首行仍有足够对比度。
  const edge = (textEdge - from) / (to - from);
  for (const [pos, alpha] of [[0, 0], [edge * .34, .09], [edge * .72, .35], [edge, .54], [1, strength]]) {
    gradient.addColorStop(pos, 'rgba(10, 13, 12, ' + alpha + ')');
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, Math.min(from, to), W, Math.abs(from - to));
}

function paint(canvas, image, options = {}) {
  if (!(image?.naturalWidth > 0 && image?.naturalHeight > 0)) throw new Error('图片尚未加载或无法解码');
  const H = options.height || 1440;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const paper = options.style === 'paper';
  ctx.fillStyle = paper ? '#f8f5ed' : '#20231f';
  ctx.fillRect(0, 0, W, H);
  if (options.style === 'plain') {
    return { overflow: false, pan:photo(ctx, image, options, 0, 0, W, H) };
  }
  let pan;
  const block = textBlock(ctx, options, paper);
  if (paper) {
    const room = H - 154 - 80 - block.height - (block.height ? 65 : 0);
    const ratio = image.naturalWidth / image.naturalHeight;
    const height = Math.min(room, W / ratio);
    const width = ratio >= 1 ? Math.min(W, height * ratio) : W;
    const extra = room - height;
    const top = 154 + Math.round(extra * .28);
    pan=photo(ctx, image, options, (W - width) / 2, top, width, height);
    block.draw(top + height + 65 + Math.round(extra * .14));
  } else {
    pan=photo(ctx, image, options, 0, 0, W, H);
    shade(ctx, 340, 0, 98, .66);
    const top = H - 88 - block.height;
    if (block.height) shade(ctx, top - 390, H, top, .86);
    ctx.shadowColor = 'rgba(0,0,0,.28)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    block.draw(top);
  }
  const headerOverflow = header(ctx, options, paper);
  return { overflow: block.overflow || headerOverflow, pan };
}

export { paint };

(() => {
  'use strict';

  const MAX_TEXT = 50000;
  const MAX_DOCX = 64 * 1024 * 1024;
  const MAX_XML = 8 * 1024 * 1024;
  const TOO_LONG = '文稿超过 50,000 字，请分段导入。';
  const DAMAGED = 'DOCX 文件损坏或格式不完整，请用 Word 重新另存为 DOCX。';
  class ImportError extends Error {}
  function check(condition, message = DAMAGED) {
    if (!condition) throw new ImportError(message);
  }

  function decode(bytes, encoding) {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  }

  function plainText(bytes) {
    try {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode(bytes, 'utf-16le');
      if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode(bytes, 'utf-16be');
      try {
        return decode(bytes, 'utf-8');
      } catch {
        return decode(bytes, 'gb18030');
      }
    } catch {
      throw new ImportError('无法识别文本编码，请另存为 UTF-8 后再导入。');
    }
  }

  // Only inspect the ZIP directory and the exact local entry for the main document.
  // Nothing from relationships, embedded media, macros or any other part is opened.
  function documentEntry(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = at => view.getUint16(at, true);
    const u32 = at => view.getUint32(at, true);
    const target = new TextEncoder().encode('word/document.xml');
    const matches = (at, size) => size === target.length && target.every((value, i) => bytes[at + i] === value);
    let end = bytes.length - 22;
    const floor = Math.max(0, end - 0xffff);
    while (end >= floor && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
    check(end >= floor && u32(end + 4) === 0 && u16(end + 8) === u16(end + 10));
    const count = u16(end + 10);
    const directory = u32(end + 16);
    check(directory + u32(end + 12) === end);
    let cursor = directory, entry;
    for (let i = 0; i < count; i++) {
      check(cursor + 46 <= end && u32(cursor) === 0x02014b50);
      const length = u16(cursor + 28);
      if (matches(cursor + 46, length)) {
        check(!entry);
        const flags = u16(cursor + 8), method = u16(cursor + 10);
        const crc = u32(cursor + 16), packed = u32(cursor + 20), size = u32(cursor + 24);
        check(!(flags & 0x41), '无法读取加密的 DOCX，请用 Word 另存为无密码文档。');
        check(method === 0 || method === 8, '不支持此 DOCX 的压缩方式，请用 Word 重新另存。');
        check(size <= MAX_XML && packed <= MAX_XML * 2, 'DOCX 正文数据过大，请精简格式或改用 TXT。');
        const at = u32(cursor + 42);
        check(at + 30 <= directory && u32(at) === 0x04034b50);
        check(u16(at + 6) === flags && u16(at + 8) === method && matches(at + 30, u16(at + 26)));
        if (!(flags & 8)) check(u32(at + 14) === crc && u32(at + 18) === packed && u32(at + 22) === size);
        const start = at + 30 + length + u16(at + 28);
        check(start + packed <= directory);
        entry = { data: bytes.subarray(start, start + packed), size, crc, method };
      }
      cursor += 46 + length + u16(cursor + 30) + u16(cursor + 32);
    }
    check(cursor === end);
    check(entry, 'DOCX 中未找到正文，请用 Word 重新另存。');
    return entry;
  }

  async function inflate(data, size) {
    let decoder;
    try {
      decoder = new DecompressionStream('deflate-raw');
    } catch {
      throw new ImportError('此浏览器无法解压 DOCX，请更新浏览器或改用 TXT。');
    }
    const reader = new Blob([data]).stream().pipeThrough(decoder).getReader();
    const result = new Uint8Array(size);
    let offset = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > size) {
        await reader.cancel();
        throw new ImportError(DAMAGED);
      }
      result.set(value, offset);
      offset += value.length;
    }
    check(offset === size);
    return result;
  }

  function checksum(bytes) {
    let crc = 0xffffffff;
    for (const value of bytes) {
      crc ^= value;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function unescapeText(raw) {
    return raw.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-fA-F]+|#[0-9]+);|&/g, (_, entity) => {
      check(entity);
      if (entity[0] !== '#') return entities[entity];
      const code = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      check(code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff));
      return String.fromCodePoint(code);
    });
  }

  function vanishEnabled(part, prefix) {
    for (const [, name, , value] of part.matchAll(/\s([\w:.-]+)\s*=\s*(["'])([\s\S]*?)\2/g)) {
      if (name === prefix + 'val') return !/^(?:0|false|off)$/i.test(unescapeText(value).trim());
    }
    return true;
  }

  // A non-rendering XML reader. It accepts quoted attributes, comments and character
  // data, never constructs a DOM, and rejects declarations such as DTDs and entities.
  function paragraphs(xml) {
    const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/[\w:.-]+\s*>|<[\w:.-]+(?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*\/?>|[^<]+/y;
    const stack = [], lines = [];
    const ignored = new Set(['drawing', 'pict', 'object', 'del', 'moveFrom', 'txbxContent']);
    let prefix, body = false, hiddenDepth = 0, line = null;
    while (token.lastIndex < xml.length) {
      const match = token.exec(xml);
      check(match);
      const part = match[0];
      if (part.startsWith('<?') || part.startsWith('<!--')) continue;
      if (part[0] !== '<' || part.startsWith('<![CDATA[')) {
        check(stack.length || !part.trim());
        if (line !== null && !hiddenDepth && stack.at(-1) === prefix + 't') {
          line += part[0] === '<' ? part.slice(9, -3) : unescapeText(part);
        }
        continue;
      }
      const closing = part.startsWith('</');
      const name = /^<\/?([\w:.-]+)/.exec(part)[1];
      if (!stack.length) {
        check(prefix === undefined && /^(?:[\w.-]+:)?document$/.test(name));
        prefix = name.slice(0, -'document'.length);
      }
      const tag = name.startsWith(prefix) ? name.slice(prefix.length) : '';
      if (!closing) {
        check(stack.length < 256);
        stack.push(name);
        if (stack.length === 2 && tag === 'body') body = true;
        if (!hiddenDepth && ignored.has(tag)) hiddenDepth = stack.length;
        // A direct r/rPr/vanish hides the enclosing run, including tabs and breaks.
        if (!hiddenDepth && tag === 'vanish' && stack.at(-2) === prefix + 'rPr' &&
            stack.at(-3) === prefix + 'r' && vanishEnabled(part, prefix)) {
          hiddenDepth = stack.length - 2;
        }
        if (body && !hiddenDepth) {
          if (tag === 'p') {
            check(line === null);
            line = '';
          } else if (line !== null && stack.at(-2) === prefix + 'r') {
            if (tag === 'tab') line += '\t';
            if (tag === 'br' || tag === 'cr') line += '\n';
          }
        }
        if (!part.endsWith('/>')) continue;
      }
      check(stack.pop() === name);
      if (tag === 'p' && body && !hiddenDepth) {
        check(lines.length <= MAX_TEXT, TOO_LONG);
        lines.push(line);
        line = null;
      }
      if (stack.length < hiddenDepth) hiddenDepth = 0;
      if (stack.length === 1 && tag === 'body') body = false;
    }
    check(prefix !== undefined && !stack.length);
    return lines.join('\n');
  }

  async function readText(file) {
    const type = /\.(txt|md|docx)$/i.exec(file?.name)?.[1].toLowerCase();
    check(type, '仅支持 TXT、MD 和 DOCX 格式。');
    const word = type === 'docx';
    const limit = word ? MAX_DOCX : MAX_TEXT * 4 + 3;
    const tooBig = word ? 'DOCX 文件超过 64 MB，请压缩图片或改用 TXT。' : TOO_LONG;
    check(file.size <= limit, tooBig);
    let bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      throw new ImportError('文件读取失败，请确认文件可用后重试。');
    }
    check(bytes.length <= limit, tooBig);
    let text;
    if (word) {
      try {
        const { data, method, size, crc } = documentEntry(bytes);
        const xml = method === 8 ? await inflate(data, size) : data;
        check(xml.length === size && checksum(xml) === crc);
        text = paragraphs(decode(xml, 'utf-8'));
      } catch (error) {
        if (error instanceof ImportError) throw error;
        throw new ImportError(DAMAGED);
      }
    } else {
      text = plainText(bytes);
    }
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    check(!/[\x00-\x08\x0b\x0e-\x1f]/.test(text), '文本含有无法识别的字符，请检查文件编码。');
    check(text.trim(), '文件中没有可读取的正文。');
    check(text.length <= MAX_TEXT * 2 && Array.from(text).length <= MAX_TEXT, TOO_LONG);
    return text;
  }

  globalThis.StudioImport = Object.freeze({ readText });
})();

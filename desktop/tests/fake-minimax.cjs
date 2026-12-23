'use strict';
// 按官方文档格式回应的假服务，只在本机测试用。每个字 0.2 秒，逗号停 0.3 秒。
const http = require('node:http');
function wav(text) {
  const rate = 32000, words = []; let t = .1; const parts = [];
  for (const c of text.split(/(<#[\d.]+#>)/).flatMap(x => /^<#/.test(x) ? [+x.slice(2, -2)] : [...x])) { if (typeof c === 'number') { t += c; continue; } if (/[\p{L}\p{N}]/u.test(c)) { words.push({ word: c, time_begin: t * 1000, time_end: (t + .2) * 1000 }); parts.push([t, t + .2]); t += .2; } else if (/[，。！？、：,]/u.test(c)) t += .3; }
  const n = Math.round((t + .1) * rate), b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(0xffffffff, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(0xffffffff, 40);
  for (const [a, z] of parts) for (let i = Math.round(a * rate); i < z * rate; i++) b.writeInt16LE(Math.round(Math.sin(i / 20) * 9000), 44 + i * 2);
  return { b, words };
}
function start(state = {}) {
  Object.assign(state, { asked: [], keys: [], links: 0, fail: null, balance: true, ...state }); const subs = new Map();
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', d => { raw += d; }); req.on('end', () => {
      const send = x => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(x)); }, bad = (c, m = 'x') => send({ data: null, base_resp: { status_code: c, status_msg: m } });
      if (req.method === 'GET') { state.links++; if (req.headers.authorization) state.leaked = true; return send(subs.get(req.url) || []); }
      state.keys.push(req.headers.authorization); if (!['Bearer good-key', 'Bearer other-key'].includes(req.headers.authorization)) return bad(1004, 'login fail');
      const body = JSON.parse(raw);
      if (req.url === '/v1/get_voice') return send({ system_voice: [], voice_cloning: [{ voice_id: 'my-own-1', description: [] }], voice_generation: null, base_resp: { status_code: 0 } });
      state.asked.push(body); if (state.hang) return; const code = state.fail?.(body, state.asked.length); if (code) return bad(code); if (!state.balance) return bad(1008);
      const { b, words } = wav(body.text), url = '/s/' + state.asked.length; subs.set(url, [{ text: body.text, time_begin: 0, time_end: 1, timestamped_words: words }]);
      send({ data: { audio: b.toString('hex'), subtitle_file: state.noWords ? undefined : `http://127.0.0.1:${server.address().port}${url}`, status: 2 }, extra_info: { usage_characters: 9 }, base_resp: { status_code: 0, status_msg: 'success' } });
    });
  });
  return new Promise(go => server.listen(0, '127.0.0.1', () => go({ state, host: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } })));
}
module.exports = { start, wav };

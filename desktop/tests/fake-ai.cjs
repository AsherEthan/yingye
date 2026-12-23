'use strict';
// 按 OpenAI 兼容格式和 Anthropic 格式回应的假服务，只在本机测试用。
const http = require('node:http');
const DRAFT = { xhs: { title: '早起的好处', body: '早起半小时，先做最难的事。', tags: '#早起 #效率' }, wechat: { title: '早起半小时', body: '早起半小时，先做**最难**的事。' } };
function start(state = {}) {
  Object.assign(state, { asked: [], keys: [], models: ['text-embedding-9', 'deepseek-flash', 'deepseek-v4-pro'], answer: JSON.stringify(DRAFT), ...state });
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', d => { raw += d; }); req.on('end', () => {
      const send = (x, code = 200, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(x)); }, token = req.headers['x-api-key'] || (req.headers.authorization || '').slice(7); state.keys.push(token);
      if (state.redirect) return send({}, 302, { location: state.redirect });
      if (state.open ? false : token !== 'good-key') return send({ error: { message: `Your api key: ${token} is invalid`, type: 'authentication_error' } }, 401);
      if (req.url.startsWith('/models')) return state.noList ? send({}, 404) : send({ data: state.models.map(id => ({ id })) });
      const body = JSON.parse(raw); state.asked.push({ url: req.url, body, headers: req.headers }); if (state.hang) return;
      if (state.fail) return send(state.fail.body, state.fail.status);
      if (req.url === '/messages') return send({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: state.answer }], stop_reason: state.stop || 'end_turn' });
      send({ choices: [{ message: { content: state.answer }, finish_reason: state.stop || 'stop' }] });
    });
  });
  return new Promise(go => server.listen(0, '127.0.0.1', () => go({ state, host: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } })));
}
module.exports = { start, DRAFT };

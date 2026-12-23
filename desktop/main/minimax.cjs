'use strict';
// MiniMax 云端配音。只发送要朗读的句子和音色设置；密钥用系统加密保存，不回传给界面。
// 接口依据：platform.minimax.cn/docs/api-reference/speech-t2a-http（2026-12 核对）。
const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto');
const { wire, spoken, listen, MOODS } = require('../core/video.cjs');
const HOSTS = { cn: 'https://api.minimax.cn', intl: 'https://api.minimax.io' };
const MODELS = { 'speech-2.8-hd': '高清', 'speech-2.8-turbo': '经济' };
const M = 'Chinese (Mandarin)_';
const VOICES = [
  [M + 'Reliable_Executive', '沉稳高管 · 男'], [M + 'Gentleman', '温润男声'], [M + 'Male_Announcer', '播报男声'], [M + 'Radio_Host', '电台男主播'], [M + 'Lyrical_Voice', '抒情男声'], [M + 'Sincere_Adult', '真诚青年 · 男'], [M + 'Gentle_Youth', '温润青年 · 男'], ['male-qn-jingying', '精英青年 · 男'],
  [M + 'News_Anchor', '新闻女声'], [M + 'Wise_Women', '阅历姐姐 · 女'], [M + 'Gentle_Senior', '温柔学姐 · 女'], [M + 'Sweet_Lady', '甜美女声'], [M + 'Warm_Bestie', '温暖闺蜜 · 女'], ['female-chengshu', '成熟女性'], ['female-yujie', '御姐 · 女'], ['danya_xuejie', '淡雅学姐 · 女'],
  ['Cantonese_ProfessionalHost (M)', '粤语专业男主持'], ['Cantonese_ProfessionalHost (F)', '粤语专业女主持']
];
const BUSY = new Set([1000, 1001, 1002, 1024, 1033, 1039, 1041, 1045, 2045, 2046, 2047, 2064, 2066]);
// HALT 表示后面的句子也一定做不了，批量出片要整体停下。
const FATAL = { 1004: 'MiniMax 密钥无效，请在设置里重新填写，并确认选对了国内或国际平台', 2049: 'MiniMax 密钥无效，请在设置里重新填写，并确认选对了国内或国际平台', 1008: 'MiniMax 账户余额不足，请充值后重试', 2053: 'MiniMax 积分不足，请充值后重试', 2067: 'MiniMax 套餐额度已用完', 2056: 'MiniMax 套餐当前时段的额度已用完', 2061: '当前 MiniMax 套餐不支持这个模型，请在设置里换一个', 2068: '当前 MiniMax 套餐不支持这个模型，请在设置里换一个', 2022: '当前 MiniMax 账户不能使用这个模型，请在设置里换一个', 2069: '这个 MiniMax 模型已下线，请在设置里换一个' };
const LOCAL = { 1026: '这句被 MiniMax 判为敏感内容，请改写', 1027: '这句被 MiniMax 判为敏感内容，请改写', 1042: '这句里特殊字符太多', 2042: '这个音色不属于当前账户，请换一个', 2043: '当前模型不支持这个音色，请换一个', 2054: '这个音色已经不存在，请换一个', 20132: '这个音色不能使用，请换一个' };
// 这些情况请求肯定没送到，可以放心再试。其余断开和超时，MiniMax 可能已经合成并计费，不自动重发。
const UNSENT = /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED|ERR_ADDRESS_UNREACHABLE|ERR_PROXY_CONNECTION_FAILED/;
const fault = (message, code) => Object.assign(new Error(message), code && { code });

// 只认带文件头的 16 位录音；流式写出的文件头长度可能不准，以实际数据为准。
function readWav(buf) {
  if (buf.length < 44 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') throw new Error('录音格式不对');
  let rate = 0, channels = 1, bits = 16;
  for (let p = 12; p + 8 <= buf.length;) {
    const id = buf.toString('latin1', p, p + 4), size = buf.readUInt32LE(p + 4), at = p + 8;
    if (id === 'fmt ') { channels = buf.readUInt16LE(at + 2); rate = buf.readUInt32LE(at + 4); bits = buf.readUInt16LE(at + 14); }
    if (id === 'data') {
      if (!rate || bits !== 16 || !channels) throw new Error('录音格式不对');
      const n = Math.floor(Math.min(size, buf.length - at) / 2 / channels), samples = new Float32Array(n);
      for (let i = 0; i < n; i++) samples[i] = buf.readInt16LE(at + i * 2 * channels) / 32768;
      return { samples, rate };
    }
    p = at + size + (size & 1);
  }
  throw new Error('录音是空的');
}
// 逐词时间，单位换成秒。结构有出入时宁可不用，改按停顿推算。
function readWords(data) {
  const list = Array.isArray(data) ? data : data?.subtitles || [];
  const words = list.flatMap(s => s?.timestamped_words || []).map(w => ({ text: String(w.word ?? ''), start: w.time_begin / 1000, end: w.time_end / 1000 })).filter(w => w.text && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start);
  // 指定过读音的词会按每个音重复返回整个词，并成一条，否则字会对错位置。
  return words.reduce((out, w) => { const last = out.at(-1); if (last && w.text.length > 1 && last.text === w.text && w.start - last.end < .05) last.end = w.end; else out.push(w); return out; }, []);
}
// 读法可以写同音字，也可以写带声调的拼音，如 chu3 li3。斜杠和括号是接口的分隔符，去掉。
const toneOf = ({ from, to }) => { const say = to.trim().split(/\s+/); return from.replace(/\//g, '') + '/' + (say.every(x => /^[a-zü]+[1-5]$/i.test(x)) ? say.map(x => `(${x.toLowerCase()})`).join('') : to.replace(/[/()]/g, '').trim()); };
const okSay = say => Array.isArray(say) && say.length > 0 && say.length <= 600 && say.every((x, i) => typeof x === 'string' ? spoken(x) > 0 : typeof x === 'number' && x >= .01 && x <= 20 && typeof say[i - 1] === 'string' && typeof say[i + 1] === 'string');

function createMinimax({ dir, fetch, secret, host, pause = ms => new Promise(r => setTimeout(r, ms)), wait = 120000 }) {
  const file = path.join(dir, 'minimax.json'), store = path.join(dir, 'voice-cache'), going = new Map(), sent = [];
  let conf = {}, limit = 20;
  try { conf = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const key = () => { try { return conf.key ? secret.decrypt(Buffer.from(conf.key, 'base64')) : ''; } catch { return ''; } }, sha = x => createHash('sha256').update(x).digest('hex');
  const ready = () => !!key(), model = () => MODELS[conf.model] ? conf.model : 'speech-2.8-hd', region = () => HOSTS[conf.region] ? conf.region : 'cn';
  function write(next) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(next)); fs.renameSync(file + '.tmp', file); conf = next; }
  async function post(where, body, { token, base, paid }) {
    let res, data;
    try { res = await fetch(base + where, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(wait) }); data = await res.json().catch(() => null); }
    catch (error) { const unsent = UNSENT.test(`${error.message} ${error.code} ${error.cause?.code}`); throw Object.assign(fault(unsent || !paid ? '连不上 MiniMax，请检查网络后重试' : '没有等到 MiniMax 的回应，这句可能已经计费。请检查网络后重试', 'VOICE_HALT'), { again: unsent, cause: error }); }
    const status = data?.base_resp?.status_code;
    if (status === 0) return data;
    if (status === undefined) { if (res.status === 401 || res.status === 403) throw fault(FATAL[1004], 'VOICE_HALT'); throw Object.assign(fault(`MiniMax 没有正常返回（${res.status}），请过一会儿重试`, 'VOICE_HALT'), { again: res.status === 429, slow: res.status === 429 }); }
    if (FATAL[status]) throw fault(FATAL[status], 'VOICE_HALT');
    if (LOCAL[status]) throw fault(LOCAL[status]);
    if (BUSY.has(status)) throw Object.assign(fault('MiniMax 现在太忙或请求太频繁，请过一会儿重试', 'VOICE_HALT'), { again: status !== 1000 && status !== 1001, slow: [1002, 1039, 2045].includes(status) });
    throw fault(`MiniMax 没有完成这句（${status}：${String(data.base_resp.status_msg || '').slice(0, 80)}）`);
  }
  // 官方限制：免费账户每分钟 10 次，充值账户 20 次。到了就等，不硬撞。
  async function turn(check) {
    for (;;) { check(); const now = Date.now(); while (sent.length && now - sent[0] >= 60000) sent.shift(); if (sent.length < limit) { sent.push(now); return; } await pause(sent[0] + 60050 - now); }
  }
  async function retry(task, check) {
    for (let i = 0; ; i++) {
      await turn(check);
      try { return await task(); } catch (error) { if (!error.again || i >= 3) throw error; if (error.slow) limit = 10; await pause(error.slow ? 15000 : 1500 * 2 ** i); }
    }
  }
  function keep(name, wav, words) {
    // 校验值一起存，半截的录音不会被当成好的用。
    try {
      fs.mkdirSync(store, { recursive: true }); fs.writeFileSync(path.join(store, name + '.json'), JSON.stringify({ sum: sha(wav), words })); fs.writeFileSync(path.join(store, name + '.wav.tmp'), wav); fs.renameSync(path.join(store, name + '.wav.tmp'), path.join(store, name + '.wav'));
      const all = fs.readdirSync(store).filter(f => f.endsWith('.wav')); if (all.length <= 1000) return;
      const old = all.map(f => ({ f, t: fs.statSync(path.join(store, f)).mtimeMs })).sort((a, b) => a.t - b.t).slice(0, all.length - 900);
      for (const { f } of old) for (const x of [f, f.replace(/wav$/, 'json')]) try { fs.unlinkSync(path.join(store, x)); } catch (error) { if (error.code !== 'ENOENT') throw error; } // rmSync 遇到中文路径会悄悄不删
    } catch (error) { console.error('配音没有存下来', error.message); }
  }
  function clip(wav, words) { const { samples, rate } = readWav(wav), heard = listen(samples, rate); if (!heard) throw new Error('没有生成声音'); return { samples, rate, ...heard, ...(words.length && { words }) }; }
  async function make(text, voice, speed, name, use, check, { mood, dict, pitch }) {
    try { const wav = fs.readFileSync(path.join(store, name + '.wav')), { sum, words } = JSON.parse(fs.readFileSync(path.join(store, name + '.json'), 'utf8')); if (sum !== sha(wav)) throw new Error('录音不完整'); const got = clip(wav, words); fs.utimesSync(path.join(store, name + '.wav'), new Date(), new Date()); return got; } catch {}
    if (!use.token) throw fault('还没有填 MiniMax 密钥，请先到设置里填写', 'VOICE_HALT');
    const data = await retry(() => post('/v1/t2a_v2', {
      model: use.model, text, stream: false, output_format: 'hex', language_boost: voice.startsWith('Cantonese') ? 'Chinese,Yue' : 'auto', text_normalization_mode: 'basic',
      voice_setting: { voice_id: voice, speed, vol: 1, pitch, ...(mood && { emotion: mood }) }, ...(dict.length && { pronunciation_dict: { tone: dict } }), audio_setting: { sample_rate: 32000, format: 'wav', channel: 1 }, subtitle_enable: true, subtitle_type: 'word'
    }, { ...use, paid: true }), check);
    const wav = Buffer.from(data.data?.audio || '', 'hex'); let words = [];
    // 时间戳拿不到不影响出声，只是同步改用推算。下载地址不带密钥。
    try { const link = new URL(data.data.subtitle_file); if (link.protocol === 'https:' || host) words = readWords(await (await fetch(link.href, { signal: AbortSignal.timeout(20000) })).json()); } catch (error) { console.error('没有取到逐词时间', error.message); }
    const got = clip(wav, words); keep(name, wav, words); return got;
  }
  // say 是文字和停顿秒数交替的列表；mood 语气，dict 读法，take 大于 0 表示同一句再配一版。
  function speak({ text, say = [text], voice, speed, job, mood = '', dict = [], take = '', pitch = 0 }) {
    const id = String(voice).slice(3);
    if (!okSay(say) || say.join('').length > 3000 || (mood && !MOODS[mood]) || !Array.isArray(dict) || !id || id.length > 200 || !(speed >= .7 && speed <= 1.4) || !(Number.isInteger(pitch) && Math.abs(pitch) <= 12)) return Promise.reject(new Error('配音内容或设置无效。'));
    // 排队期间改了设置，也按开始时的密钥和模型做完。自己的声音只在同一个密钥下复用，免得两个账户同名串音。
    const use = { token: key(), base: host || HOSTS[region()], model: model() }, own = VOICES.some(v => v[0] === id) ? '' : sha(use.token);
    const sent = wire(say), tones = dict.filter(d => d?.from && d?.to).map(toneOf), extra = mood || tones.length || take || pitch ? [{ mood, tones, take: String(take), ...(pitch && { pitch }) }] : [], said = say.filter(x => typeof x === 'string').join('').trim();
    const name = sha(JSON.stringify([region(), use.model, id, speed, sent, own, ...extra])).slice(0, 40), user = job || Symbol('job');
    if (going.has(name)) going.get(name).users.add(user);
    else {
      // 没人要了就不再发请求；已经发出的让它做完并存下，下次不用再花钱。
      const entry = { users: new Set([user]) }, check = () => { if (!entry.users.size) { going.delete(name); throw new Error('已取消'); } };
      going.set(name, entry); entry.result = make(sent, id, speed, name, use, check, { mood, dict: tones, pitch }).catch(error => { throw fault(`「${said.slice(0, 14)}${said.length > 14 ? '…' : ''}」没有配成：${error.message}。`, error.code); });
      entry.result.catch(() => {}).finally(() => { if (going.get(name) === entry) going.delete(name); });
    }
    return going.get(name).result;
  }
  const stop = job => { for (const entry of going.values()) entry.users.delete(job); };
  // 填密钥时先查一次音色：不收费，既验证密钥，也带回自己复刻的声音。
  async function save(input) {
    const next = { ...conf, region: HOSTS[input?.region] ? input.region : 'cn', model: MODELS[input?.model] ? input.model : 'speech-2.8-hd' }, typed = String(input?.key || '').trim();
    if (typed && (/[^\x21-\x7e]/.test(typed) || typed.length > 4000)) throw new Error('密钥里有空格或中文，请重新复制。');
    if (!typed && !ready()) throw new Error('请先填写密钥。');
    if (typed && !secret.available()) throw new Error('这台电脑的加密功能不可用，为了安全没有保存密钥。');
    const got = await post('/v1/get_voice', { voice_type: 'all' }, { token: typed || key(), base: host || HOSTS[next.region] });
    const mine = (list, kind) => (list || []).map(v => ({ id: String(v.voice_id || ''), name: `${v.voice_name || v.voice_id} · ${kind}` })).filter(v => v.id && v.id.length <= 200);
    next.mine = [...mine(got.voice_cloning, '我的复刻'), ...mine(got.voice_generation, '我设计的')].slice(0, 200);
    if (typed) next.key = secret.encrypt(typed).toString('base64');
    limit = 20; write(next); return status();
  }
  const status = () => ({ ready: ready(), region: region(), model: model(), models: MODELS, mine: (conf.mine || []).length });
  const voices = () => ready() ? [...(conf.mine || []).map(v => ({ id: 'mm:' + v.id, name: v.name, group: 'MiniMax · 我的声音' })), ...VOICES.map(([id, name]) => ({ id: 'mm:' + id, name, group: 'MiniMax' }))] : [];
  return { speak, stop, save, status, voices, remove() { write({ region: conf.region, model: conf.model }); return status(); } };
}
module.exports = { createMinimax, readWav, readWords };

// 设置里的「AI 服务」页：写稿用谁、配音用谁。平时只看到选服务、填密钥、选模型，其余收在「更多选项」。
import { S } from './state.js';
import { call } from './bridge.js';
import { $, esc, icon, toast } from './ui.js';

let picked = '';
const at = id => S.info.ai.services.find(s => s.id === id), opt = (v, n, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(n)}</option>`;
function writer() {
  const ai = S.info.ai, s = at(picked), on = s && ai.use === s.id && s.linked;
  const known = s?.models?.includes(s.model);
  return `<label for="ai-use">AI 写稿</label><p class="${ai.ready ? 'green' : 'muted'}">${ai.ready ? `正在用：${esc(ai.name)}${ai.model ? `　${esc(ai.model)}` : ''}` : '可选。连上后，制作页的「AI 写稿」会帮你写小红书和公众号候选稿。'}</p>
    <select id="ai-use"><option value="">选择服务…</option>${ai.services.map(x => opt(x.id, x.name + (x.linked && !x.local ? '（已连接）' : ''), x.id === picked)).join('')}</select>
    ${!s ? '' : s.local ? (on ? '' : '<div class="row"><button type="button" class="btn small" data-ai="connect">用它写稿</button></div>') : `
    ${s.id === 'custom' ? `<input type="text" id="ai-base" value="${esc(s.base)}" placeholder="接口地址，例如 https://example.com/v1" aria-label="接口地址" spellcheck="false">` : ''}
    <div class="row">${s.id === 'ollama' ? '<span class="grow muted">在本机运行，文字不会离开这台电脑。请先打开 Ollama。</span>' : `<input type="password" id="ai-key" class="grow" autocomplete="off" placeholder="${s.hasKey ? '密钥已加密保存，要更换再填' : s.keyless ? '粘贴 API Key（没有就不填）' : '粘贴 API Key'}" aria-label="${esc(s.name)} 密钥">`}
      <button type="button" class="btn small" data-ai="connect">${on ? '重新连接' : s.linked ? '用它写稿' : '连接'}</button>${s.linked ? '<button type="button" class="link plain" data-ai="remove">移除</button>' : ''}</div>
    ${s.site && !s.linked ? `<small>还没有密钥？<button type="button" class="link" data-ai="site">到官网申请</button>　连接不收费，写稿按对方的价格收费。</small>` : ''}
    ${on ? `<div class="row"><span>模型</span>${s.models.length ? `<select id="ai-model" class="grow" aria-label="写稿模型">${s.models.map(m => opt(m, m, m === s.model)).join('')}<option value="" ${s.model && !known ? 'selected' : ''}>手动填写…</option></select>` : ''}
      <input type="text" id="ai-name" class="grow" value="${esc(known ? '' : s.model)}" placeholder="模型名" aria-label="手动填写模型名" spellcheck="false" ${s.models.length && (known || !s.model) ? 'hidden' : ''}>
      <button type="button" class="btn small" data-ai="test">试一下</button></div>` : ''}`}
    ${ai.use ? `<details class="fold" id="ai-more"><summary>更多选项</summary><div class="outset">
      <div class="field"><label for="ai-note">每次都带上的写作要求</label><textarea id="ai-note" rows="2" maxlength="600" placeholder="例如：语气平实，少用感叹号">${esc(ai.instruction)}</textarea></div>
      <div class="field"><label for="ai-wait">最长等多久</label><select id="ai-wait">${ai.waits.map(n => opt(n, `${n / 60} 分钟`, n === ai.wait)).join('')}</select></div>
      ${s && !s.local && s.id !== 'custom' ? `<div class="field"><label for="ai-base">接口地址</label><input type="text" id="ai-base" value="${esc(s.base)}" spellcheck="false"><small>一般不用改。改了要再填一次密钥，然后点「重新连接」。</small></div>` : ''}</div></details>` : ''}`;
}
export function html() {
  const mm = S.info.minimax; picked = S.info.ai.use;
  return `<div class="field" id="ai-write">${writer()}</div>
    <div class="field"><label for="mm-key">AI 配音（MiniMax）</label><p class="${mm.ready ? 'green' : 'muted'}">${mm.ready ? `已连接${mm.mine ? `，找到 ${mm.mine} 个自己的声音` : ''}。新做的视频默认用 MiniMax。` : '可选。不填就用本机声音，不收费。填了以后，新做的视频默认用 MiniMax，旁白文字会发给它，按字数收费。'}</p>
      <input type="password" id="mm-key" autocomplete="off" placeholder="${mm.ready ? '密钥已加密保存，要更换再填' : '粘贴 API Key'}" aria-label="MiniMax 密钥">
      <div class="row"><select id="mm-region" aria-label="平台">${opt('cn', '国内平台 minimax.cn', mm.region === 'cn')}${opt('intl', '国际平台 minimax.io', mm.region === 'intl')}</select>
      <select id="mm-model" aria-label="模型">${Object.entries(mm.models).map(([k, n]) => opt(k, `${n} ${k}`, k === mm.model)).join('')}</select>
      <button type="button" class="btn small" data-act="minimaxSave">保存并验证</button>${mm.ready ? '<button type="button" class="link plain" data-act="minimaxRemove">移除</button>' : ''}</div></div>
    <small>${icon('ShieldCheck')} 密钥加密存在这台电脑上，不会写进作品，也不会跟着软件拷走。</small>`;
}
export function mount() {
  const box = $('ai-write'); let pending = Promise.resolve();
  const draw = () => { const open = $('ai-more')?.open; box.innerHTML = writer(); if (open && $('ai-more')) $('ai-more').open = true; };
  const save = input => { pending = pending.then(async () => { S.info.ai = await call('aiChoose', input); }).catch(error => toast(error.message, 6000)); return pending; };
  box.onchange = event => {
    const { id, value } = event.target;
    if (id === 'ai-use') { picked = value; draw(); }
    if (id === 'ai-model') { if (value) save({ model: value }).then(draw); else { $('ai-name').hidden = false; $('ai-name').focus(); } }
    if (id === 'ai-name' && value.trim()) save({ model: value }).then(() => { if (!at(picked)?.models.length) return; draw(); });
    if (id === 'ai-note') save({ instruction: value });
    if (id === 'ai-wait') save({ wait: +value });
  };
  box.onclick = async event => {
    const el = event.target.closest('[data-ai]'); if (!el || el.disabled) return;
    const word = el.textContent, busy = text => { el.disabled = true; el.textContent = text; };
    try {
      if (el.dataset.ai === 'site') return await call('openPost', at(picked).site);
      if (el.dataset.ai === 'connect') { busy('正在连接…'); S.info.ai = await call('aiConnect', { service: picked, key: $('ai-key')?.value || '', base: $('ai-base')?.value || '' }); draw(); toast(S.info.ai.ready ? '已连接，可以用「AI 写稿」了' : '已连接，请再填一个模型名'); }
      if (el.dataset.ai === 'remove') { S.info.ai = await call('aiRemove', picked); draw(); toast('密钥已移除'); }
      if (el.dataset.ai === 'test') { busy('正在试…'); await pending; const { seconds } = await call('aiTest'); toast(`能用，${seconds} 秒回答`); el.disabled = false; el.textContent = word; }
    } catch (error) { toast(error.message, 6000); el.disabled = false; el.textContent = word; }
  };
  return () => pending;
}

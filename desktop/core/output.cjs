'use strict';
// 导出选项、文件命名和发布文案。界面、出片和主进程共用。
const QUALITY = { small: { name: '省空间', hint: '文件最小，传得快', rate: 3e6 }, normal: { name: '标准', hint: '适合各平台上传', rate: 6e6 }, high: { name: '高清', hint: '照片多时细节更好，文件更大', rate: 12e6 } };
const COVERS = { '9x16': { name: '竖版 9:16', hint: '和视频一样大', file: '封面', width: 1080, height: 1920 }, '3x4': { name: '竖版 3:4', hint: '小红书、抖音主页常用', file: '封面3比4', width: 1080, height: 1440 }, '1x1': { name: '方形 1:1', hint: '', file: '封面1比1', width: 1080, height: 1080 }, '4x3': { name: '横版 4:3', hint: '', file: '封面4比3', width: 1440, height: 1080 } };
// 各平台标题字数，来自公开教程，会变，只用来提醒。
const TITLES = { dy: ['抖音', 1, 30], xhs: ['小红书', 1, 20], sph: ['视频号短标题', 6, 16] };
const LOOKS = { disc: '红圆', red: '红底', night: '黑底', paper: '留白', photo: '照片' };
const DEFAULTS = { cover: 'disc', quality: 'normal', fps: 30, burn: true, covers: ['9x16', '3x4'], srt: true, text: true, voice: false, order: 'title', open: false };
function cleanOutput(x) {
  const o = x && typeof x === 'object' ? x : {}, flag = k => typeof o[k] === 'boolean' ? o[k] : DEFAULTS[k];
  // 作品库要用竖版封面，始终导出。
  const covers = Array.isArray(o.covers) ? Object.keys(COVERS).filter(k => k === '9x16' || o.covers.includes(k)) : [...DEFAULTS.covers];
  return { cover: Object.hasOwn(LOOKS, o.cover) ? o.cover : DEFAULTS.cover, quality: Object.hasOwn(QUALITY, o.quality) ? o.quality : DEFAULTS.quality, fps: o.fps === 60 ? 60 : 30, burn: flag('burn'), covers, srt: flag('srt'), text: flag('text'), voice: flag('voice'), order: o.order === 'date' ? 'date' : 'title', open: flag('open') };
}
// 标题里的 Markdown 记号和 Windows 不允许的字符都去掉，太长截短。
function fileName(title) {
  const name = [...String(title ?? '').replace(/^[#>*\s]+|\*\*/g, '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ')].slice(0, 30).join('').replace(/^[. ]+|[. ]+$/g, '');
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? '_' + name : name || '作品';
}
const two = n => String(n).padStart(2, '0');
function folderName(title, date, order = 'title') {
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}${two(date.getMinutes())}`;
  return order === 'date' ? `${day} ${fileName(title)}` : `${fileName(title)} ${day}`;
}
// 各平台可以单独写标题，没写就用片名。
const titleOf = (title, titles, site) => String(titles?.[site] || '').trim() || String(title || '').trim();
const titleFit = (text, site) => { const n = [...text].length, [, min, max] = TITLES[site]; return { n, min, max, ok: n >= min && n <= max }; };
const titlesOf = (title, titles) => { const own = Object.keys(TITLES).filter(k => titleOf(title, titles, k) !== String(title || '').trim()); return [['标题', title], ...own.map(k => [TITLES[k][0].replace('短标题', '') + '标题', titleOf(title, titles, k)])]; };
const postOf = ({ title, titles, tags, summary, body }) => [...titlesOf(title, titles), ['话题', tags], ['简介', summary], ['正文', body]].filter(([, t]) => String(t || '').trim()).map(([k, t]) => `【${k}】\n${t.trim()}`).join('\n\n');
module.exports = { LOOKS, QUALITY, COVERS, TITLES, cleanOutput, fileName, folderName, titleOf, titleFit, titlesOf, postOf };

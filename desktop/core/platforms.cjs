'use strict';
// 界面和出图共用的平台信息。发布限制的检查在 review.cjs。
const ORDER = ['xhs', 'wx', 'dy', 'x', 'ig', 'tt'];
const PLATFORMS = {
  xhs: { name: '小红书', kind: 'gallery', lang: 'zh', width: 1080, height: 1440, brand: true, how: '按编号上传，复制标题、正文和话题' },
  wx: { name: '公众号', kind: 'article', lang: 'zh', brand: false, how: '打开图文排版.html 复制到编辑器，图片丢失时从配图文件夹上传' },
  dy: { name: '抖音', kind: 'gallery', lang: 'zh', width: 1080, height: 1440, brand: true, how: '选择图文，按编号上传' },
  x: { name: 'X', kind: 'post', lang: 'en', brand: false, how: '粘贴正文，按编号添加图片' },
  ig: { name: 'Instagram', kind: 'gallery', lang: 'en', width: 1080, height: 1350, brand: true, how: '图片已是 4:5，说明文字整段粘贴' },
  tt: { name: 'TikTok', kind: 'gallery', lang: 'en', width: 1080, height: 1440, brand: false, how: '选择照片模式，按编号上传' }
};
const STYLES = { cinema: '沉浸', paper: '留白', plain: '纯图' };
// 竖版视频发到哪里。视频号只发视频，所以不在图文平台里。
const VIDEO_SITES = { dy: '抖音', xhs: '小红书', sph: '视频号', wx: '公众号', tt: 'TikTok', ig: 'Instagram', x: 'X' };
// 文稿里用 **词** 标重点，只有公众号会显示成加粗，其他地方去掉星号。
const BOLD = /\*\*(?=\S)([^*\n]*[^*\s])\*\*/g, unmark = text => String(text ?? '').replace(BOLD, '$1');
module.exports = { BOLD, unmark, ORDER, PLATFORMS, STYLES, VIDEO_SITES };

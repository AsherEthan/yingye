'use strict';
const fs = require('node:fs/promises'), path = require('node:path');
const LIMIT = 1024 ** 3;
// 先写进临时目录，全部成功再改名，不会留下半截视频。
// assetIds 是片子里实际用到的照片。成片期间分镜可能又改过，所以不能只看作品现在的分镜。
async function exportVideo({ project, exportRoot, files, assetIds }) {
  if (!Array.isArray(assetIds)) throw new Error('缺少片子用到的照片清单。');
  const used = assetIds.map(id => Object.hasOwn(project.assets, id) ? project.assets[id] : null);
  if (used.some(a => !a)) throw new Error('片子里有照片已经从作品中删除，请换一张再导出。');
  if (used.some(a => a.publicOk === false)) throw new Error('视频里有图片标为不可公开，请先换掉。');
  if (!Array.isArray(files) || !files.length || files.some(f => !/^[^\\/:*?"<>|.][^\\/:*?"<>|]{0,40}\.(mp4|jpg|srt|txt)$/.test(f.name) || !(typeof f.bytes === 'string' || f.bytes instanceof Uint8Array) || f.bytes.length > LIMIT)) throw new Error('视频文件无效。');
  const d = new Date(), two = n => String(n).padStart(2, '0'), stamp = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  const name = String(project.name || '作品').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+|[. ]+$/g, '_').slice(0, 60) || '作品';
  await fs.mkdir(exportRoot, { recursive: true });
  const temp = await fs.mkdtemp(path.join(exportRoot, '.export-'));
  try {
    for (const f of files) await fs.writeFile(path.join(temp, f.name), f.bytes, { flag: 'wx' });
    for (let i = 1; ; i++) {
      const dir = path.join(exportRoot, `${name}_视频_${stamp}${i > 1 ? '_' + i : ''}`);
      if (await fs.stat(dir).catch(() => null)) continue;
      // 同一秒导出同名作品时，别人可能刚占了这个名字，换下一个编号。
      try { await fs.rename(temp, dir); } catch (error) { if (i < 50 && await fs.stat(dir).catch(() => null)) continue; throw error; }
      return { dir };
    }
  } catch (error) { await fs.rm(temp, { recursive: true, force: true, maxRetries: 4 }).catch(() => {}); throw error; }
}
module.exports = { exportVideo };

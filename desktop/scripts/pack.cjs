'use strict';
// 打成免安装的 Windows 文件夹：release/映页-win32-x64/映页.exe
// 旧版正开着、换不掉时：node scripts/pack.cjs 新版，会放到 release/新版/。
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..'), at = (...p) => path.join(root, ...p);

// ICO 容器里直接放 256px PNG，Windows Vista 之后都支持。
const png = fs.readFileSync(at('renderer/icon.png')), head = Buffer.alloc(22);
head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
fs.writeFileSync(at('renderer/icon.ico'), Buffer.concat([head, png]));

// 只带运行时要用的文件，界面源码已经打进 dist/app.js。
// 优先用安装时已下载的同版本压缩包，打包就不需要联网。
const version = require('electron/package.json').version, zip = `electron-v${version}-win32-x64.zip`;
const cache = path.join(process.env.LOCALAPPDATA || '', 'electron/Cache');
const cached = fs.existsSync(cache) && fs.readdirSync(cache).map(d => path.join(cache, d)).find(d => fs.existsSync(path.join(d, zip)));
const keep = [/^\/(package\.json|core|main|node_modules|renderer)$/, /^\/(core|main|node_modules)\//, /^\/renderer\/(dist|demo|fonts|index\.html|style\.css|logo\.svg|icon\.png)(\/|$)/];
(async () => {
  const { packager } = await import('@electron/packager');
  const [out] = await packager({
    dir: root, out: at('release', process.argv[2] || ''), overwrite: true, platform: 'win32', arch: 'x64', asar: { unpackDir: '**/{sherpa-onnx-node,sherpa-onnx-win-x64}' }, extraResource: [at('voice')], prune: true, name: '映页', electronVersion: version, ...(cached && { electronZipDir: cached }),
    icon: at('renderer/icon.ico'), ignore: file => file !== '' && !keep.some(k => k.test(file)),
    win32metadata: { ProductName: '映页', FileDescription: '映页' }
  });
  fs.writeFileSync(path.join(out, '先看这里.txt'), '\ufeff' + [
    '映页：贴一篇文案，做成竖版视频或多平台图文。', '',
    '1. 如果拿到的是压缩包，先全部解压，再双击「映页.exe」。不用安装。不要只拷走 exe，要整个文件夹一起拷。',
    '2. 第一次打开，Windows 可能提示「未知发布者」，点「更多信息」，再点「仍要运行」。',
    '3. 不填任何密钥就能做图文、做视频、用本机声音配音。',
    '4. 想用 AI 写稿或 MiniMax 配音，到左下角「设置」的「AI 服务」里填自己的密钥。密钥只存在自己的电脑上，不会跟着软件拷走。',
    '5. 作品存在「文档\\映页」。换电脑想带走作品，把这个文件夹也拷到新电脑的「文档」里。', '',
    '需要 64 位的 Windows 10 或 11。', ''].join('\r\n'));
  fs.copyFileSync(at('第三方许可.md'), path.join(out, '第三方许可.txt'));
  console.log('已生成', path.join(out, '映页.exe'));
  // 发给别人用的压缩包：node scripts/pack.cjs 文件夹名 zip
  if (process.argv[3] === 'zip') {
    const file = path.join(out, '..', 'yingye-windows-x64.zip'), quote = s => `'${s.replaceAll("'", "''")}'`; if (fs.existsSync(file)) fs.unlinkSync(file);
    require('node:child_process').execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory(${quote(out)}, ${quote(file)}, 'Fastest', $true)`], { stdio: 'inherit' });
    console.log('压缩包', file, Math.round(fs.statSync(file).size / 1048576) + ' MB');
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

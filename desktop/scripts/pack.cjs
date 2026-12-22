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
const keep = [/^\/(package\.json|core|main|node_modules|renderer)$/, /^\/(core|main|node_modules)\//, /^\/renderer\/(dist|demo|index\.html|style\.css|logo\.svg|icon\.png)(\/|$)/];
(async () => {
  const { packager } = await import('@electron/packager');
  const [out] = await packager({
    dir: root, out: at('release', process.argv[2] || ''), overwrite: true, platform: 'win32', arch: 'x64', asar: { unpackDir: '**/{sherpa-onnx-node,sherpa-onnx-win-x64}' }, extraResource: [at('voice')], prune: true, name: '映页', electronVersion: version, ...(cached && { electronZipDir: cached }),
    icon: at('renderer/icon.ico'), ignore: file => file !== '' && !keep.some(k => k.test(file)),
    win32metadata: { ProductName: '映页', FileDescription: '映页' }
  });
  console.log('已生成', path.join(out, '映页.exe'));
})().catch(error => { console.error(error); process.exitCode = 1; });

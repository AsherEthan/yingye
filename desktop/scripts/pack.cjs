'use strict';
// 在哪个系统上运行，就打哪个系统的包，放在 release/ 下。旧版正开着、换不掉时可以给个文件夹名。
//   Windows：node scripts/pack.cjs [文件夹名] [zip]   → 映页-win32-x64/映页.exe，加 zip 再出压缩包
//   Mac：    node scripts/pack.cjs [文件夹名] [dmg]   → 映页-darwin-<芯片>/映页.app，加 dmg 再出安装盘
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), at = (...p) => path.join(root, ...p), mac = process.platform === 'darwin', arch = mac ? process.arch : 'x64';
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' }), size = file => Math.round(fs.statSync(file).size / 1048576) + ' MB';

function icon() {
  if (mac) {
    const set = at('release', 'icon.iconset'), src = at('renderer/icon-mac.png'); fs.mkdirSync(set, { recursive: true });
    for (const n of [16, 32, 128, 256, 512]) for (const k of [1, 2]) execFileSync('sips', ['-z', n * k, n * k, src, '--out', path.join(set, `icon_${n}x${n}${k > 1 ? '@2x' : ''}.png`)].map(String), { stdio: 'ignore' });
    run('iconutil', '-c', 'icns', set, '-o', at('release', 'icon.icns')); return at('release', 'icon.icns');
  }
  // ICO 容器里直接放 256px PNG，Windows Vista 之后都支持。
  const png = fs.readFileSync(at('renderer/icon.png')), head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  fs.writeFileSync(at('renderer/icon.ico'), Buffer.concat([head, png])); return at('renderer/icon.ico');
}
const ABOUT = ['3. 不填任何密钥就能做图文、做视频、用本机声音配音。',
  '4. 想用 AI 写稿或 MiniMax 配音，到左下角「设置」的「AI 服务」里填自己的密钥。密钥只存在自己的电脑上，不会跟着软件拷走。',
  '5. 作品存在「文档」里的「映页」文件夹。换电脑想带走作品，把这个文件夹也拷到新电脑的「文档」里。', ''];
const HELLO = ['映页：贴一篇文案，做成竖版视频或多平台图文。', '', ...(mac ? [
  '1. 把「映页」拖到旁边的「Applications」（应用程序）里，再从「应用程序」打开。',
  '2. 第一次打开会提示无法验证开发者，因为软件没有苹果的付费签名。先点「完成」，再到「系统设置 → 隐私与安全性」，拉到下面点「仍要打开」。只需要做一次。', ...ABOUT,
  arch === 'arm64' ? '这一份给苹果芯片（M 系列）的 Mac 用。' : '这一份给 Intel 芯片的 Mac 用。'] : [
  '1. 如果拿到的是压缩包，先全部解压，再双击「映页.exe」。不用安装。不要只拷走 exe，要整个文件夹一起拷。',
  '2. 第一次打开，Windows 可能提示「未知发布者」，点「更多信息」，再点「仍要运行」。', ...ABOUT,
  '需要 64 位的 Windows 10 或 11。']), ''].join(mac ? '\n' : '\r\n');

// 只带运行时要用的文件，界面源码已经打进 dist/app.js。
// 优先用安装时已下载的同版本压缩包，打包就不需要联网。
const version = require('electron/package.json').version, zip = `electron-v${version}-win32-x64.zip`;
const cache = path.join(process.env.LOCALAPPDATA || '', 'electron/Cache');
const cached = !mac && fs.existsSync(cache) && fs.readdirSync(cache).map(d => path.join(cache, d)).find(d => fs.existsSync(path.join(d, zip)));
const keep = [/^\/(package\.json|core|main|node_modules|renderer)$/, /^\/(core|main|node_modules)\//, /^\/renderer\/(dist|demo|fonts|index\.html|style\.css|logo\.svg|icon\.png)(\/|$)/];
(async () => {
  const { packager } = await import('@electron/packager'); fs.mkdirSync(at('release'), { recursive: true });
  const [out] = await packager({
    dir: root, out: at('release', process.argv[2] || ''), overwrite: true, platform: mac ? 'darwin' : 'win32', arch, asar: { unpackDir: `**/{sherpa-onnx-node,sherpa-onnx-${mac ? 'darwin' : 'win'}-${arch}}` }, extraResource: [at('voice')], prune: true, name: '映页', electronVersion: version, ...(cached && { electronZipDir: cached }),
    icon: icon(), ignore: file => file !== '' && !keep.some(k => k.test(file)),
    ...(mac ? { appBundleId: 'io.github.asherethan.yingye', appCategoryType: 'public.app-category.productivity', extendInfo: { CFBundleDevelopmentRegion: 'zh_CN' } } : { win32metadata: { ProductName: '映页', FileDescription: '映页' } })
  });
  const app = path.join(out, '映页.app'), papers = dir => { fs.copyFileSync(at('第三方许可.md'), path.join(dir, '第三方许可.txt')); fs.copyFileSync(at('../LICENSE'), path.join(dir, '映页许可证-GPL-3.0.txt')); };
  papers(out); if (mac) papers(path.join(app, 'Contents/Resources'));
  fs.writeFileSync(path.join(out, '先看这里.txt'), (mac ? '' : '\ufeff') + HELLO);
  // 没有苹果开发者证书，用临时签名把整个包封好。不签的话，苹果芯片上会直接报「已损坏」。
  if (mac) { run('codesign', '--force', '--deep', '--sign', '-', app); run('codesign', '--verify', '--deep', '--strict', app); }
  console.log('已生成', mac ? app : path.join(out, '映页.exe'));
  if (process.argv[3] === 'zip' && !mac) {
    const file = path.join(out, '..', 'yingye-windows-x64.zip'), quote = s => `'${s.replaceAll("'", "''")}'`; if (fs.existsSync(file)) fs.unlinkSync(file);
    run('powershell', '-NoProfile', '-Command', `Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory(${quote(out)}, ${quote(file)}, 'Fastest', $true)`);
    console.log('压缩包', file, size(file));
  }
  if (process.argv[3] === 'dmg' && mac) {
    const file = path.join(out, '..', `yingye-mac-${arch === 'arm64' ? 'apple-silicon' : 'intel'}.dmg`), disk = path.join(out, '..', 'dmg');
    fs.rmSync(disk, { recursive: true, force: true }); fs.mkdirSync(disk); run('ditto', app, path.join(disk, '映页.app'));
    for (const f of ['先看这里.txt', '第三方许可.txt', '映页许可证-GPL-3.0.txt']) fs.copyFileSync(path.join(out, f), path.join(disk, f));
    fs.symlinkSync('/Applications', path.join(disk, 'Applications'));
    run('hdiutil', 'create', '-volname', '映页', '-srcfolder', disk, '-fs', 'HFS+', '-format', 'UDZO', '-ov', file); fs.rmSync(disk, { recursive: true, force: true });
    console.log('安装盘', file, size(file));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

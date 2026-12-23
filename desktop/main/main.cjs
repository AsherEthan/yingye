'use strict';
const { app, BrowserWindow, utilityProcess, powerSaveBlocker, safeStorage, ipcMain, dialog, shell, clipboard, ClipboardItem, session, Menu } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createStore } = require('./store.cjs');
const { createAi } = require('./ai.cjs');
const { createVoice } = require('./voice.cjs');
const { createMinimax } = require('./minimax.cjs');
const { cleanStyles } = require('../core/video.cjs');
const { cleanOutput } = require('../core/output.cjs');
const { exportVideo } = require('./video-export.cjs');
const { script } = require('../core/video.cjs');
const { reviewState } = require('../core/review.cjs');
const { resolve, ORDER } = { ...require('../core/model.cjs'), ...require('../core/platforms.cjs') };

// 测试用独立目录启动，避免碰到真实作品。
const home = process.env.YINGYE_HOME;
if (home) app.setPath('userData', path.join(home, 'userData'));
const root = home ? path.join(home, 'data') : path.join(app.getPath('documents'), '映页', '作品数据');
const settingsFile = path.join(root, 'settings.json');
const page = pathToFileURL(path.join(__dirname, '../renderer/index.html')).href;
const queueFile = path.join(root, 'queue.json');
let win, store, ai, voice, minimax, settings, jobs = 0, awake, exportMoved = false;

function readSettings() {
  const defaults = { exportRoot: home ? path.join(home, 'exports') : path.join(app.getPath('documents'), '映页', '导出成品'), platforms: ORDER, lastProject: '' };
  let saved; try { saved = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) }; } catch { return defaults; }
  // 作品数据从别的电脑拷来时，里面记的盘符或用户目录这里可能没有，改用这台电脑的默认位置。
  try { if (!path.isAbsolute(saved.exportRoot)) throw new Error('别的系统的路径'); fs.mkdirSync(saved.exportRoot, { recursive: true }); fs.accessSync(saved.exportRoot, fs.constants.W_OK); } catch { saved.exportRoot = defaults.exportRoot; exportMoved = true; }
  return saved;
}
function writeSettings(patch) {
  settings = { ...settings, ...patch };
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(settingsFile + '.tmp', JSON.stringify(settings, null, 2));
  fs.renameSync(settingsFile + '.tmp', settingsFile);
  return settings;
}
// 历史版本可能随作品数据从别处拷来。网络位置只认用户自己设的导出目录，免得读封面时连到陌生的机器。
async function exported(id, snapshotId) {
  const { dir } = await store.readSnapshot(id, snapshotId), inside = path.relative(settings.exportRoot, String(dir));
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || (/^[\\/]{2}/.test(dir) && (inside.startsWith('..') || path.isAbsolute(inside)))) throw new Error('这个版本记录的位置不可用。');
  return dir;
}
// 文件名取自历史版本的记录，只认单纯的文件名；早先的版本用固定名字。
async function made(id, snapshotId, name) {
  const ext = path.extname(name), dir = await exported(id, snapshotId), list = (await store.readSnapshot(id, snapshotId)).outputs?.find(o => o.platform === 'video')?.files;
  const own = Array.isArray(list) && list.map(f => f?.path).find(p => typeof p === 'string' && p.endsWith(ext) && !/[\\/:*?"<>|\u0000-\u001f]/.test(p)), file = path.join(dir, own || name);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error('成片已被移动或删除。可以再导出一次。');
  return file;
}
const openStore = () => { store = createStore({ root, exportRoot: settings.exportRoot, order: () => settings.output?.order }); };

const api = {
  info: () => ({ version: app.getVersion(), root, settings, ai: ai.status(), exportMoved, minimax: minimax.status(), voices: [...minimax.voices(), ...(voice.available() ? voice.voices().map(v => ({ ...v, group: '本机离线' })) : [])] }),
  saveSettings: ({ platforms, lastProject, voice, pace, says, styles, output }) => writeSettings({
    ...(output && typeof output === 'object' && { output: cleanOutput(output) }),
    ...(Array.isArray(styles) && { styles: cleanStyles(styles) }),
    ...(typeof pace === 'string' && pace.length < 20 && { pace }),
    ...(Array.isArray(says) && { says: says.filter(x => typeof x?.from === 'string' && typeof x?.to === 'string' && x.from.trim() && x.to.trim()).slice(0, 300).map(x => ({ from: x.from.trim().slice(0, 30), to: x.to.trim().slice(0, 60) })) }),
    ...(typeof voice === 'string' && voice.length < 300 && { voice }),
    ...(Array.isArray(platforms) && { platforms: ORDER.filter(p => platforms.includes(p)) }),
    ...(typeof lastProject === 'string' && { lastProject })
  }),
  async chooseExportRoot() {
    const picked = await dialog.showOpenDialog(win, { title: '选择导出位置', defaultPath: settings.exportRoot, properties: ['openDirectory', 'createDirectory'] });
    if (!picked.canceled) { writeSettings({ exportRoot: picked.filePaths[0] }); openStore(); }
    return settings;
  },
  // 只打开本软件自己记录过的目录，不接受界面给出的任意路径。
  async openFolder(kind, projectId, snapshotId) {
    const target = kind === 'data' ? root : kind === 'export' ? settings.exportRoot : await exported(projectId, snapshotId);
    // 只打开文件夹。作品数据可能来自别处，里面若写的是程序路径，直接打开会运行它。
    if (!fs.statSync(target, { throwIfNoEntry: false })?.isDirectory()) throw new Error('这个文件夹已被移动或删除。可以从历史版本另存为新草稿，再导出一次。');
    const error = await shell.openPath(target);
    if (error) throw new Error('无法打开文件夹。');
  },
  async openPost(url) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('链接格式不正确。');
    await shell.openExternal(parsed.href);
  },
  copyText: (text, html) => clipboard.write([new ClipboardItem({ 'text/plain': String(text), ...(html && { 'text/html': String(html) }) })]),
  writeWithAi: input => ai.write(input), aiConnect: input => ai.connect(input), aiChoose: input => ai.choose(input), aiRemove: id => ai.remove(id), aiTest: () => ai.test(),
  speak: input => String(input?.voice).startsWith('mm:') ? minimax.speak(input) : voice.speak(input),
  speakStop: job => { minimax.stop(job); },
  minimaxSave: input => minimax.save(input), minimaxRemove: () => minimax.remove(),
  // made 是做这支片子时的作品内容，后台出片期间原作品可能又改过，历史版本要存实际做的那份。
  async exportVideo(id, files, assetIds, made, review) {
    if (made?.id !== id || !made.video) throw new Error('缺少这支片子的内容。');
    const { dir } = await exportVideo({ project: await store.load(id), exportRoot: settings.exportRoot, files, assetIds, title: made.video.title?.trim() || made.name, order: settings.output?.order });
    try {
      const resolved = { platform: 'video', title: made.video.title || made.name, body: script(made.video), tags: String(made.video.tags ?? made.variants?.[made.video.platform]?.tags ?? '') };
      return { dir, ...await store.saveSnapshot(made, { dir, review, outputs: [{ platform: 'video', resolved, files: files.map(f => ({ path: f.name })) }] }) };
    } catch (error) { await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 4 }).catch(() => {}); throw error; }
  },
  // 目录和文件名都来自本软件自己的历史版本。
  async readCover(id, snapshotId) {
    const bytes = await fs.promises.readFile(await made(id, snapshotId, '封面.jpg'));
    if (bytes.length > 2e7 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('封面读不出来。');
    return bytes;
  },
  async playVideo(id, snapshotId) { if (await shell.openPath(await made(id, snapshotId, '视频.mp4'))) throw new Error('没有打开视频，请在文件夹里双击播放。'); },
  loadQueue: () => { try { const list = JSON.parse(fs.readFileSync(queueFile, 'utf8')); return Array.isArray(list) ? list.filter(x => x && typeof x.projectId === 'string' && typeof x.name === 'string').slice(0, 300) : []; } catch { return []; } },
  saveQueue(items) {
    if (!Array.isArray(items) || items.length > 300) throw new Error('出片清单无效，最多 300 支。');
    fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(queueFile + '.tmp', JSON.stringify(items)); fs.renameSync(queueFile + '.tmp', queueFile);
  },
  // 还有几支没做完：期间不让电脑睡眠，关窗前也要问一声。
  setJobs(n) {
    jobs = Number.isInteger(n) && n > 0 ? n : 0;
    if (jobs && awake === undefined) awake = powerSaveBlocker.start('prevent-app-suspension');
    if (!jobs && awake !== undefined) { powerSaveBlocker.stop(awake); awake = undefined; }
  },
  async exportOutputs(id, outputs, updatedAt) {
    // 以磁盘上的作品为准重新核对，界面传来的只有出好的图和文字文件。
    const project = await store.load(id);
    if (project.updatedAt !== updatedAt) throw new Error('生成成品期间作品有改动，这次没有导出。请再导出一次。');
    const resolved = outputs.map(o => resolve(project, o.platform));
    const review = reviewState(project, resolved);
    if (!review.canExport) throw new Error('有图片标为不可公开，或内容不符合平台限制，请先处理。');
    return store.exportOutputs(project, {
      review,
      outputs: outputs.map((o, i) => ({
        platform: o.platform, resolved: resolved[i],
        // 没有 bytes 的是原样输出的图片，由存储层直接读原件并去除拍摄信息。
        files: o.files.map(({ path: name, bytes, assetHash }) => ({ path: name, assetHash, bytes: typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes }))
      }))
    });
  }
};
for (const name of ['list', 'load', 'save', 'trash', 'listTrash', 'restore', 'addAsset', 'readAsset', 'copyAssets', 'listSnapshots', 'readSnapshot', 'deleteSnapshot']) api[name] = (...args) => store[name](...args);

ipcMain.handle('studio', async (event, name, args) => {
  if (event.senderFrame?.url.split(/[?#]/)[0] !== page || !Object.hasOwn(api, name)) return { error: { message: '无效的请求。' } };
  try { return { value: await api[name](...args) }; } catch (error) { return { error: { code: error.code, message: error.message } }; }
});

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1120, minHeight: 700, title: '映页', backgroundColor: '#ffffff', show: false,
    icon: path.join(__dirname, '../renderer/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false }
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  let saved = false;
  win.on('close', event => {
    if (saved || win.webContents.isCrashed()) return;
    event.preventDefault();
    if (jobs && dialog.showMessageBoxSync(win, { type: 'question', message: `还有 ${jobs} 支视频没做完`, detail: '现在关闭会停下来。清单会保留，下次打开可以接着做。', buttons: ['继续出片', '关闭'], defaultId: 0, cancelId: 0 }) === 0) return;
    // 关窗前等最后一次自动保存落盘。保存失败时由用户决定，不能静默丢稿。
    const done = ok => {
      clearTimeout(timer); ipcMain.removeListener('flushed', reply);
      if (!ok && dialog.showMessageBoxSync(win, { type: 'warning', message: '最近的修改没有保存成功', detail: '现在关闭会丢失这些修改。', buttons: ['返回处理', '仍然关闭'], defaultId: 0, cancelId: 0 }) === 0) return;
      saved = true; win.close();
    };
    const reply = (_, ok) => done(ok);
    const timer = setTimeout(() => done(false), 8000);
    ipcMain.once('flushed', reply);
    win.webContents.send('flush');
  });
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    settings = readSettings(); openStore();
    voice = createVoice({ dir: app.isPackaged ? path.join(process.resourcesPath, 'voice') : path.join(__dirname, '../voice'), fork: (file, cwd) => utilityProcess.fork(file, [], { cwd, serviceName: 'yingye-voice' }) });
    const secret = { available: () => safeStorage.isEncryptionAvailable(), encrypt: s => safeStorage.encryptString(s), decrypt: b => safeStorage.decryptString(b) };
    // 写稿和配音各用一条单独的联网通道，走系统代理。测试时可换成本机的假服务，也可以当作没装 Claude Code。
    ai = createAi({ dir: app.getPath('userData'), fetch: (...args) => session.fromPartition('ai').fetch(...args), secret, ...(home && { exe: '', hosts: process.env.YINGYE_AI ? { deepseek: process.env.YINGYE_AI } : {} }) });
    // 单独的联网通道，只给配音用；界面自己的联网仍然全部拦下。测试时可换成本机的假服务。
    minimax = createMinimax({ dir: app.getPath('userData'), fetch: (...args) => session.fromPartition('minimax').fetch(...args), host: home && process.env.YINGYE_MINIMAX, secret });
    // Mac 的复制、粘贴、退出快捷键都挂在菜单上，不能去掉。
    Menu.setApplicationMenu(process.platform !== 'darwin' ? null : Menu.buildFromTemplate([
      { label: '映页', submenu: [{ role: 'about', label: '关于映页' }, { type: 'separator' }, { role: 'hide', label: '隐藏映页' }, { role: 'hideOthers', label: '隐藏其他' }, { type: 'separator' }, { role: 'quit', label: '退出映页' }] },
      { label: '编辑', submenu: [{ role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' }, { type: 'separator' }, { role: 'cut', label: '剪切' }, { role: 'copy', label: '拷贝' }, { role: 'paste', label: '粘贴' }, { role: 'pasteAndMatchStyle', label: '粘贴为纯文字' }, { role: 'selectAll', label: '全选' }] },
      { label: '窗口', submenu: [{ role: 'minimize', label: '最小化' }, { role: 'zoom', label: '缩放' }, { role: 'togglefullscreen', label: '全屏' }] }
    ]));
    session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false));
    // 制作过程不需要联网，连同界面自身的请求一起拦下。
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_, callback) => callback({ cancel: true }));
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}

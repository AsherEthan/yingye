'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// 自定义错误的 code 过不了 contextBridge，统一用普通对象带回去，由界面还原。
const call = channel => (...args) => ipcRenderer.invoke('studio', channel, args);
const names = ['info', 'list', 'load', 'save', 'trash', 'listTrash', 'restore', 'addAsset', 'readAsset', 'copyAssets',
  'exportOutputs', 'listSnapshots', 'readSnapshot', 'deleteSnapshot', 'saveSettings', 'chooseExportRoot', 'openFolder', 'openPost', 'copyText', 'writeWithAi', 'speak', 'speakStop', 'exportVideo', 'readCover', 'playVideo', 'loadQueue', 'saveQueue', 'setJobs', 'minimaxSave', 'minimaxRemove', 'aiConnect', 'aiChoose', 'aiRemove', 'aiTest'];
contextBridge.exposeInMainWorld('studio', {
  ...Object.fromEntries(names.map(name => [name, call(name)])),
  onFlush: fn => ipcRenderer.on('flush', async () => { let ok = false; try { ok = await fn() !== false; } finally { ipcRenderer.send('flushed', ok); } })
});

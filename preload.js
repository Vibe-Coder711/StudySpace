const { contextBridge, ipcRenderer } = require('electron');
if (process.env.NODE_ENV !== 'development') { window.addEventListener('contextmenu', e => e.preventDefault()); }
const inv = (c, ...a) => ipcRenderer.invoke(c, ...a);
contextBridge.exposeInMainWorld('api', {
  all: (sql, p) => inv('db:all', sql, p), run: (sql, p) => inv('db:run', sql, p), tx: (l) => inv('db:tx', l), flush: () => inv('db:flush'),
  info: () => inv('app:info'), backup: () => inv('app:backup'), restore: () => inv('app:restore'),
  exportJson: () => inv('app:exportJson'), importJson: () => inv('app:importJson'), clear: () => inv('app:clear'),
  notify: (t, b) => inv('app:notify', t, b),
  bgInfo: () => inv('app:bgInfo'), setStartAtLogin: v => inv('app:setStartAtLogin', v),
  backupInfo: () => inv('app:backupInfo'), openBackups: () => inv('app:openBackups'),
  attAdd: (t, i) => inv('att:add', t, i), attOpen: i => inv('att:open', i), attPreview: i => inv('att:preview', i), attRemove: i => inv('att:remove', i), attPurge: l => inv('att:purge', l), attFolder: () => inv('att:folder'),
  setIcon: d => ipcRenderer.send('app:icon', d), skinTheme: t => ipcRenderer.send('skin:theme', t),
  profList: () => inv('prof:list'), profSave: p => inv('prof:save', p), profCreate: n => inv('prof:create', n), profSwitch: id => inv('prof:switch', id), profRemove: id => inv('prof:remove', id),
  bkStatus: () => inv('bk:status'), bkConfig: c => inv('bk:config', c), bkChooseDir: () => inv('bk:chooseDir'), bkSetPassword: p => inv('bk:setPassword', p), bkClearPassword: () => inv('bk:clearPassword'),
  bkNow: o => inv('bk:now', o), bkSaveAs: p => inv('bk:saveAs', p), bkPick: () => inv('bk:pick'), bkRestoreFile: (f, p) => inv('bk:restoreFile', f, p),
  gStatus: () => inv('g:status'), gLink: () => inv('g:link'), gSignin: () => inv('g:signin'), gPending: () => inv('g:pending'), gList: () => inv('g:list'), gRestore: (id, p) => inv('g:restore', id, p), gUnlink: () => inv('g:unlink'),
  winMin: () => ipcRenderer.send('win:min'), winMax: () => ipcRenderer.send('win:max'), winClose: () => ipcRenderer.send('win:close'), winState: () => inv('win:state'),
  attMissing: ids => inv('att:missing', ids),
  toggleMini: () => inv('mini:toggle'), pushTimer: s => ipcRenderer.send('timer:push', s),
  onCmd: cb => ipcRenderer.on('cmd', (_, c) => cb(c)), onQuick: cb => ipcRenderer.on('quick', () => cb()),
  onTimerState: cb => ipcRenderer.on('timer:state', (_, s) => cb(s)), miniCmd: c => ipcRenderer.send('mini:cmd', c), openMain: () => ipcRenderer.send('mini:open-main')
});

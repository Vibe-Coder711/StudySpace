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
  toggleMini: () => inv('mini:toggle'), pushTimer: s => ipcRenderer.send('timer:push', s),
  onCmd: cb => ipcRenderer.on('cmd', (_, c) => cb(c)), onQuick: cb => ipcRenderer.on('quick', () => cb()),
  onTimerState: cb => ipcRenderer.on('timer:state', (_, s) => cb(s)), miniCmd: c => ipcRenderer.send('mini:cmd', c), openMain: () => ipcRenderer.send('mini:open-main')
});

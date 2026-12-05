const { app, BrowserWindow, ipcMain, dialog, Notification, Menu, nativeImage, globalShortcut, shell, screen, Tray, safeStorage } = require('electron');
const LOCKED = app.isPackaged; // DevTools, inspect-element and dev shortcuts are only blocked in the shipped build
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');

// ---- safety net: never fail silently. Errors go to %APPDATA%\StudySpace\startup.log and a message box ----
const logErr = (tag, e) => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'startup.log'), new Date().toISOString() + ' ' + tag + ': ' + ((e && e.stack) || e) + '\n'); } catch {} };
process.on('uncaughtException', e => { logErr('uncaught', e); try { dialog.showErrorBox('StudySpace hit an error', String((e && e.stack) || e)); } catch {} });
process.on('unhandledRejection', e => logErr('rejection', e));
const store = require('./lib/store');
let SQL, db, win, dbFile, saveTimer = null, appIcon = null, tray = null, isQuitting = false;
// Default is ON: closing the window hides it instead of quitting, so reminders and exams keep working in the background (like Windhawk).
function closeToTrayEnabled() { const r = rows("SELECT value FROM settings WHERE key='closeToTray'")[0]; return !r || r.value !== '0'; }
const TABLES = ['subjects','courses','topics','notes','targets','sessions','active_timer','routine','goals','revisions','bookmarks','settings','activity','exams','flashcards','attachments'];

function persist() {
  if (!db) return;
  const data = Buffer.from(db.export());
  const tmp = dbFile + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, dbFile);
  // keep PRAGMA foreign_keys (export resets nothing, but be safe)
}
function schedulePersist() { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 250); }

function migrate(d) {
  const dir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  let v = d.exec('PRAGMA user_version')[0].values[0][0];
  files.forEach((f, i) => {
    if (i + 1 > v) {
      d.exec('BEGIN');
      try { d.exec(fs.readFileSync(path.join(dir, f), 'utf8')); d.exec('PRAGMA user_version=' + (i + 1)); d.exec('COMMIT'); }
      catch (e) { d.exec('ROLLBACK'); throw e; }
    }
  });
}
function rows(sql, params = []) {
  const st = db.prepare(sql); st.bind(params);
  const out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out;
}
function run(sql, params = []) { db.run(sql, params); return { changes: db.getRowsModified() }; }
function tx(list) {
  db.exec('BEGIN');
  try { for (const s of list) db.run(s.sql, s.params || []); db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); throw e; }
  schedulePersist();
}
async function openDb() {
  const wasm = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
  SQL = await initSqlJs({ wasmBinary: wasm });
  dbFile = path.join(store.root(), 'studyspace.db');
  db = fs.existsSync(dbFile) ? new SQL.Database(fs.readFileSync(dbFile)) : new SQL.Database();
  db.exec('PRAGMA foreign_keys=ON');
  migrate(db);
  persist();
}
function autoBackup(tag) {
  const dir = backupDir(); 
  const f = path.join(dir, `auto-${tag}-${Date.now()}.ssbackup`);
  fs.writeFileSync(f, Buffer.from(db.export())); return f;
}
function validateDb(buf) {
  let t;
  try {
    t = new SQL.Database(buf);
    const names = t.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values.map(r => r[0]) || [];
    for (const n of ['subjects','courses','topics','notes','sessions','targets']) if (!names.includes(n)) throw new Error('Missing table ' + n);
    const ok = t.exec('PRAGMA integrity_check')[0].values[0][0];
    if (ok !== 'ok') throw new Error('Integrity check failed');
    return true;
  } finally { if (t) t.close(); }
}

ipcMain.handle('db:all', (_, sql, p) => rows(sql, p));
ipcMain.handle('db:run', (_, sql, p) => { const r = run(sql, p); schedulePersist(); return r; });
ipcMain.handle('db:tx', (_, list) => { tx(list); return true; });
ipcMain.handle('db:flush', () => { persist(); return true; });
ipcMain.handle('app:info', () => {
  const size = fs.existsSync(dbFile) ? fs.statSync(dbFile).size : 0;
  return { dbFile, size, version: app.getVersion(), counts: Object.fromEntries(['subjects','courses','topics','sessions','notes'].map(t => [t, rows(`SELECT COUNT(*) c FROM ${t}`)[0].c])) };
});
ipcMain.handle('app:backup', async () => {
  persist();
  const r = await dialog.showSaveDialog(win, { title: 'Save backup', defaultPath: `StudySpace-backup-${new Date().toISOString().slice(0,10)}.ssbackup`, filters: [{ name: 'StudySpace backup', extensions: ['ssbackup'] }] });
  if (r.canceled) return { ok: false };
  fs.copyFileSync(dbFile, r.filePath); return { ok: true, path: r.filePath };
});
ipcMain.handle('app:restore', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a backup', properties: ['openFile'], filters: [{ name: 'StudySpace backup', extensions: ['ssbackup', 'db'] }] });
  if (r.canceled) return { ok: false };
  const buf = fs.readFileSync(r.filePaths[0]);
  try { validateDb(buf); } catch (e) { return { ok: false, error: 'This file is not a valid StudySpace backup (' + e.message + ').' }; }
  const safety = autoBackup('before-restore');
  db.close(); db = new SQL.Database(buf); db.exec('PRAGMA foreign_keys=ON'); migrate(db); persist();
  return { ok: true, safety };
});
ipcMain.handle('app:exportJson', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Export data', defaultPath: `StudySpace-export-${new Date().toISOString().slice(0,10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return { ok: false };
  const out = { app: 'StudySpace', format: 1, exported: new Date().toISOString(), tables: {} };
  for (const t of TABLES) out.tables[t] = rows(`SELECT * FROM ${t}`);
  fs.writeFileSync(r.filePath, JSON.stringify(out, null, 1)); return { ok: true, path: r.filePath };
});
ipcMain.handle('app:importJson', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import data', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return { ok: false };
  let data;
  try { data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); if (data.app !== 'StudySpace' || !data.tables) throw new Error('bad'); }
  catch { return { ok: false, error: 'This is not a StudySpace export file.' }; }
  const safety = autoBackup('before-import');
  try {
    const list = [];
    for (const t of [...TABLES].reverse()) list.push({ sql: `DELETE FROM ${t}` });
    for (const t of TABLES) for (const row of (data.tables[t] || [])) {
      const cols = Object.keys(row); if (!cols.length) continue;
      list.push({ sql: `INSERT INTO ${t}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, params: cols.map(c => row[c]) });
    }
    tx(list); persist();
  } catch (e) { return { ok: false, error: 'Import failed, nothing changed: ' + e.message }; }
  return { ok: true, safety };
});
ipcMain.handle('app:clear', () => {
  const safety = autoBackup('before-clear');
  tx([...TABLES].reverse().map(t => ({ sql: `DELETE FROM ${t}` }))); persist(); return { ok: true, safety };
});
ipcMain.handle('app:notify', (_, title, body) => { if (Notification.isSupported()) new Notification({ icon: appIcon || undefined, title, body }).show(); return true; });


// ---------- daily auto-backup (keeps the last 7) ----------
const lymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const backupDir = () => { const d = path.join(store.root(), 'backups'); fs.mkdirSync(d, { recursive: true }); return d; };
function dailyBackup() {
  try {
    const on = rows("SELECT value FROM settings WHERE key='autoBackup'")[0]; if (on && on.value === '0') return;
    persist(); const dir = backupDir(); fs.copyFileSync(dbFile, path.join(dir, `daily-${lymd(new Date())}.ssbackup`));
    const files = fs.readdirSync(dir).filter(x => /^daily-.*\.ssbackup$/.test(x)).sort(); while (files.length > 7) fs.unlinkSync(path.join(dir, files.shift()));
  } catch (e) { /* never block the app */ }
}
ipcMain.handle('app:backupInfo', () => { const dir = backupDir(); return { dir, files: fs.readdirSync(dir).filter(x => x.endsWith('.ssbackup')).map(f => { const st = fs.statSync(path.join(dir, f)); return { name: f, size: st.size, mtime: st.mtimeMs }; }).sort((a, b) => b.mtime - a.mtime).slice(0, 12) }; });
ipcMain.handle('app:openBackups', () => shell.openPath(backupDir()));

// ---------- attachments (PDF / images) stored in the app data folder ----------
const attDir = () => { const d = path.join(store.root(), 'attachments'); fs.mkdirSync(d, { recursive: true }); return d; };
const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
ipcMain.handle('att:add', async (_, type, id) => {
  const r = await dialog.showOpenDialog(win, { title: 'Attach files', properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF and images', extensions: Object.keys(MIME) }] });
  if (r.canceled) return { added: 0, skipped: 0 }; let added = 0, skipped = 0;
  for (const f of r.filePaths) {
    try { const st = fs.statSync(f); if (st.size > 80 * 1024 * 1024) { skipped++; continue; } const ext = path.extname(f).slice(1).toLowerCase(); const aid = crypto.randomUUID(); const stored = aid + '.' + ext;
      fs.copyFileSync(f, path.join(attDir(), stored)); run('INSERT INTO attachments(id,owner_type,owner_id,name,mime,size,stored,created_at) VALUES(?,?,?,?,?,?,?,?)', [aid, type, id, path.basename(f), MIME[ext] || '', st.size, stored, new Date().toISOString()]); added++; } catch { skipped++; }
  }
  schedulePersist(); return { added, skipped };
});
ipcMain.handle('att:open', async (_, id) => { const r = rows('SELECT stored FROM attachments WHERE id=?', [id])[0]; if (!r) return 'Missing record'; const f = path.join(attDir(), r.stored); if (!fs.existsSync(f)) return 'The file is missing from the attachments folder.'; return shell.openPath(f); });
ipcMain.handle('att:preview', (_, id) => { const r = rows('SELECT stored,mime FROM attachments WHERE id=?', [id])[0]; if (!r || !r.mime.startsWith('image/')) return null; const f = path.join(attDir(), r.stored); if (!fs.existsSync(f) || fs.statSync(f).size > 20 * 1024 * 1024) return null; return `data:${r.mime};base64,` + fs.readFileSync(f).toString('base64'); });
// ---- profiles + encrypted backups + Google (lib/account.js) ----
function reopenDb(buf) { try { db.close(); } catch {} db = new SQL.Database(buf); db.exec('PRAGMA foreign_keys=ON'); migrate(db); persist(); }
function relaunchApp() { isQuitting = true; try { persist(); } catch {} try { app.releaseSingleInstanceLock(); } catch {} app.relaunch(); app.exit(0); }
const account = require('./lib/account')({
  app, ipcMain, dialog, shell, safeStorage, getWin: () => win, persist, rows, run, schedulePersist,
  dbFile: () => dbFile, attDir: () => attDir(), reopenDb, validateDb, safetyCopy: tag => autoBackup(tag), relaunch: relaunchApp
});
function rmAtt(list) { for (const a of list) { try { fs.unlinkSync(path.join(attDir(), a.stored)); } catch {} } }
ipcMain.handle('att:remove', (_, id) => { rmAtt(rows('SELECT stored FROM attachments WHERE id=?', [id])); run('DELETE FROM attachments WHERE id=?', [id]); schedulePersist(); return true; });
ipcMain.handle('att:missing', (_, ids) => (ids || []).filter(id => { const r = rows('SELECT stored FROM attachments WHERE id=?', [id])[0]; return !r || !fs.existsSync(path.join(attDir(), r.stored)); }));
ipcMain.handle('att:purge', (_, ids) => { if (!ids.length) return true; const q = ids.map(() => '?').join(','); rmAtt(rows(`SELECT stored FROM attachments WHERE owner_id IN (${q})`, ids)); run(`DELETE FROM attachments WHERE owner_id IN (${q})`, ids); schedulePersist(); return true; });
ipcMain.handle('att:folder', () => shell.openPath(attDir()));

// Icons now come from the logo pack (dist/logos/<theme>/icon-256.png). The old handler that redrew/recoloured the icon is ignored.
ipcMain.on('app:icon', () => {});
// custom window buttons (the title bar is drawn by the app itself)
ipcMain.on('win:min', () => { if (win && !win.isDestroyed()) win.minimize(); });
ipcMain.on('win:max', () => { if (win && !win.isDestroyed()) (win.isMaximized() ? win.unmaximize() : win.maximize()); });
ipcMain.on('win:close', () => { if (win && !win.isDestroyed()) win.close(); });
ipcMain.handle('win:state', () => !!(win && !win.isDestroyed() && win.isMaximized()));
const PACK_THEMES = ['coral', 'sunset', 'rose', 'lavender', 'ocean', 'forest', 'graphite'];
ipcMain.on('skin:theme', (_, t) => {
  try {
    if (!t || !PACK_THEMES.includes(t.folder)) return;
    appIcon = nativeImage.createFromPath(path.join(__dirname, 'dist', 'logos', t.folder, 'icon-256.png'));
    fs.writeFileSync(path.join(app.getPath('userData'), 'icon.png'), appIcon.toPNG());
    if (win && !win.isDestroyed()) { win.setIcon(appIcon); }
    if (mini && !mini.isDestroyed()) mini.setIcon(appIcon);
    if (tray) tray.setImage(appIcon.resize({ width: 16, height: 16 }));
  } catch (e) { /* icon is cosmetic */ }
});
ipcMain.handle('app:bgInfo', () => ({ startAtLogin: app.getLoginItemSettings().openAtLogin }));
ipcMain.handle('app:setStartAtLogin', (_, v) => { app.setLoginItemSettings({ openAtLogin: !!v, path: process.execPath }); return true; });

// ---------- system tray: keeps StudySpace (and its reminders) running after the window is closed ----------
function buildTray() {
  try {
    const base = appIcon || nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
    tray = new Tray(base.resize({ width: 16, height: 16 }));
    tray.setToolTip('StudySpace');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open StudySpace', click: () => { if (win) { win.show(); win.focus(); } } },
      { type: 'separator' },
      { label: 'Quit StudySpace', click: () => { isQuitting = true; app.quit(); } }
    ]));
    tray.on('click', () => { if (!win) return; win.isVisible() ? win.focus() : win.show(); });
  } catch (e) { /* tray is optional; the app still works without it */ }
}
// ---------- mini timer window ----------
let mini = null, lastState = null, miniAuto = false;
function showMini(auto) {
  if (mini && !mini.isDestroyed()) { mini.show(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  mini = new BrowserWindow({ icon: appIcon || undefined, width: 270, height: 112, x: wa.x + wa.width - 290, y: wa.y + wa.height - 132, frame: false, thickFrame: false, alwaysOnTop: true, resizable: false, skipTaskbar: true, transparent: true, backgroundColor: '#00000000', backgroundMaterial: 'none', roundedCorners: true, hasShadow: false, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false } });
  mini.setAlwaysOnTop(true, 'floating'); mini.loadFile(path.join(__dirname, 'dist', 'mini.html'));
  mini.webContents.on('did-finish-load', () => { if (lastState) mini.webContents.send('timer:state', lastState); });
  mini.on('closed', () => { mini = null; }); miniAuto = !!auto;
}
ipcMain.handle('mini:toggle', () => { if (mini && !mini.isDestroyed()) { mini.close(); return false; } showMini(false); return true; });
ipcMain.on('timer:push', (_, s) => { lastState = s; if (mini && !mini.isDestroyed()) mini.webContents.send('timer:state', s); });
ipcMain.on('mini:cmd', (_, c) => { if (win) win.webContents.send('cmd', c); });
ipcMain.on('mini:open-main', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

// Local reminders (Windows notifications, no internet)
const fired = new Set();
function reminderTick() {
  try {
    const on = rows("SELECT value FROM settings WHERE key='remindersEnabled'")[0];
    if (on && on.value === '0') return;
    const leadRow = rows("SELECT value FROM settings WHERE key='reminderLead'")[0];
    const lead = leadRow ? parseInt(leadRow.value, 10) : 10;
    const now = new Date(); const ds = now.toISOString().slice(0, 0) + [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    const wd = now.getDay(); const nowMin = now.getHours() * 60 + now.getMinutes();
    for (const r of rows('SELECT * FROM routine')) {
      const applies = r.date ? r.date === ds : (r.weekdays || '').split(',').includes(String(wd));
      if (!applies) continue;
      const diff = r.start_min - nowMin;
      const key = r.id + ds;
      if (diff >= 0 && diff <= lead && !fired.has(key)) { fired.add(key); if (Notification.isSupported()) new Notification({ icon: appIcon || undefined, title: 'Study reminder: ' + r.title, body: diff === 0 ? 'Starting now' : `Starts in ${diff} min` }).show(); }
    }
    const tmr = lymd(new Date(Date.now() + 864e5));
    for (const x of rows('SELECT * FROM exams WHERE date IN (?,?)', [ds, tmr])) {
      const key = 'e' + x.id + x.date + ds; if (!fired.has(key)) { fired.add(key); if (Notification.isSupported()) new Notification({ icon: appIcon || undefined, title: x.date === ds ? 'Exam today: ' + x.title : 'Exam tomorrow: ' + x.title, body: 'Good luck! Open StudySpace to review.' }).show(); }
    }
    for (const g of rows("SELECT * FROM goals WHERE completed=0 AND due_date=?", [ds])) {
      const key = 'g' + g.id + ds;
      if (!fired.has(key)) { fired.add(key); if (Notification.isSupported()) new Notification({ icon: appIcon || undefined, title: 'Goal due today', body: g.title }).show(); }
    }
    // Once a day: a single notification listing every course/subject scheduled for today's weekday.
    const planKey = 'plan' + ds;
    if (!fired.has(planKey)) {
      fired.add(planKey);
      const list = rows("SELECT c.name cname, t.minutes m FROM targets t JOIN courses c ON c.id = t.owner_id AND t.owner_type = 'course' JOIN subjects s ON s.id = c.subject_id WHERE t.weekday = ? AND t.minutes > 0 AND c.archived = 0 AND s.archived = 0 ORDER BY t.minutes DESC", [wd]);
      if (list.length && Notification.isSupported()) {
        const fmtM = m => { const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`; };
        const body = list.slice(0, 4).map(x => `${x.cname} (${fmtM(x.m)})`).join(', ') + (list.length > 4 ? ` +${list.length - 4} more` : '');
        new Notification({ icon: appIcon || undefined, title: "Today's study plan", body }).show();
      }
    }
  } catch (e) { /* ignore */ }
}

function createWindow() {
  try { const f = path.join(app.getPath('userData'), 'icon.png'); if (!appIcon && fs.existsSync(f)) appIcon = nativeImage.createFromPath(f); } catch {}
  // Window can shrink down to 1/3 of the screen width (and ~1/3 of the height) - computed from the screen it opens on
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const minW = Math.max(420, Math.floor(wa.width / 3)), minH = Math.max(380, Math.floor(wa.height / 3));
  const winOpts = {
    icon: appIcon || undefined,
    width: Math.min(1280, wa.width), height: Math.min(820, wa.height), minWidth: minW, minHeight: minH, backgroundColor: '#EFEBDD', title: 'StudySpace',
    frame: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, autoplayPolicy: 'no-user-gesture-required' }
  };
  try { win = new BrowserWindow(winOpts); }
  catch (e) { logErr('window-create', e); delete winOpts.frame; win = new BrowserWindow(winOpts); }
  win.webContents.on('did-fail-load', (_e, code, desc, url) => logErr('load-failed', code + ' ' + desc + ' ' + url));
  win.webContents.on('render-process-gone', (_e, d) => logErr('renderer-gone', JSON.stringify(d)));
  setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible()) win.show(); }, 6000); // never leave the app invisible at start
  Menu.setApplicationMenu(null);
  if (LOCKED) {
    win.webContents.on('before-input-event', (event, input) => {
      const k = (input.key || '').toLowerCase();
      if (k === 'f12' || (input.control && input.shift && (k === 'i' || k === 'j' || k === 'c')) || (input.control && k === 'u')) event.preventDefault();
    });
    win.webContents.on('devtools-opened', () => win.webContents.closeDevTools());
    win.webContents.on('context-menu', e => e.preventDefault());
  }
  win.loadFile(path.join(__dirname, 'dist', 'index.html'));
  win.on('minimize', () => { const a = rows("SELECT value FROM settings WHERE key='miniAuto'")[0]; if (lastState && lastState.active && !(a && a.value === '0')) showMini(true); });
  const hideAutoMini = () => { if (miniAuto && mini && !mini.isDestroyed()) { mini.close(); } };
  win.on('restore', hideAutoMini); win.on('focus', hideAutoMini);
  win.on('closed', () => { if (mini && !mini.isDestroyed()) mini.close(); });
  win.on('close', e => {
    if (isQuitting || !closeToTrayEnabled()) return;
    e.preventDefault(); win.hide();
    if (!rows("SELECT value FROM settings WHERE key='trayHintShown'")[0]) {
      run("INSERT INTO settings(key,value) VALUES('trayHintShown','1') ON CONFLICT(key) DO UPDATE SET value=excluded.value"); schedulePersist();
      if (Notification.isSupported()) new Notification({ icon: appIcon || undefined, title: 'StudySpace is still running', body: 'It keeps your reminders and exam alerts working in the background. Right-click the tray icon to quit for real.' }).show();
    }
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (process.env.SS_TEST) {
    win.webContents.on('console-message', (e, level, msg) => { if (level >= 2 || /^\[T\]/.test(msg)) console.log('CONSOLE', level, msg); });
    win.webContents.on('render-process-gone', (e, d) => console.log('GONE', d.reason));
    win.webContents.on('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 1500));
      const steps = require(process.env.SS_TEST);
      for (const st of steps) {
        if (st.main) { try { const r = await st.main({ BrowserWindow, win, app, fs }); console.log('MAIN', st.name, JSON.stringify(r)); } catch (e) { console.log('MAIN FAIL', st.name, e.message); } }
        if (!st.js) { await new Promise(r => setTimeout(r, st.wait || 400)); continue; }
        try { const r = await win.webContents.executeJavaScript(st.js, true); if (st.log) console.log('RESULT', st.name, JSON.stringify(r)); } catch (e) { console.log('STEP FAIL', st.name, e.message); }
        if (st.shot) { await new Promise(r => setTimeout(r, st.wait || 600)); const img = await win.webContents.capturePage(); fs.writeFileSync(st.shot, img.toPNG()); }
        else await new Promise(r => setTimeout(r, st.wait || 400));
      }
      persist(); app.quit();
    });
  }
  if (process.env.SS_SHOT) {
    win.webContents.on('did-finish-load', () => setTimeout(async () => {
      const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.SS_SHOT, img.toPNG()); app.quit();
    }, 2500));
  }
}
if (process.env.SS_DATA) app.setPath('userData', process.env.SS_DATA);
const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(async () => {
    logErr('start', 'StudySpace starting v' + app.getVersion());
    await openDb();
    // v2: the old particle background is replaced by Threads - switch it off once by default
    if (!rows("SELECT 1 FROM settings WHERE key='fx'")[0]) { run("INSERT INTO settings(key,value) VALUES('fx','0')"); schedulePersist(); }
    createWindow(); buildTray(); dailyBackup(); setInterval(reminderTick, 30000); setInterval(dailyBackup, 3 * 3600 * 1000);
    globalShortcut.register('CommandOrControl+Alt+S', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); win.webContents.send('quick'); } });
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
app.on('before-quit', () => { isQuitting = true; try { persist(); dailyBackup(); } catch {} });
app.on('window-all-closed', () => { if (isQuitting || !closeToTrayEnabled()) app.quit(); });

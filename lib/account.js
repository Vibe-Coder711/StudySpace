// Profiles, encrypted backups (local + Google Drive), Google link, backup schedule.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const vault = require('./vault');
const googleLib = require('./google');

module.exports = function init(ctx) {
  const { ipcMain, dialog, shell, safeStorage, app } = ctx;
  const google = ctx.google || googleLib.create({ shell, safeStorage, store });
  const win = () => ctx.getWin();
  const getSet = (k, d = '') => { const r = ctx.rows('SELECT value FROM settings WHERE key=?', [k])[0]; return r ? r.value : d; };
  const setSet = (k, v) => { ctx.run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)', [k, String(v)]); ctx.schedulePersist(); };
  const pad = n => String(n).padStart(2, '0');
  const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; };
  const safeName = s => String(s || 'profile').replace(/[^\w\-]+/g, '_').slice(0, 30) || 'profile';
  const err = e => ({ ok: false, error: (e && e.message) || String(e), code: e && e.code });

  // ---- saved backup password (only so scheduled backups can run; protected by Windows DPAPI) ----
  const keyFile = () => path.join(store.root(), 'bk.key');
  const hasPassword = () => fs.existsSync(keyFile());
  function savePassword(pw) {
    const raw = Buffer.from(String(pw));
    fs.writeFileSync(keyFile(), JSON.stringify(safeStorage && safeStorage.isEncryptionAvailable() ? { e: 1, d: safeStorage.encryptString(String(pw)).toString('base64') } : { e: 0, d: raw.toString('base64') }));
  }
  function getPassword() { try { const o = JSON.parse(fs.readFileSync(keyFile(), 'utf8')); const b = Buffer.from(o.d, 'base64'); return o.e ? safeStorage.decryptString(b) : b.toString(); } catch { return null; } }
  const encDir = () => { const d = getSet('bkLocalDir') || path.join(store.root(), 'encrypted-backups'); fs.mkdirSync(d, { recursive: true }); return d; };

  // ---- build / restore ----
  async function buildBackup(pw) {
    ctx.persist();
    const entries = [{ name: 'studyspace.db', data: fs.readFileSync(ctx.dbFile()) }];
    const ad = ctx.attDir(); let total = 0;
    for (const f of fs.readdirSync(ad)) {
      const p = path.join(ad, f), st = fs.statSync(p); if (!st.isFile()) continue;
      total += st.size; if (total > 1.5 * 1024 ** 3) throw new Error('Your attached files are over 1.5 GB, which is too big for one backup.');
      entries.push({ name: 'att/' + f, data: fs.readFileSync(p) });
    }
    const pr = store.active();
    entries.push({ name: 'profile.json', data: Buffer.from(JSON.stringify({ name: pr.name, photo: pr.photo, info: pr.info })) });
    return vault.seal({ v: 2, created: Date.now(), app: app.getVersion(), profileName: pr.name }, entries, pw);
  }
  async function restoreBuffer(buf, pw) {
    const { entries } = await vault.open(buf, pw);
    const dbE = entries.find(e => e.name === 'studyspace.db');
    if (!dbE) throw new Error('This backup has no study data in it.');
    ctx.validateDb(dbE.data);
    ctx.persist(); ctx.safetyCopy('before-restore');
    for (const e of entries) {
      if (!e.name.startsWith('att/')) continue;
      const f = path.basename(e.name.slice(4)); if (!f || f.startsWith('.')) continue;
      fs.writeFileSync(path.join(ctx.attDir(), f), e.data);
    }
    const pj = entries.find(e => e.name === 'profile.json');
    ctx.reopenDb(Buffer.from(dbE.data));
    if (pj) { try { const p = JSON.parse(pj.data.toString()); const me = store.active(); store.update(me.id, { name: me.name || p.name || '', photo: me.photo || p.photo || '', info: { ...p.info, ...(me.info.institution ? me.info : {}) } }); } catch {} }
    const w = win(); if (w && !w.isDestroyed()) w.webContents.reload();
    return true;
  }

  // ---- run a backup to local folder and/or Drive ----
  async function runBackup(pw, target) {
    const buf = await buildBackup(pw), name = `StudySpace-${safeName(store.active().name)}-${stamp()}.ssenc`, out = {};
    if (target === 'local' || target === 'both') {
      const f = path.join(encDir(), name); fs.writeFileSync(f, buf); out.local = f;
      const olds = fs.readdirSync(encDir()).filter(x => /^StudySpace-.*\.ssenc$/.test(x)).map(x => ({ x, t: fs.statSync(path.join(encDir(), x)).mtimeMs })).sort((a, b) => b.t - a.t).slice(5);
      for (const o of olds) { try { fs.unlinkSync(path.join(encDir(), o.x)); } catch {} }
    }
    if (target === 'drive' || target === 'both') {
      const pid = store.active().id;
      await google.upload(pid, name, buf, { ss: '2', profile: pid });
      out.drive = name;
      try { const mine = (await google.listBackups(pid)).filter(f => f.appProperties && f.appProperties.profile === pid).slice(5); for (const f of mine) await google.remove(pid, f.id); } catch {}
    }
    setSet('bkLast', Date.now()); setSet('bkMsg', 'OK ' + new Date().toISOString());
    return out;
  }
  let busy = false;
  async function tick(force) {
    if (busy) return; busy = true;
    try {
      const days = parseInt(getSet('bkFreq', '0'), 10); if (!days && !force) return;
      if (!force && Date.now() - Number(getSet('bkLast', '0')) < days * 86400000 - 3600000) return;
      const pw = getPassword(); if (!pw) return;
      let target = getSet('bkTarget', 'local'); const linked = !!store.active().google && google.configured();
      if (!linked && target !== 'local') target = 'local';
      await runBackup(pw, target);
    } catch (e) { try { setSet('bkMsg', 'ERR ' + (e.message || e)); } catch {} } finally { busy = false; }
  }

  // ---- IPC ----
  ipcMain.handle('prof:list', () => ({ active: store.load().active, list: store.list().map(store.publicView) }));
  ipcMain.handle('prof:save', (_, patch) => { const p = store.update(store.load().active, patch || {}); return store.publicView(p); });
  ipcMain.handle('prof:create', (_, name) => { const p = store.create(name); ctx.persist(); store.setActive(p.id); ctx.relaunch(); return { ok: true }; });
  ipcMain.handle('prof:switch', (_, id) => { if (!store.get(id)) return { ok: false }; ctx.persist(); store.setActive(id); ctx.relaunch(); return { ok: true }; });
  ipcMain.handle('prof:remove', async (_, id) => { if (id === store.load().active) return { ok: false, error: 'Switch to another profile first.' }; try { await google.revoke(id); } catch {} return { ok: store.remove(id) }; });

  ipcMain.handle('bk:status', () => ({ hasPassword: hasPassword(), freq: getSet('bkFreq', '0'), target: getSet('bkTarget', 'local'), last: Number(getSet('bkLast', '0')), msg: getSet('bkMsg', ''), dir: encDir(), googleReady: google.configured(), linked: store.active().google ? store.active().google.email : null }));
  ipcMain.handle('bk:config', (_, c) => { if (c.freq != null) setSet('bkFreq', c.freq); if (c.target) setSet('bkTarget', c.target); if (c.dir != null) setSet('bkLocalDir', c.dir); return true; });
  ipcMain.handle('bk:chooseDir', async () => { const r = await dialog.showOpenDialog(win(), { title: 'Choose a folder for backups', properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
  ipcMain.handle('bk:setPassword', (_, pw) => { try { if (!pw || String(pw).length < 6) return err(new Error('Use at least 6 characters.')); savePassword(pw); return { ok: true }; } catch (e) { return err(e); } });
  ipcMain.handle('bk:clearPassword', () => { try { fs.unlinkSync(keyFile()); } catch {} return { ok: true }; });
  ipcMain.handle('bk:now', async (_, o) => { try { const pw = (o && o.password) || getPassword(); if (!pw) return err(new Error('Set a backup password first.')); let t = (o && o.target) || getSet('bkTarget', 'local'); if (t !== 'local' && !store.active().google) t = 'local'; return { ok: true, ...(await runBackup(pw, t)) }; } catch (e) { return err(e); } });
  ipcMain.handle('bk:saveAs', async (_, pw) => { try { const buf = await buildBackup(pw); const r = await dialog.showSaveDialog(win(), { title: 'Save encrypted backup', defaultPath: `StudySpace-${safeName(store.active().name)}-${stamp()}.ssenc`, filters: [{ name: 'StudySpace encrypted backup', extensions: ['ssenc'] }] }); if (r.canceled) return { ok: false, cancelled: true }; fs.writeFileSync(r.filePath, buf); return { ok: true, path: r.filePath }; } catch (e) { return err(e); } });
  ipcMain.handle('bk:pick', async () => { const r = await dialog.showOpenDialog(win(), { title: 'Choose an encrypted backup', properties: ['openFile'], defaultPath: encDir(), filters: [{ name: 'StudySpace encrypted backup', extensions: ['ssenc'] }] }); return r.canceled ? null : r.filePaths[0]; });
  ipcMain.handle('bk:restoreFile', async (_, f, pw) => { try { await restoreBuffer(fs.readFileSync(f), pw); return { ok: true }; } catch (e) { return err(e); } });

  ipcMain.handle('g:status', () => ({ ready: google.configured(), linked: store.active().google || null }));
  const flag = id => path.join(store.root(id), 'pending-restore.json');
  const brief = fs => fs.map(f => ({ id: f.id, name: f.name, size: Number(f.size || 0), time: f.modifiedTime }));
  ipcMain.handle('g:link', async () => {
    try {
      const r = await google.signIn(), me = store.active();
      const other = store.list().find(p => p.id !== me.id && p.google && p.google.email === r.email);
      if (other) return err(new Error(`${r.email} is already linked to the profile "${other.name || other.id}".`));
      google.saveTokens(me.id, { refresh: r.refresh, access: r.access, exp: r.exp });
      const pic = await google.pictureData(r.picture);
      store.update(me.id, { google: { email: r.email, name: r.name }, email: me.email || r.email, ...(me.name ? {} : { name: r.name }), ...(me.photo || !pic ? {} : { photo: pic }) });
      let backups = []; try { backups = brief(await google.listBackups(me.id)); } catch {}
      return { ok: true, email: r.email, backups };
    } catch (e) { return err(e); }
  });
  ipcMain.handle('g:signin', async () => {
    try {
      const r = await google.signIn(), pic = await google.pictureData(r.picture), me = store.active();
      let target = store.list().find(p => p.google && p.google.email === r.email), switched = false;
      if (!target) { if (!me.google && !me.name) target = me; else { target = store.create(r.name || r.email); switched = true; } }
      else if (target.id !== me.id) switched = true;
      google.saveTokens(target.id, { refresh: r.refresh, access: r.access, exp: r.exp });
      store.update(target.id, { google: { email: r.email, name: r.name }, email: r.email, ...(target.name ? {} : { name: r.name }), ...(target.photo || !pic ? {} : { photo: pic }) });
      let backups = []; try { backups = brief(await google.listBackups(target.id)); } catch {}
      if (switched) { fs.writeFileSync(flag(target.id), JSON.stringify({ email: r.email })); ctx.persist(); store.setActive(target.id); ctx.relaunch(); return { ok: true, switched: true }; }
      return { ok: true, email: r.email, backups };
    } catch (e) { return err(e); }
  });
  ipcMain.handle('g:pending', async () => { try { const f = flag(); if (!fs.existsSync(f)) return null; fs.unlinkSync(f); return { backups: brief(await google.listBackups(store.active().id)), email: store.active().google && store.active().google.email }; } catch { return null; } });
  ipcMain.handle('g:list', async () => { try { return { ok: true, backups: brief(await google.listBackups(store.active().id)) }; } catch (e) { return err(e); } });
  ipcMain.handle('g:restore', async (_, fileId, pw) => { try { const buf = await google.download(store.active().id, fileId); await restoreBuffer(buf, pw); return { ok: true }; } catch (e) { return err(e); } });
  ipcMain.handle('g:unlink', async () => { const me = store.active(); try { await google.revoke(me.id); } catch {} google.clearTokens(me.id); store.update(me.id, { google: null }); setSet('bkTarget', 'local'); return { ok: true }; });

  setTimeout(() => tick(false), 20000);
  setInterval(() => tick(false), 30 * 60 * 1000);
  return { tick, buildBackup, restoreBuffer, runBackup, google };
};

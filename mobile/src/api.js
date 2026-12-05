// window.api for the phone: exactly the same functions the Windows version exposes, so the same screens work unchanged.
import * as DB from './db.js';
import * as F from './files.js';
import * as P from './profiles.js';
import * as A from './account.js';
import { uuid, u8ToB64, ymd } from './util.js';
import { LocalNotifications } from '@capacitor/local-notifications';
import { onTimerPush } from './notify.js';

const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
const attDir = () => P.attDirName(P.active().id);
export const ready = (async () => { await P.load(); await DB.open(); })();
const W = fn => async (...a) => { await ready; return fn(...a); };
const cbs = { cmd: [], quick: [], timer: [] };

export const api = {
  all: W((sql, p) => DB.rows(sql, p)),
  run: W((sql, p) => { const r = DB.run(sql, p); DB.schedulePersist(); return r; }),
  tx: W(list => { DB.tx(list); return true; }),
  flush: W(async () => { await DB.persist(); return true; }),
  info: W(async () => { const counts = {}; for (const t of ['subjects', 'courses', 'topics', 'sessions', 'notes']) counts[t] = DB.rows(`SELECT COUNT(*) c FROM ${t}`)[0].c; return { dbFile: 'Private app storage', size: DB.bytes().length, version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'android', counts }; }),
  backup: W(async () => { await DB.persist(); const r = await A.shareBytes(`StudySpace-backup-${ymd(new Date())}.ssbackup`, DB.bytes()); return r.ok ? { ok: true, path: r.path } : { ok: false }; }),
  restore: W(async () => {
    const f = (await A.pickFile('.ssbackup,.db,application/octet-stream'))[0]; if (!f) return { ok: false };
    const buf = new Uint8Array(await f.arrayBuffer());
    try { DB.validate(buf); } catch (e) { return { ok: false, error: 'This file is not a valid StudySpace backup (' + e.message + ').' }; }
    const safety = await DB.safetyCopy('before-restore'); await DB.replace(buf); return { ok: true, safety };
  }),
  exportJson: W(async () => { const out = { app: 'StudySpace', format: 1, exported: new Date().toISOString(), tables: {} }; for (const t of DB.TABLES) out.tables[t] = DB.rows(`SELECT * FROM ${t}`); const r = await A.shareBytes(`StudySpace-export-${ymd(new Date())}.json`, new TextEncoder().encode(JSON.stringify(out, null, 1)), 'application/json'); return r.ok ? { ok: true, path: r.path } : { ok: false }; }),
  importJson: W(async () => {
    const f = (await A.pickFile('.json,application/json'))[0]; if (!f) return { ok: false };
    let data; try { data = JSON.parse(await f.text()); if (data.app !== 'StudySpace' || !data.tables) throw new Error('bad'); } catch { return { ok: false, error: 'This is not a StudySpace export file.' }; }
    const safety = await DB.safetyCopy('before-import');
    try {
      const list = []; for (const t of [...DB.TABLES].reverse()) list.push({ sql: `DELETE FROM ${t}` });
      for (const t of DB.TABLES) for (const row of (data.tables[t] || [])) { const cols = Object.keys(row); if (!cols.length) continue; list.push({ sql: `INSERT INTO ${t}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, params: cols.map(c => row[c]) }); }
      DB.tx(list); await DB.persist();
    } catch (e) { return { ok: false, error: 'Import failed, nothing changed: ' + e.message }; }
    return { ok: true, safety };
  }),
  clear: W(async () => { const safety = await DB.safetyCopy('before-clear'); DB.tx([...DB.TABLES].reverse().map(t => ({ sql: `DELETE FROM ${t}` }))); await DB.persist(); return { ok: true, safety }; }),
  notify: W(async (title, body) => { try { await LocalNotifications.schedule({ notifications: [{ id: Math.floor(Math.random() * 2e9), title, body, channelId: 'reminders', schedule: { at: new Date(Date.now() + 400) } }] }); } catch {} return true; }),
  bgInfo: async () => ({ startAtLogin: false }), setStartAtLogin: async () => true,
  backupInfo: W(async () => ({ dir: 'Private app storage', files: (await DB.safetyList()).map(n => ({ name: n, size: 0, mtime: 0 })) })), openBackups: async () => true,

  attAdd: W(async (type, id) => {
    const files = await A.pickFile('.pdf,.png,.jpg,.jpeg,.gif,.webp,.bmp,application/pdf,image/*', true); let added = 0, skipped = 0;
    await F.mkdir(attDir());
    for (const f of files) {
      try {
        if (f.size > 80 * 1024 * 1024) { skipped++; continue; }
        const ext = (f.name.split('.').pop() || '').toLowerCase(); if (!MIME[ext]) { skipped++; continue; }
        const aid = uuid(), stored = aid + '.' + ext; await F.writeBin(`${attDir()}/${stored}`, new Uint8Array(await f.arrayBuffer()));
        DB.run('INSERT INTO attachments(id,owner_type,owner_id,name,mime,size,stored,created_at) VALUES(?,?,?,?,?,?,?,?)', [aid, type, id, f.name, MIME[ext], f.size, stored, new Date().toISOString()]); added++;
      } catch { skipped++; }
    }
    DB.schedulePersist(); return { added, skipped };
  }),
  attOpen: W(async id => {
    const r = DB.rows('SELECT stored,name,mime FROM attachments WHERE id=?', [id])[0]; if (!r) return 'Missing record';
    const u = await F.readBin(`${attDir()}/${r.stored}`); if (!u) return 'This file is not on this device (it was not included in the backup).';
    const out = await A.shareBytes(r.name || r.stored, u, r.mime); return out.ok || out.cancelled ? '' : 'Could not open the file.';
  }),
  attPreview: W(async id => { const r = DB.rows('SELECT stored,mime FROM attachments WHERE id=?', [id])[0]; if (!r || !r.mime.startsWith('image/')) return null; const u = await F.readBin(`${attDir()}/${r.stored}`); if (!u || u.length > 20 * 1024 * 1024) return null; return `data:${r.mime};base64,` + u8ToB64(u); }),
  attRemove: W(async id => { for (const a of DB.rows('SELECT stored FROM attachments WHERE id=?', [id])) await F.remove(`${attDir()}/${a.stored}`); DB.run('DELETE FROM attachments WHERE id=?', [id]); DB.schedulePersist(); return true; }),
  attPurge: W(async ids => { if (!ids.length) return true; const q = ids.map(() => '?').join(','); for (const a of DB.rows(`SELECT stored FROM attachments WHERE owner_id IN (${q})`, ids)) await F.remove(`${attDir()}/${a.stored}`); DB.run(`DELETE FROM attachments WHERE owner_id IN (${q})`, ids); DB.schedulePersist(); return true; }),
  attMissing: W(async ids => { const out = []; for (const id of ids || []) { const r = DB.rows('SELECT stored FROM attachments WHERE id=?', [id])[0]; if (!r || !(await F.exists(`${attDir()}/${r.stored}`))) out.push(id); } return out; }),
  attFolder: async () => '',
  setIcon: () => {}, skinTheme: t => { window.dispatchEvent(new CustomEvent('ss-skin', { detail: t })); },

  profList: W(async () => ({ active: (await P.load()).active, list: (await P.load()).list.map(P.view) })),
  profSave: W(async p => P.view(await P.update(P.active().id, p || {}))),
  profCreate: W(async n => { const p = await P.create(n); await DB.persist(); await P.setActive(p.id); location.reload(); return { ok: true }; }),
  profSwitch: W(async id => { if (!P.get(id)) return { ok: false }; await DB.persist(); await P.setActive(id); location.reload(); return { ok: true }; }),
  profRemove: W(async id => { if (id === P.active().id) return { ok: false, error: 'Switch to another profile first.' }; try { const mod = await import('./google.js'); await mod.revoke(id); } catch {} return { ok: await P.remove(id) }; }),

  bkStatus: W(() => A.status()),
  bkConfig: W(c => { if (c.freq != null) DB.setSet('bkFreq', c.freq); if (c.target) DB.setSet('bkTarget', c.target); return true; }),
  bkChooseDir: async () => null, bkSetPassword: W(p => A.setPassword(p)), bkClearPassword: W(() => A.clearPassword()),
  bkNow: W(async o => { try { const pw = (o && o.password) || await A.getPassword(); if (!pw) return { ok: false, error: 'Set a backup password first.' }; let t = (o && o.target) || DB.getSet('bkTarget', 'local'); if (t !== 'local' && !P.active().google) t = 'local'; return { ok: true, ...(await A.runBackup(pw, t)) }; } catch (e) { return { ok: false, error: e.message }; } }),
  bkSaveAs: W(async pw => { try { const buf = await A.buildBackup(pw); return await A.shareBytes(`StudySpace-${(P.active().name || 'profile').replace(/[^\w-]+/g, '_')}-${ymd(new Date())}.ssenc`, buf); } catch (e) { return { ok: false, error: e.message }; } }),
  bkPick: W(() => A.pickBackupFile()), bkRestoreFile: W((f, p) => A.restoreFromPicked(f, p)),
  gStatus: W(async () => ({ ready: (await import('./google.js')).configured(), linked: P.active().google || null })),
  gLink: W(() => A.gLink()), gSignin: W(() => A.gSignin()), gPending: W(() => A.gPending()), gList: W(() => A.gList()), gRestore: W((i, p) => A.gRestore(i, p)), gUnlink: W(() => A.gUnlink()),

  winMin: () => {}, winMax: () => {}, winClose: () => {}, winState: async () => false,
  toggleMini: async () => false, pushTimer: s => { onTimerPush(s); },
  onCmd: cb => cbs.cmd.push(cb), onQuick: cb => cbs.quick.push(cb), onTimerState: cb => cbs.timer.push(cb), miniCmd: () => {}, openMain: () => {}
};

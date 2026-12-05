// The study database: the same SQLite file format as Windows (sql.js), saved in the app's private storage.
import MIGRATIONS from './_migrations.js';
import * as F from './files.js';
import * as P from './profiles.js';
import { ymd } from './util.js';

export const TABLES = ['subjects', 'courses', 'topics', 'notes', 'targets', 'sessions', 'active_timer', 'routine', 'goals', 'revisions', 'bookmarks', 'settings', 'activity', 'exams', 'flashcards', 'attachments'];
let SQL = null, db = null, saveTimer = 0; const listeners = [];
export const onWrite = fn => listeners.push(fn);
const file = () => P.dbName(P.active().id);

export function migrate(d) {
  const v = d.exec('PRAGMA user_version')[0].values[0][0];
  MIGRATIONS.forEach((sql, i) => { if (i + 1 > v) { d.exec('BEGIN'); try { d.exec(sql); d.exec('PRAGMA user_version=' + (i + 1)); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; } } });
}
export async function open() {
  if (!SQL) SQL = await window.initSqlJs({ locateFile: f => 'sqljs/' + f });
  const bytes = await F.readBin(file());
  db = bytes && bytes.length ? new SQL.Database(bytes) : new SQL.Database();
  db.exec('PRAGMA foreign_keys=ON'); migrate(db); await persist();
}
export async function persist() { if (!db) return; await F.writeBin(file(), db.export()); }
export function schedulePersist() { clearTimeout(saveTimer); saveTimer = setTimeout(() => persist().catch(() => {}), 250); }
export function rows(sql, params = []) { const st = db.prepare(sql); st.bind(params); const out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out; }
export function run(sql, params = []) { db.run(sql, params); touched(sql); return { changes: db.getRowsModified() }; }
export function tx(list) { db.exec('BEGIN'); try { for (const s of list) { db.run(s.sql, s.params || []); touched(s.sql); } db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } schedulePersist(); }
function touched(sql) { if (/\b(routine|exams|goals|targets|settings|courses|subjects)\b/i.test(sql)) for (const f of listeners) f(); }
export const bytes = () => db.export();
export function validate(buf) {
  let t; try {
    t = new SQL.Database(buf);
    const names = (t.exec("SELECT name FROM sqlite_master WHERE type='table'")[0] || { values: [] }).values.map(r => r[0]);
    for (const n of ['subjects', 'courses', 'topics', 'notes', 'sessions', 'targets']) if (!names.includes(n)) throw new Error('Missing table ' + n);
    if (t.exec('PRAGMA integrity_check')[0].values[0][0] !== 'ok') throw new Error('Integrity check failed');
    return true;
  } finally { if (t) t.close(); }
}
export async function replace(buf) { try { db.close(); } catch {} db = new SQL.Database(buf); db.exec('PRAGMA foreign_keys=ON'); migrate(db); await persist(); }
export const getSet = (k, d = '') => { const r = rows('SELECT value FROM settings WHERE key=?', [k])[0]; return r ? r.value : d; };
export const setSet = (k, v) => { run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)', [k, String(v)]); schedulePersist(); };

// daily safety copies (plain database copies, kept 7 days) - same idea as the Windows app
export async function safetyCopy(tag) {
  const dir = 'backups_' + P.active().id; await F.mkdir(dir);
  const name = `${tag === 'auto' ? 'daily-' + ymd(new Date()) : tag + '-' + Date.now()}.ssbackup`;
  await F.writeBin(`${dir}/${name}`, db.export());
  const all = (await F.list(dir)).map(f => f.name).filter(n => n.startsWith('daily-')).sort().reverse();
  for (const old of all.slice(7)) await F.remove(`${dir}/${old}`);
  return name;
}
export async function safetyList() { const dir = 'backups_' + P.active().id; return (await F.list(dir)).map(f => f.name).filter(n => n.endsWith('.ssbackup')).sort().reverse(); }

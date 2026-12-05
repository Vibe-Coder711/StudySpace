// Encrypted backups (phone storage + Google Drive), Google link and the backup schedule. Port of lib/account.js.
import { Preferences } from '@capacitor/preferences';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import * as DB from './db.js';
import * as F from './files.js';
import * as P from './profiles.js';
import * as V from './vault.js';
import * as G from './google.js';
import { enc, dec, pad, u8ToB64 } from './util.js';

const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; };
const safeName = s => String(s || 'profile').replace(/[^\w-]+/g, '_').slice(0, 30) || 'profile';
const err = e => ({ ok: false, error: (e && e.message) || String(e), code: e && e.code });
const pid = () => P.active().id;
const attDir = () => P.attDirName(pid());
const encDir = () => 'enc_' + pid();
const pwKey = () => 'bkpw_' + pid();
const picked = new Map();

export async function hasPassword() { const r = await Preferences.get({ key: pwKey() }); return !!r.value; }
export async function getPassword() { const r = await Preferences.get({ key: pwKey() }); return r.value || null; }
export async function setPassword(pw) { if (!pw || String(pw).length < 6) return err(new Error('Use at least 6 characters.')); await Preferences.set({ key: pwKey(), value: String(pw) }); return { ok: true }; }
export async function clearPassword() { await Preferences.remove({ key: pwKey() }); return { ok: true }; }

export async function buildBackup(pw) {
  await DB.persist();
  const entries = [{ name: 'studyspace.db', data: DB.bytes() }]; let total = 0;
  for (const f of await F.list(attDir())) { const u = await F.readBin(`${attDir()}/${f.name}`); if (!u) continue; total += u.length; if (total > 400 * 1024 * 1024) throw new Error('Your attached files are too big for one backup on a phone (over 400 MB).'); entries.push({ name: 'att/' + f.name, data: u }); }
  const pr = P.active();
  entries.push({ name: 'profile.json', data: enc.encode(JSON.stringify({ name: pr.name, photo: pr.photo, info: pr.info })) });
  return V.seal({ v: 2, created: Date.now(), app: 'android', profileName: pr.name }, entries, pw);
}
export async function restoreBuffer(buf, pw) {
  const { entries } = await V.open(buf, pw);
  const dbE = entries.find(e => e.name === 'studyspace.db'); if (!dbE) throw new Error('This backup has no study data in it.');
  const data = new Uint8Array(dbE.data); DB.validate(data);
  await DB.persist(); await DB.safetyCopy('before-restore');
  await F.mkdir(attDir());
  for (const e of entries) { if (!e.name.startsWith('att/')) continue; const f = e.name.slice(4).split('/').pop(); if (!f || f.startsWith('.')) continue; await F.writeBin(`${attDir()}/${f}`, new Uint8Array(e.data)); }
  const pj = entries.find(e => e.name === 'profile.json');
  await DB.replace(data);
  if (pj) { try { const p = JSON.parse(dec.decode(pj.data)), me = P.active(); await P.update(me.id, { name: me.name || p.name || '', photo: me.photo || p.photo || '', info: { ...p.info, ...(me.info.institution ? me.info : {}) } }); } catch {} }
  setTimeout(() => location.reload(), 300);
  return true;
}
export async function runBackup(pw, target) {
  const buf = await buildBackup(pw), name = `StudySpace-${safeName(P.active().name)}-${stamp()}.ssenc`, out = {};
  if (target === 'local' || target === 'both') {
    await F.mkdir(encDir()); await F.writeBin(`${encDir()}/${name}`, buf); out.local = name;
    const names = (await F.list(encDir())).map(f => f.name).filter(n => /^StudySpace-.*\.ssenc$/.test(n)).sort().reverse();
    for (const o of names.slice(5)) await F.remove(`${encDir()}/${o}`);
  }
  if (target === 'drive' || target === 'both') {
    await G.upload(pid(), name, buf, { ss: '2', profile: pid() }); out.drive = name;
    try { const mine = (await G.listBackups(pid())).filter(f => f.appProperties && f.appProperties.profile === pid()).slice(5); for (const f of mine) await G.remove(pid(), f.id); } catch {}
  }
  DB.setSet('bkLast', Date.now()); DB.setSet('bkMsg', 'OK ' + new Date().toISOString());
  return out;
}
let busy = false;
export async function tick(force) {
  if (busy) return; busy = true;
  try {
    const days = parseInt(DB.getSet('bkFreq', '0'), 10); if (!days && !force) return;
    if (!force && Date.now() - Number(DB.getSet('bkLast', '0')) < days * 86400000 - 3600000) return;
    const pw = await getPassword(); if (!pw) return;
    let target = DB.getSet('bkTarget', 'local'); const linked = !!P.active().google && G.configured();
    if (!linked && target !== 'local') target = 'local';
    await runBackup(pw, target);
  } catch (e) { try { DB.setSet('bkMsg', 'ERR ' + (e.message || e)); } catch {} } finally { busy = false; }
}
export function pickFile(accept, multiple) {
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept || ''; i.multiple = !!multiple; i.style.display = 'none';
    i.onchange = () => { res([...i.files]); i.remove(); }; i.oncancel = () => { res([]); i.remove(); };
    document.body.append(i); i.click();
  });
}
export async function shareBytes(name, u8, mime) {
  try {
    await Filesystem.writeFile({ path: 'share/' + name, data: u8ToB64(u8), directory: Directory.Cache, recursive: true });
    const { uri } = await Filesystem.getUri({ path: 'share/' + name, directory: Directory.Cache });
    await Share.share({ title: name, files: [uri], dialogTitle: 'Save or send' }); return { ok: true, path: name };
  } catch (e) {
    if (/cancel/i.test(String(e && e.message))) return { ok: false, cancelled: true };
    const url = URL.createObjectURL(new Blob([u8], { type: mime || 'application/octet-stream' })); const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); return { ok: true, path: name };
  }
}
const brief = fs => fs.map(f => ({ id: f.id, name: f.name, size: Number(f.size || 0), time: f.modifiedTime }));
const flagKey = id => 'gpend_' + id;
export async function gLink() {
  try {
    const r = await G.signIn(), me = P.active();
    const other = (await P.load()).list.find(p => p.id !== me.id && p.google && p.google.email === r.email);
    if (other) return err(new Error(`${r.email} is already linked to the profile "${other.name || other.id}".`));
    await G.saveTokens(me.id, { refresh: r.refresh, access: r.access, exp: r.exp });
    const pic = await G.pictureData(r.picture);
    await P.update(me.id, { google: { email: r.email, name: r.name }, email: me.email || r.email, ...(me.name ? {} : { name: r.name }), ...(me.photo || !pic ? {} : { photo: pic }) });
    let backups = []; try { backups = brief(await G.listBackups(me.id)); } catch {}
    return { ok: true, email: r.email, backups };
  } catch (e) { return err(e); }
}
export async function gSignin() {
  try {
    const r = await G.signIn(), pic = await G.pictureData(r.picture), me = P.active(), all = (await P.load()).list;
    let target = all.find(p => p.google && p.google.email === r.email), switched = false;
    if (!target) { if (!me.google && !me.name) target = me; else { target = await P.create(r.name || r.email); switched = true; } } else if (target.id !== me.id) switched = true;
    await G.saveTokens(target.id, { refresh: r.refresh, access: r.access, exp: r.exp });
    await P.update(target.id, { google: { email: r.email, name: r.name }, email: r.email, ...(target.name ? {} : { name: r.name }), ...(target.photo || !pic ? {} : { photo: pic }) });
    let backups = []; try { backups = brief(await G.listBackups(target.id)); } catch {}
    if (switched) { await Preferences.set({ key: flagKey(target.id), value: '1' }); await DB.persist(); await P.setActive(target.id); location.reload(); return { ok: true, switched: true }; }
    return { ok: true, email: r.email, backups };
  } catch (e) { return err(e); }
}
export async function gPending() {
  try { const r = await Preferences.get({ key: flagKey(pid()) }); if (!r.value) return null; await Preferences.remove({ key: flagKey(pid()) }); return { backups: brief(await G.listBackups(pid())), email: P.active().google && P.active().google.email }; } catch { return null; }
}
export async function gList() { try { return { ok: true, backups: brief(await G.listBackups(pid())) }; } catch (e) { return err(e); } }
export async function gRestore(fileId, pw) { try { const buf = await G.download(pid(), fileId); await restoreBuffer(buf, pw); return { ok: true }; } catch (e) { return err(e); } }
export async function gUnlink() { const me = P.active(); try { await G.revoke(me.id); } catch {} await G.clearTokens(me.id); await P.update(me.id, { google: null }); DB.setSet('bkTarget', 'local'); return { ok: true }; }
export async function status() {
  const pr = P.active();
  return { hasPassword: await hasPassword(), freq: DB.getSet('bkFreq', '0'), target: DB.getSet('bkTarget', 'local'), last: Number(DB.getSet('bkLast', '0')), msg: DB.getSet('bkMsg', ''), dir: 'Private app storage on this phone', googleReady: G.configured(), linked: pr.google ? pr.google.email : null };
}
export async function pickBackupFile() { const f = (await pickFile('.ssenc,application/octet-stream', false))[0]; if (!f) return null; picked.set(f.name, f); return f.name; }
export async function restoreFromPicked(name, pw) { try { const f = picked.get(name); if (!f) throw new Error('Choose the file again.'); await restoreBuffer(new Uint8Array(await f.arrayBuffer()), pw); return { ok: true }; } catch (e) { return err(e); } }

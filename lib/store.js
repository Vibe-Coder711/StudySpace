// Profiles: one folder of data per person. The first profile ("main") keeps using the old data location,
// so nobody loses their existing progress.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

let cache = null;
const file = () => path.join(app.getPath('userData'), 'profiles.json');
const blank = (id, name = '') => ({ id, name, email: '', photo: '', info: { institution: '', field: '', bio: '' }, created: Date.now(), google: null });

function load() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { cache = null; }
  if (!cache || !Array.isArray(cache.list) || !cache.list.length) cache = { active: 'main', list: [blank('main')] };
  if (!cache.list.find(p => p.id === cache.active)) cache.active = cache.list[0].id;
  return cache;
}
function save() { fs.writeFileSync(file() + '.tmp', JSON.stringify(load(), null, 2)); fs.renameSync(file() + '.tmp', file()); }
const list = () => load().list;
const active = () => load().list.find(p => p.id === load().active);
const get = id => load().list.find(p => p.id === id);
function root(id) {
  id = id || load().active;
  const r = id === 'main' ? app.getPath('userData') : path.join(app.getPath('userData'), 'profiles', id);
  fs.mkdirSync(r, { recursive: true });
  return r;
}
function update(id, patch) {
  const p = get(id); if (!p) return null;
  for (const k of ['name', 'email', 'photo']) if (typeof patch[k] === 'string') p[k] = patch[k].slice(0, k === 'photo' ? 400000 : 200);
  if (patch.info && typeof patch.info === 'object') for (const k of ['institution', 'field', 'bio']) if (typeof patch.info[k] === 'string') p.info[k] = patch.info[k].slice(0, 500);
  if ('google' in patch) p.google = patch.google;
  save(); return p;
}
function create(name) {
  const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  load().list.push(blank(id, String(name || '').slice(0, 60)));
  save(); return get(id);
}
function setActive(id) { if (!get(id)) return false; load().active = id; save(); return true; }
function remove(id) {
  if (id === 'main' || !get(id)) return false;
  const c = load(); c.list = c.list.filter(p => p.id !== id);
  if (c.active === id) c.active = 'main';
  save();
  try { fs.rmSync(path.join(app.getPath('userData'), 'profiles', id), { recursive: true, force: true }); } catch {}
  return true;
}
const publicView = p => p && ({ id: p.id, name: p.name, email: p.email, photo: p.photo, info: p.info, google: p.google ? { email: p.google.email, name: p.google.name } : null, active: p.id === load().active });
module.exports = { load, save, list, active, get, root, update, create, setActive, remove, publicView, _reset: () => { cache = null; } };

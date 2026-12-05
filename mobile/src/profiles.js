// Profiles (several people on one phone). Same shape as the desktop app; "main" keeps the original file names.
import { Preferences } from '@capacitor/preferences';
let cache = null;
const blank = (id, name = '') => ({ id, name, email: '', photo: '', info: { institution: '', field: '', bio: '' }, created: Date.now(), google: null });
export async function load() {
  if (cache) return cache;
  try { const r = await Preferences.get({ key: 'profiles' }); cache = r.value ? JSON.parse(r.value) : null; } catch { cache = null; }
  if (!cache || !Array.isArray(cache.list) || !cache.list.length) cache = { active: 'main', list: [blank('main')] };
  if (!cache.list.find(p => p.id === cache.active)) cache.active = cache.list[0].id;
  return cache;
}
export const save = async () => { await Preferences.set({ key: 'profiles', value: JSON.stringify(cache) }); };
export const active = () => cache.list.find(p => p.id === cache.active);
export const get = id => cache.list.find(p => p.id === id);
export const dbName = id => (id === 'main' ? 'studyspace.sqlite' : `p_${id}.sqlite`);
export const attDirName = id => (id === 'main' ? 'attachments' : `att_${id}`);
export async function update(id, patch) {
  const p = get(id); if (!p) return null;
  for (const k of ['name', 'email', 'photo']) if (typeof patch[k] === 'string') p[k] = patch[k].slice(0, k === 'photo' ? 400000 : 200);
  if (patch.info && typeof patch.info === 'object') for (const k of ['institution', 'field', 'bio']) if (typeof patch.info[k] === 'string') p.info[k] = patch.info[k].slice(0, 500);
  if ('google' in patch) p.google = patch.google;
  await save(); return p;
}
export async function create(name) { const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); cache.list.push(blank(id, String(name || '').slice(0, 60))); await save(); return get(id); }
export async function setActive(id) { if (!get(id)) return false; cache.active = id; await save(); return true; }
export async function remove(id) { if (id === 'main' || !get(id)) return false; cache.list = cache.list.filter(p => p.id !== id); if (cache.active === id) cache.active = 'main'; await save(); return true; }
export const view = p => p && ({ id: p.id, name: p.name, email: p.email, photo: p.photo, info: p.info, google: p.google ? { email: p.google.email, name: p.google.name } : null, active: p.id === cache.active });

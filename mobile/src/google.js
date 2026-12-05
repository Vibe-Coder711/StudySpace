// Google sign-in + Drive backup on Android: OAuth with PKCE through the system browser (no client secret needed for
// an Android client). Only the hidden "appDataFolder" of Drive is used - the app cannot see any other file.
import { Preferences } from '@capacitor/preferences';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { enc } from './util.js';

const CLIENT_ID = typeof __GOOGLE_ANDROID_CLIENT_ID__ === 'string' ? __GOOGLE_ANDROID_CLIENT_ID__ : '';
const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.appdata';
export const cfg = { authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token', driveApi: 'https://www.googleapis.com/drive/v3', driveUpload: 'https://www.googleapis.com/upload/drive/v3', clientId: CLIENT_ID };
export const configured = () => !!cfg.clientId;
const scheme = () => 'com.googleusercontent.apps.' + cfg.clientId.replace('.apps.googleusercontent.com', '');
const redirectUri = () => scheme() + ':/oauth2redirect';
const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));

const tokKey = id => 'gtok_' + id;
export async function saveTokens(id, t) { await Preferences.set({ key: tokKey(id), value: JSON.stringify(t) }); }
export async function loadTokens(id) { try { const r = await Preferences.get({ key: tokKey(id) }); return r.value ? JSON.parse(r.value) : null; } catch { return null; } }
export async function clearTokens(id) { await Preferences.remove({ key: tokKey(id) }); }

async function tokenCall(params) {
  const r = await fetch(cfg.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: cfg.clientId, ...params }).toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.error || 'Google sign-in failed (' + r.status + ')');
  return j;
}
export async function accessToken(id) {
  if (!configured()) throw new Error('Google linking is not enabled in this build of the app.');
  const t = await loadTokens(id); if (!t || !t.refresh) throw new Error('Google account is not linked.');
  if (t.access && t.exp > Date.now() + 60000) return t.access;
  const j = await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh });
  await saveTokens(id, { ...t, access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 });
  return j.access_token;
}
export async function signIn() {
  if (!configured()) throw new Error('Google linking is not enabled in this build of the app.');
  const verifier = rand(48), state = rand(16);
  const challenge = b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
  const code = await new Promise(async (resolve, reject) => {
    let sub; const timer = setTimeout(() => { sub && sub.remove(); reject(new Error('Sign-in took too long. Please try again.')); }, 5 * 60 * 1000);
    sub = await App.addListener('appUrlOpen', ev => {
      if (!ev.url || !ev.url.startsWith(scheme() + ':')) return;
      clearTimeout(timer); sub.remove(); try { Browser.close(); } catch {}
      const u = new URL(ev.url.replace(scheme() + ':/', 'https://x/'));
      if (u.searchParams.get('state') === state && u.searchParams.get('code')) resolve(u.searchParams.get('code')); else reject(new Error('Sign-in was cancelled.'));
    });
    const url = cfg.authUrl + '?' + new URLSearchParams({ client_id: cfg.clientId, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPES, code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent select_account' });
    await Browser.open({ url });
  });
  const j = await tokenCall({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri() });
  if (!j.refresh_token) throw new Error('Google did not give permission to stay connected. Please try again.');
  let me = {}; try { me = JSON.parse(atob(String(j.id_token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch {}
  return { refresh: j.refresh_token, access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, email: me.email || '', name: me.name || '', picture: me.picture || '' };
}
export async function pictureData(url) {
  try { if (!url) return ''; const r = await fetch(url); const b = new Uint8Array(await r.arrayBuffer()); if (b.length > 300000) return ''; return 'data:' + (r.headers.get('content-type') || 'image/jpeg') + ';base64,' + btoa(String.fromCharCode(...b)); } catch { return ''; }
}
async function api(id, url, opt = {}) {
  const tok = await accessToken(id);
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + tok, ...(opt.headers || {}) } });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error('Google Drive said no (' + r.status + '). ' + t.slice(0, 160)); }
  return r;
}
export async function listBackups(id) {
  const r = await api(id, cfg.driveApi + '/files?' + new URLSearchParams({ spaces: 'appDataFolder', q: "name contains '.ssenc' and trashed=false", fields: 'files(id,name,size,modifiedTime,appProperties)', orderBy: 'modifiedTime desc', pageSize: '50' }));
  return (await r.json()).files || [];
}
export async function upload(id, name, u8, props) {
  const start = await api(id, cfg.driveUpload + '/files?uploadType=resumable', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(u8.length) }, body: JSON.stringify({ name, parents: ['appDataFolder'], appProperties: props || {} }) });
  const loc = start.headers.get('location'); if (!loc) throw new Error('Google Drive did not accept the upload.');
  const put = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: u8 });
  if (!put.ok) throw new Error('Upload to Google Drive failed (' + put.status + ').');
  return put.json();
}
export async function download(id, fileId) { const r = await api(id, cfg.driveApi + '/files/' + encodeURIComponent(fileId) + '?alt=media'); return new Uint8Array(await r.arrayBuffer()); }
export async function remove(id, fileId) { await api(id, cfg.driveApi + '/files/' + encodeURIComponent(fileId), { method: 'DELETE' }); }
export async function revoke(id) { try { const t = await loadTokens(id); if (t && t.refresh) await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t.refresh), { method: 'POST' }); } catch {} }

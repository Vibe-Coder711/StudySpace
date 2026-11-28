// Google sign-in + Drive backup (hidden "appDataFolder" only - the app cannot see any other file in Drive).
// Desktop OAuth with PKCE through the system browser. The Client ID/secret are NOT in the source code:
// GitHub Actions writes google-config.json at build time from GitHub Secrets (see .github/workflows/build.yml).
const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const path = require('path');

const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.appdata';
const b64u = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function create(deps) {
  const { shell, safeStorage, store, fetchImpl = fetch } = deps;
  const readConfig = () => {
    if (deps.config) return deps.config;
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'google-config.json'), 'utf8')); } catch { return null; }
  };
  const cfg = () => { const c = readConfig(); return c && c.clientId && c.clientSecret ? { authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token', driveApi: 'https://www.googleapis.com/drive/v3', driveUpload: 'https://www.googleapis.com/upload/drive/v3', ...c } : null; };
  const configured = () => !!cfg();

  // ---- token storage (per profile, encrypted with Windows DPAPI through safeStorage) ----
  const tokFile = id => path.join(store.root(id), 'google.json');
  function saveTokens(id, t) {
    const raw = JSON.stringify(t);
    const out = safeStorage && safeStorage.isEncryptionAvailable() ? { e: 1, d: safeStorage.encryptString(raw).toString('base64') } : { e: 0, d: Buffer.from(raw).toString('base64') };
    fs.writeFileSync(tokFile(id), JSON.stringify(out));
  }
  function loadTokens(id) {
    try { const o = JSON.parse(fs.readFileSync(tokFile(id), 'utf8')); const b = Buffer.from(o.d, 'base64'); return JSON.parse(o.e ? safeStorage.decryptString(b) : b.toString()); } catch { return null; }
  }
  const clearTokens = id => { try { fs.unlinkSync(tokFile(id)); } catch {} };

  async function tokenCall(c, params) {
    const r = await fetchImpl(c.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...params }).toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error_description || j.error || 'Google sign-in failed (' + r.status + ')');
    return j;
  }
  async function accessToken(id) {
    const c = cfg(); if (!c) throw new Error('Google linking is not enabled in this build of the app.');
    const t = loadTokens(id); if (!t || !t.refresh) throw new Error('Google account is not linked.');
    if (t.access && t.exp > Date.now() + 60000) return t.access;
    const j = await tokenCall(c, { grant_type: 'refresh_token', refresh_token: t.refresh });
    saveTokens(id, { ...t, access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 });
    return j.access_token;
  }

  // ---- the sign-in flow ----
  async function signIn() {
    const c = cfg(); if (!c) throw new Error('Google linking is not enabled in this build of the app.');
    const verifier = b64u(crypto.randomBytes(48)), state = b64u(crypto.randomBytes(16));
    const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
    const { code, redirect } = await new Promise((resolve, reject) => {
      let port = 0;
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname !== '/') { res.writeHead(404); return res.end(); }
        const ok = u.searchParams.get('code') && u.searchParams.get('state') === state;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><meta charset=utf-8><title>StudySpace</title><body style="font:16px -apple-system,Segoe UI,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f2f2f7;color:#1d1d1f"><div style="text-align:center"><h2>${ok ? 'You are connected' : 'Sign-in was cancelled'}</h2><p>You can close this tab and go back to StudySpace.</p></div>`);
        clearTimeout(timer); srv.close();
        if (ok) resolve({ code: u.searchParams.get('code'), redirect: 'http://127.0.0.1:' + port }); else reject(new Error('Sign-in was cancelled.'));
      });
      const timer = setTimeout(() => { srv.close(); reject(new Error('Sign-in took too long. Please try again.')); }, 5 * 60 * 1000);
      srv.listen(0, '127.0.0.1', () => {
        port = srv.address().port;
        const redirectUri = 'http://127.0.0.1:' + port;
        const url = c.authUrl + '?' + new URLSearchParams({ client_id: c.clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES, code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent select_account' });
        shell.openExternal(url);
      });
    });
    const j = await tokenCall(c, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
    if (!j.refresh_token) throw new Error('Google did not give permission to stay connected. Please try again.');
    let me = {};
    try { me = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64').toString()); } catch {}
    return { refresh: j.refresh_token, access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, email: me.email || '', name: me.name || '', picture: me.picture || '' };
  }
  async function pictureData(url) {
    try { if (!url) return ''; const r = await fetchImpl(url); const b = Buffer.from(await r.arrayBuffer()); return b.length < 300000 ? 'data:' + (r.headers.get('content-type') || 'image/jpeg') + ';base64,' + b.toString('base64') : ''; } catch { return ''; }
  }

  // ---- Drive (appDataFolder only) ----
  async function api(id, url, opt = {}) {
    const tok = await accessToken(id);
    const r = await fetchImpl(url, { ...opt, headers: { Authorization: 'Bearer ' + tok, ...(opt.headers || {}) } });
    if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error('Google Drive said no (' + r.status + '). ' + t.slice(0, 160)); }
    return r;
  }
  async function listBackups(id) {
    const c = cfg();
    const r = await api(id, c.driveApi + '/files?' + new URLSearchParams({ spaces: 'appDataFolder', q: "name contains '.ssenc' and trashed=false", fields: 'files(id,name,size,modifiedTime,appProperties)', orderBy: 'modifiedTime desc', pageSize: '50' }));
    return (await r.json()).files || [];
  }
  async function upload(id, name, buf, props) {
    const c = cfg();
    const start = await api(id, c.driveUpload + '/files?uploadType=resumable', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(buf.length) }, body: JSON.stringify({ name, parents: ['appDataFolder'], appProperties: props || {} }) });
    const loc = start.headers.get('location'); if (!loc) throw new Error('Google Drive did not accept the upload.');
    const put = await fetchImpl(loc, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(buf.length) }, body: buf });
    if (!put.ok) throw new Error('Upload to Google Drive failed (' + put.status + ').');
    return put.json();
  }
  async function download(id, fileId) { const c = cfg(); const r = await api(id, c.driveApi + '/files/' + encodeURIComponent(fileId) + '?alt=media'); return Buffer.from(await r.arrayBuffer()); }
  async function remove(id, fileId) { const c = cfg(); await api(id, c.driveApi + '/files/' + encodeURIComponent(fileId), { method: 'DELETE' }); }
  async function revoke(id) { try { const t = loadTokens(id); if (t && t.refresh) await fetchImpl('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t.refresh), { method: 'POST' }); } catch {} }

  return { configured, signIn, pictureData, saveTokens, loadTokens, clearTokens, listBackups, upload, download, remove, revoke };
}
module.exports = { create };

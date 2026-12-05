// Entry point of the Android layer. Defines window.api BEFORE the screens load, then starts the phone UI.
import { Capacitor } from '@capacitor/core';
import { api, ready } from './api.js';
import * as DB from './db.js';
import * as A from './account.js';
import * as V from './vault.js';
import { setupChannels, resync, resyncSoon, initTimerCommands } from './notify.js';
import { startUI } from './ui.js';

const isNative = Capacitor.getPlatform() === 'android';
const isAndroid = isNative || /[?&]android=1/.test(location.search);
Object.defineProperty(window, 'api', { value: api, writable: false });
window.ssPlatform = isAndroid ? 'android' : 'web';
if (isAndroid) { document.documentElement.classList.add('platform-android'); window.ssThreadsMode = 'calm'; }

ready.then(async () => {
  DB.onWrite(resyncSoon);
  if (isAndroid) { await setupChannels(); initTimerCommands(); resync(); A.tick(false); if (DB.getSet('autoBackup', '1') !== '0') DB.safetyCopy('auto').catch(() => {}); setInterval(() => A.tick(false), 30 * 60 * 1000); }
});
if (isAndroid) { const go = () => startUI(isNative); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go(); }
if (/[?&]test=1/.test(location.search)) { window.__ssAndroid = { DB, A, V, api }; }

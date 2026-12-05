// Phone UI: bottom navigation, hides desktop-only things, Android back button, status-bar colours, settings card.
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Preferences } from '@capacitor/preferences';
import * as DB from './db.js';
import * as A from './account.js';
import { StudyTimer, permission, resync } from './notify.js';

const $ = (s, r = document) => r.querySelector(s), html = document.documentElement;
const el = (tag, cls, inner) => { const e = document.createElement(tag); if (cls) e.className = cls; if (inner != null) e.innerHTML = inner; return e; };
const ICON = {
  home: '<path d="m3 10.5 9-7 9 7V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 18.5V5.5"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/>', play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor"/>', more: '<circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/>'
};
const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const HIDE_CARDS = [/recently opened/i, /recently completed/i, /recent activity/i, /mini timer/i, /run in the background/i];
const HIDE_STATS = /^(bonus|remaining|average per week|most-studied|least-studied|longest session|need revision|courses completed|courses incomplete)/i;
const HIDE_ROWS = /quick add|mini timer|minimi[sz]e|global|start (with|at)|keyboard|shortcut/i;
const HIDE_BTNS = /open (backup|attachments) folder/i;

function bottomNav() {
  if ($('#ab-nav')) return;
  const nav = el('div'); nav.id = 'ab-nav'; nav.setAttribute('role', 'navigation'); nav.setAttribute('aria-label', 'Main');
  const go = i => { const a = document.querySelectorAll('aside nav a')[i]; if (a) a.click(); html.classList.remove('sb-open'); };
  const items = [['Home', ICON.home, () => go(0), 0], ['Subjects', ICON.book, () => go(1), 1], ['Focus', ICON.play, () => { const b = $('.side-foot .btn') || $('aside .btn.primary'); if (b) b.click(); }, 'fab'], ['Calendar', ICON.cal, () => go(3), 3], ['More', ICON.more, () => html.classList.toggle('sb-open'), 'more']];
  for (const [label, icon, fn, key] of items) { const b = el('button', key === 'fab' ? 'fab' : '', svg(icon) + (key === 'fab' ? '' : `<span>${label}</span>`)); b.dataset.k = key; b.setAttribute('aria-label', label); b.onclick = fn; nav.append(b); }
  document.body.append(nav);
}
function syncNav() {
  const links = [...document.querySelectorAll('aside nav a')], cur = links.findIndex(a => a.classList.contains('on'));
  for (const b of document.querySelectorAll('#ab-nav button')) { const k = b.dataset.k; b.classList.toggle('on', (k !== 'fab' && k !== 'more' && +k === cur) || (k === 'more' && cur > 0 && ![1, 3].includes(cur))); }
}
function trim(page) {
  for (const c of page.querySelectorAll('.card')) { const t = c.querySelector('.card-title'); if (t && HIDE_CARDS.some(re => re.test(t.textContent))) c.classList.add('ss-hide'); }
  for (const s of page.querySelectorAll('.stat')) { const m = s.querySelector('.muted'); if (m && HIDE_STATS.test(m.textContent.trim())) s.classList.add('ss-hide'); }
  for (const r of page.querySelectorAll('.srow')) { const b = r.querySelector('b'); if (b && HIDE_ROWS.test(b.textContent)) r.classList.add('ss-hide'); }
  for (const b of page.querySelectorAll('button')) if (HIDE_BTNS.test(b.textContent)) b.classList.add('ss-hide');
  for (const m of page.querySelectorAll('.muted')) if (!m.children.length && /Windows notifications/.test(m.textContent)) m.textContent = m.textContent.replace('Windows notifications', 'Notifications');
}
async function batteryCard(page) {
  if ($('#sp-android', page) || !page.querySelector('#set-tabs')) return;
  const card = el('div', 'card mb', '<div class="card-title">Reminders &amp; battery</div><div class="sp-body"></div>'); card.id = 'sp-android'; card.dataset.sec = 'sys'; card.style.order = '-1'; page.append(card);
  const body = $('.sp-body', card);
  const draw = async () => {
    const n = await permission(false); let b = { ignoring: false, exact: true };
    try { b = await StudyTimer.batteryStatus(); } catch {}
    const row = (title, sub, ok, btn, fn) => { const r = el('div', 'wz-row sp-arow', `<div><b>${title}</b><small>${sub}</small></div>`); if (ok) r.append(el('span', 'sp-pill', 'On')); else { const x = el('button', 'ss-btn small primary', btn); x.onclick = fn; r.append(x); } return r; };
    body.replaceChildren(
      el('p', 'ss-note', 'StudySpace schedules reminders with Android’s own alarm clock, so they ring even when the app is closed. For the most reliable reminders, turn these three on.'),
      row('Notifications', n === 'granted' ? 'Reminders and the study timer can show.' : 'Needed for reminders and the timer.', n === 'granted', 'Allow', async () => { await permission(true); await resync(); draw(); }),
      row('Exact reminders', b.exact ? 'Reminders ring at the exact minute.' : 'Without this, reminders can be a few minutes late.', b.exact, 'Open settings', async () => { await StudyTimer.openExactAlarmSettings(); setTimeout(draw, 1500); }),
      row('Run without battery limits', b.ignoring ? 'Android will not stop StudySpace in the background.' : 'Stops the phone from putting StudySpace to sleep.', b.ignoring, 'Allow', async () => { await StudyTimer.openBatterySettings(); setTimeout(draw, 2000); }),
      el('p', 'ss-note', 'Xiaomi, Oppo, Vivo, Huawei and Samsung phones also have their own “auto-start” / “sleeping apps” switch. Set StudySpace to <b>Allowed</b> / <b>Never sleep</b> there. The study timer in the notification bar keeps counting either way.'));
  };
  draw(); document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
}
function onBack() {
  if (html.classList.contains('sb-open')) { html.classList.remove('sb-open'); return; }
  const dlg = $('.ss-over') || $('.backdrop');
  if (dlg) { const c = [...dlg.querySelectorAll('button')].find(b => /^(cancel|close|not now|ok|done)$/i.test(b.textContent.trim())); if (c) c.click(); else dlg.remove(); return; }
  const links = [...document.querySelectorAll('aside nav a')], cur = links.findIndex(a => a.classList.contains('on'));
  if (cur > 0) links[0].click(); else App.minimizeApp().catch(() => {});
}
async function statusBar() {
  const apply = async () => { const dark = html.getAttribute('data-theme') === 'dark'; try { await StatusBar.setOverlaysWebView({ overlay: false }); await StatusBar.setBackgroundColor({ color: dark ? '#08080C' : '#F2F2F7' }); await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }); } catch {} };
  new MutationObserver(apply).observe(html, { attributes: true, attributeFilter: ['data-theme'] }); apply();
}
export function startUI(isNative) {
  bottomNav(); statusBar();
  let raf = 0; const run = () => { const page = $('main .page'); if (page) { trim(page); batteryCard(page); } syncNav(); };
  new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(run); }).observe($('#root') || document.body, { childList: true, subtree: true }); run();
  if (!isNative) return;
  App.addListener('backButton', onBack);
  App.addListener('appStateChange', ({ isActive }) => { if (isActive) { resync(); A.tick(false); if (DB.getSet('autoBackup', '1') !== '0') DB.safetyCopy('auto').catch(() => {}); } });
  setTimeout(async () => {
    try { const asked = (await Preferences.get({ key: 'askedNotif' })).value; if (!asked && DB.getSet('setupDone', '') === '1') { await Preferences.set({ key: 'askedNotif', value: '1' }); await permission(true); resync(); } } catch {}
  }, 4000);
}

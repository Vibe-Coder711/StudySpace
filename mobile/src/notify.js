// Reminders (scheduled with Android's own alarm system, so they ring even when the app is closed) and the
// study-timer notification (a live clock in the notification bar - replaces the Windows mini timer window).
import { registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import * as DB from './db.js';
import { ymd } from './util.js';

const noop = async () => ({});
export const StudyTimer = registerPlugin('StudyTimer', { web: () => ({ show: async o => { (window.__timerCalls = window.__timerCalls || []).push(o); return {}; }, hide: async () => { (window.__timerCalls = window.__timerCalls || []).push('hide'); return {}; }, pending: async () => ({ cmd: '' }), batteryStatus: async () => ({ ignoring: true, exact: true, web: true }), openBatterySettings: noop, openExactAlarmSettings: noop, addListener: async () => ({ remove() {} }) }) });

let posted = null, postedAt = 0;
export function onTimerPush(s) {
  const live = !!(s && s.active && s.state === 'running');
  if (window.ssThreads && window.ssThreads.setMode) window.ssThreads.setMode(live ? 'live' : 'calm'); // background goes lively only while studying
  if (!s || !s.active) { if (posted) { StudyTimer.hide().catch(() => {}); posted = null; } return; }
  const predicted = posted ? (posted.state === 'running' ? posted.elapsedSec + (Date.now() - postedAt) / 1000 : posted.elapsedSec) : -1e9;
  const changed = !posted || posted.state !== s.state || posted.label !== s.label || posted.pomo !== s.pomo || Math.abs(predicted - (s.elapsedSec || 0)) > 2.5;
  if (!changed) return;
  posted = { state: s.state, label: s.label, pomo: s.pomo, elapsedSec: s.elapsedSec || 0 }; postedAt = Date.now();
  StudyTimer.show({ label: s.label || 'Study session', elapsedSec: Math.floor(s.elapsedSec || 0), running: s.state === 'running', pomo: s.pomo || '', color: s.a1 || '#F4685B' }).catch(() => {});
}
const visible = re => [...document.querySelectorAll('button')].find(b => b.offsetParent !== null && re.test(b.textContent.trim()));
export function applyTimerCmd(cmd) {
  const b = cmd === 'stop' ? visible(/^stop/i) : visible(/^(pause|resume|continue)/i);
  if (b) b.click();
}
export async function initTimerCommands() {
  try { await StudyTimer.addListener('timerCmd', e => applyTimerCmd(e && e.cmd)); const p = await StudyTimer.pending(); if (p && p.cmd) setTimeout(() => applyTimerCmd(p.cmd), 1800); } catch {}
}

const hash = s => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) % 2000000000 + 1; };
const fmtM = m => { const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`; };
export async function setupChannels() {
  try { await LocalNotifications.createChannel({ id: 'reminders', name: 'Study reminders', description: 'Routine, exam and goal reminders', importance: 4, visibility: 1, vibration: true }); } catch {}
}
export async function permission(ask) {
  try { let p = await LocalNotifications.checkPermissions(); if (p.display === 'prompt' && ask) p = await LocalNotifications.requestPermissions(); return p.display; } catch { return 'unavailable'; }
}
let busy = false, again = false;
export async function resync() {
  if (busy) { again = true; return; } busy = true;
  try {
    if ((await permission(false)) !== 'granted') return;
    const pending = await LocalNotifications.getPending(); if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
    if (DB.getSet('remindersEnabled', '1') === '0') return;
    const lead = parseInt(DB.getSet('reminderLead', '10'), 10) || 0, now = new Date(), list = [], add = (key, at, title, body) => { if (at.getTime() > Date.now() + 5000 && list.length < 220) list.push({ id: hash(key), title, body, channelId: 'reminders', schedule: { at, allowWhileIdle: true } }); };
    const routine = DB.rows('SELECT * FROM routine'), exams = DB.rows('SELECT * FROM exams'), goals = DB.rows('SELECT * FROM goals WHERE completed=0');
    for (let i = 0; i < 7; i++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i), ds = ymd(day), wd = day.getDay();
      for (const r of routine) {
        if (!(r.date ? r.date === ds : (r.weekdays || '').split(',').includes(String(wd)))) continue;
        add('r' + r.id + ds, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, r.start_min - lead), 'Study reminder: ' + r.title, lead ? `Starts in ${lead} min` : 'Starting now');
      }
      for (const x of exams) { if (x.date === ds) add('e0' + x.id + ds, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 7, 30), 'Exam today: ' + x.title, 'Good luck! Open StudySpace to review.'); const tm = ymd(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)); if (x.date === tm) add('e1' + x.id + ds, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0), 'Exam tomorrow: ' + x.title, 'Good luck! Open StudySpace to review.'); }
      for (const g of goals) if (g.due_date === ds) add('g' + g.id + ds, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 8, 0), 'Goal due today', g.title);
      const plan = DB.rows("SELECT c.name cname, t.minutes m FROM targets t JOIN courses c ON c.id = t.owner_id AND t.owner_type = 'course' JOIN subjects s ON s.id = c.subject_id WHERE t.weekday = ? AND t.minutes > 0 AND c.archived = 0 AND s.archived = 0 ORDER BY t.minutes DESC", [wd]);
      if (plan.length) add('plan' + ds, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 7, 30), "Today's study plan", plan.slice(0, 4).map(x => `${x.cname} (${fmtM(x.m)})`).join(', ') + (plan.length > 4 ? ` +${plan.length - 4} more` : ''));
    }
    if (list.length) await LocalNotifications.schedule({ notifications: list });
  } catch (e) { /* reminders are best effort */ } finally { busy = false; if (again) { again = false; setTimeout(resync, 500); } }
}
let tm = 0; export const resyncSoon = () => { clearTimeout(tm); tm = setTimeout(resync, 3000); };

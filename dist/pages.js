/* StudySpace - page polish: window buttons, staggered page entrance, count-up numbers,
   chart line drawing, per-subject colours and icon badges. Works on top of the existing pages. */
(function () {
  'use strict';
  const api = window.api, $ = (s, r = document) => r.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- window buttons (the title bar is drawn by the app) ----
  if (api && api.winMin) {
    const bind = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
    bind('tb-min', () => api.winMin()); bind('tb-max', () => api.winMax()); bind('tb-close', () => api.winClose());
    const sync = async () => { try { document.getElementById('titlebar').classList.toggle('max', await api.winState()); } catch {} };
    window.addEventListener('resize', sync); sync();
  }

  // ---- sidebar collapses into a menu drawer when the window is narrower than half the screen ----
  const html = document.documentElement;
  const layout = () => { const th = Math.max(700, Math.round((screen.availWidth || 1920) / 2)); const col = html.classList.contains('platform-android') || innerWidth < th; html.classList.toggle('sb-collapsed', col); if (!col) html.classList.remove('sb-open'); };
  window.addEventListener('resize', layout); layout();
  const menuBtn = document.getElementById('tb-menu'), scrim = document.getElementById('sb-scrim');
  if (menuBtn) menuBtn.onclick = () => html.classList.toggle('sb-open');
  if (scrim) scrim.onclick = () => html.classList.remove('sb-open');
  document.addEventListener('keydown', e => { if (e.key === 'Escape') html.classList.remove('sb-open'); });
  document.addEventListener('click', e => { if (!html.classList.contains('sb-open')) return; if (e.target.closest('aside nav a, aside .btn, #ss-menu .ss-mi')) setTimeout(() => html.classList.remove('sb-open'), 120); else if (!e.target.closest('aside, #tb-menu, #ab-nav, #ss-menu, .ss-over')) html.classList.remove('sb-open'); });

  // ---- icon badges for the small dashboard cards ----
  const P = {
    cal: '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/>',
    cards: '<rect x="3" y="6" width="14" height="14" rx="3"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 18.5V5.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>', pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>', star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'
  };
  const ICONS = [[/exam/i, 'cal'], [/flashcard/i, 'cards'], [/course/i, 'book'], [/routine/i, 'clock'], [/opened/i, 'eye'], [/completed/i, 'check'], [/activity/i, 'pulse'], [/focus/i, 'star'], [/hours|time|study/i, 'chart']];
  function badge(path) { const s = document.createElement('span'); s.className = 'pg-ic'; s.dataset.pg = '1'; s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`; return s; }

  // ---- count-up for big numbers ----
  function countUp(el) {
    if (reduce || el.dataset.cu) return; el.dataset.cu = '1';
    const node = [...el.childNodes].find(n => n.nodeType === 3 && /\d/.test(n.nodeValue)); if (!node) return;
    const final = node.nodeValue, parts = final.split(/(\d+(?:\.\d+)?)/), nums = parts.map((p, i) => i % 2 ? parseFloat(p) : null);
    if (nums.every(n => n === null) || Math.max(...nums.filter(n => n !== null)) === 0) return;
    const t0 = performance.now(), dur = 950; let last = '';
    (function step(now) {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      const out = parts.map((p, i) => i % 2 ? (Number.isInteger(nums[i]) ? Math.round(nums[i] * e) : (nums[i] * e).toFixed((p.split('.')[1] || '').length)) : p).join('');
      if (node.nodeValue === final || node.nodeValue === last) { node.nodeValue = k === 1 ? final : out; last = node.nodeValue; }
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }


  // ---- attachments: a visible Remove button on every file, and a clear label when the file itself is missing ----
  const TRASH = '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v7M14 10v7"/>';
  async function fixAttachments(page) {
    const lists = page.querySelectorAll('.att-list'); if (!lists.length || !api || !api.all) return;
    const route = window.__ss && window.__ss.nav && window.__ss.nav.route, owner = route && route.id; if (!owner) return;
    for (const list of lists) {
      const items = [...list.querySelectorAll('.li')].filter(li => !li.dataset.pgAtt); if (!items.length) continue;
      const rows = await api.all('SELECT id,name FROM attachments WHERE owner_id=? ORDER BY created_at, rowid', [owner]);
      const used = {}; const all = [...list.querySelectorAll('.li')];
      for (const li of all) {
        if (li.dataset.pgAtt) continue; li.dataset.pgAtt = '1';
        const t = (li.querySelector('.slot-hold') || {}).title || '', m = /“(.*)”/.exec(t);
        const name = m ? m[1] : (li.textContent.split('\n')[0] || '').trim(); const same = rows.filter(r => r.name === name); const k = used[name] = (used[name] || 0) + 1; const row = same[k - 1] || same[0]; if (!row) continue;
        const slot = li.querySelector('.slot-hold'); if (slot && slot.children.length) continue; // the app's own button is there
        const b = document.createElement('button'); b.className = 'btn small pg-rm'; b.type = 'button'; b.title = 'Remove “' + name + '” from StudySpace';
        b.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + TRASH + '</svg><span>Remove</span>';
        b.onclick = async () => {
          const ok = window.ssKit ? await window.ssKit.confirmBox('Remove this attachment?', '“' + name + '” will be removed from StudySpace. The original file on your computer is not touched.', 'Remove', 'danger') : confirm('Remove “' + name + '”?');
          if (!ok) return; await api.attRemove(row.id); if (window.__ss && window.__ss.nav && window.__ss.nav.render) window.__ss.nav.render();
        };
        if (slot) slot.replaceWith(b); else li.append(b);
        li.dataset.pgId = row.id;
      }
      if (api.attMissing) { const ids = [...list.querySelectorAll('.li[data-pg-id]')].map(x => x.dataset.pgId); const miss = new Set(await api.attMissing(ids)); for (const li of list.querySelectorAll('.li[data-pg-id]')) { const gone = miss.has(li.dataset.pgId); li.classList.toggle('att-missing', gone); let tag = li.querySelector('.pg-miss'); if (gone && !tag) { tag = document.createElement('span'); tag.className = 'pg-miss'; tag.textContent = 'File not on this device'; tag.title = 'The file was not included in the backup or was moved. You can remove this entry.'; (li.querySelector('b, .link-title') || li.firstElementChild || li).after(tag); } if (!gone && tag) tag.remove(); } }
    }
  }

  // ---- decorate whatever is on screen (safe to run many times) ----
  function decorate(page) {
    for (const c of page.querySelectorAll('.card.subj-mini, .card.subj')) {
      if (c.dataset.sc) continue; const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(c.style.background || c.style.backgroundColor || '');
      if (m) { c.style.setProperty('--sc', `rgb(${m[1]},${m[2]},${m[3]})`); c.dataset.sc = '1'; }
    }
    for (const t of page.querySelectorAll('.card-title')) {
      if (t.querySelector('.pg-ic') || t.closest('#sp-profile,#sp-google,#sp-backup') || t.closest('.plan-card')) continue;
      const hit = ICONS.find(([re]) => re.test(t.textContent)); if (hit) t.prepend(badge(P[hit[1]]));
    }
    for (const svg of page.querySelectorAll('svg.chart:not([data-pg])')) {
      svg.dataset.pg = '1'; const line = svg.querySelector('path[fill=none]'); if (line) line.setAttribute('pathLength', '1');
      svg.querySelectorAll('.dot').forEach((d, i) => d.style.setProperty('--n', i)); svg.classList.add('pg-draw');
    }
    for (const el of page.querySelectorAll('.stat-v, .big')) countUp(el);
    fixAttachments(page).catch(() => {});
  }

  let last = null, raf = 0;
  function tick() {
    const page = $('main .page'); if (!page) { last = null; return; }
    if (page !== last) {
      last = page; if (!reduce) {
        // every section and every card grows into place one after another (same feel as the setup wizard)
        const targets = []; for (const c of page.children) { if (c.matches('.grid2, .grid3, .cards, .stats, .fc-grid, .month, .week')) targets.push(...c.children); else targets.push(c); }
        targets.slice(0, 40).forEach((e, i) => { e.style.setProperty('--k', Math.min(i, 22)); e.classList.add('pg-morph'); });
        page.classList.add('pg-in'); setTimeout(() => { page.classList.remove('pg-in'); targets.forEach(e => e.classList.remove('pg-morph')); }, 2200);
      }
    }
    decorate(page);
  }
  const start = () => { const root = $('#root'); if (!root) return setTimeout(start, 300); new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); }).observe(root, { childList: true, subtree: true }); tick(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

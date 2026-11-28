/* StudySpace - setup wizard, profiles, account/backup cards and a tidier Settings page.
   Works on top of the existing app: it only uses the safe bridge (window.api) and the page DOM. */
(function () {
  'use strict';
  const api = window.api; if (!api || !api.profList) return;

  const PAL = [['coral', 'Coral', '#F4685B'], ['sunset', 'Sunset', '#F0594E'], ['rose', 'Rose', '#E0508A'], ['lavender', 'Lavender', '#8B6CE0'], ['ocean', 'Ocean', '#2F8FE0'], ['forest', 'Forest', '#3F9B5A'], ['graphite', 'Graphite', '#4B5563']];
  const FREQ = [['0', 'Off'], ['1', 'Every day'], ['3', 'Every 3 days'], ['7', 'Every week'], ['14', 'Every 2 weeks'], ['21', 'Every 3 weeks'], ['30', 'Every month']];
  const TARGET = [['local', 'On this PC only'], ['drive', 'Google Drive only'], ['both', 'This PC and Google Drive']];

  // ---------- tiny helpers ----------
  function h(tag, a, ...kids) {
    const e = document.createElement(tag);
    for (const k in (a || {})) { const v = a[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
    return e;
  }
  const $ = (s, r = document) => r.querySelector(s);
  const initials = n => (String(n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('') || '?').toUpperCase();
  function avatar(p, size) { const e = h('div', { class: 'ss-av', style: `width:${size}px;height:${size}px;font-size:${Math.round(size / 2.6)}px` }, p.photo ? '' : initials(p.name || p.google && p.google.name)); if (p.photo) e.style.backgroundImage = `url("${p.photo}")`; return e; }
  const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  const fmtTime = t => t ? new Date(t).toLocaleString() : 'never';
  function toast(msg) { const t = h('div', { class: 'ss-toast' }, msg); document.body.append(t); setTimeout(() => t.remove(), 3600); }
  async function getSet() { const o = {}; for (const r of await api.all('SELECT key,value FROM settings')) o[r.key] = r.value; return o; }
  async function putSet(o) { for (const k in o) await api.run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)', [k, String(o[k])]); await api.flush(); }

  function dialog(title, bodyNodes, actions) { // actions: [{label, kind, onClick:()=>Promise<boolean|void>}]  (return false to keep open)
    return new Promise(res => {
      const err = h('div', { class: 'ss-err' }), over = h('div', { class: 'ss-over' });
      const close = v => { over.remove(); res(v); };
      const btns = actions.map(a => { const b = h('button', { class: 'ss-btn ' + (a.kind || '') }, a.label); b.onclick = async () => { err.textContent = ''; b.disabled = true; try { const r = a.onClick ? await a.onClick(err) : undefined; if (r !== false) close(a.value === undefined ? true : a.value); } catch (e) { err.textContent = e.message || String(e); } b.disabled = false; }; return b; });
      over.append(h('div', { class: 'ss-dlg' }, h('h3', {}, title), ...[].concat(bodyNodes), err, h('div', { class: 'ss-acts' }, ...btns)));
      document.body.append(over);
      const f = over.querySelector('input,select,textarea'); if (f) setTimeout(() => f.focus(), 50);
    });
  }
  const confirmBox = (title, text, label, kind) => dialog(title, [h('p', {}, text)], [{ label: 'Cancel', value: false }, { label: label || 'OK', kind: kind || 'primary', value: true }]);
  function askPassword(title, text, confirm) {
    const a = h('input', { class: 'ss-in', type: 'password', placeholder: 'Backup password' }), b = confirm ? h('input', { class: 'ss-in', type: 'password', placeholder: 'Type it again', style: 'margin-top:8px' }) : null;
    let out = null;
    return dialog(title, [h('p', {}, text), a, b], [{ label: 'Cancel', value: null }, { label: 'Continue', kind: 'primary', value: 'ok', onClick: () => { if (a.value.length < 6) throw new Error('Use at least 6 characters.'); if (b && b.value !== a.value) throw new Error('The two passwords do not match.'); out = a.value; } }]).then(v => v === 'ok' ? out : null);
  }
  function pickPhoto() {
    return new Promise(res => {
      const i = h('input', { type: 'file', accept: 'image/*' });
      i.onchange = () => { const f = i.files[0]; if (!f) return res(null); const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const s = 256, c = h('canvas'); c.width = c.height = s; const m = Math.min(im.width, im.height), x = c.getContext('2d'); x.drawImage(im, (im.width - m) / 2, (im.height - m) / 2, m, m, 0, 0, s, s); res(c.toDataURL('image/jpeg', 0.85)); }; im.onerror = () => res(null); im.src = r.result; }; r.readAsDataURL(f); };
      i.click();
    });
  }

  // ---------- restore prompt (used after linking Google, and after Google sign-in on a new PC) ----------
  async function restorePrompt(backups, email) {
    if (!backups || !backups.length) return;
    const sel = backups.length > 1 ? h('select', { class: 'ss-in', style: 'margin-bottom:8px' }, backups.map(b => h('option', { value: b.id }, `${fmtTime(b.time)} · ${fmtSize(b.size)}`))) : null;
    const pw = h('input', { class: 'ss-in', type: 'password', placeholder: 'Backup password' });
    const b0 = backups[0];
    await dialog('Backup found in Google Drive', [
      h('p', {}, `We found ${backups.length === 1 ? 'a StudySpace backup' : backups.length + ' StudySpace backups'}${email ? ' for ' + email : ''}. Latest: ${fmtTime(b0.time)} (${fmtSize(b0.size)}). Restore it to bring your data back?`),
      sel, pw, h('div', { class: 'ss-note' }, 'This replaces the data on this PC with the backup. A safety copy of your current data is made first.')],
      [{ label: 'Not now', value: false }, { label: 'Restore', kind: 'primary', onClick: async () => { if (!pw.value) throw new Error('Enter the backup password.'); const r = await api.gRestore(sel ? sel.value : b0.id, pw.value); if (!r.ok) throw new Error(r.error || 'Restore failed.'); toast('Backup restored'); } }]);
  }

  // ---------- profile chip + menu in the title bar ----------
  async function renderChip() {
    const tb = $('#titlebar .tb-in'); if (!tb) return;
    const { list, active } = await api.profList(), me = list.find(p => p.id === active) || list[0];
    let chip = $('#ss-chip'); if (!chip) { chip = h('button', { id: 'ss-chip', title: 'Profiles' }); chip.onclick = e => { e.stopPropagation(); toggleMenu(); }; tb.append(chip); }
    chip.replaceChildren(avatar(me, 24), h('span', {}, me.name || 'Set up profile'));
  }
  async function toggleMenu() {
    const old = $('#ss-menu'); if (old) return old.remove();
    const { list } = await api.profList(), st = await api.gStatus();
    const m = h('div', { id: 'ss-menu' });
    for (const p of list) {
      const it = h('button', { class: 'ss-mi' }, avatar(p, 30), h('div', { class: 'grow' }, p.name || 'Unnamed profile', h('small', {}, p.google ? p.google.email : 'On this PC only')), p.active ? h('span', { class: 'sp-pill' }, 'Active') : '');
      it.onclick = async () => { m.remove(); if (!p.active) await api.profSwitch(p.id); };
      m.append(it);
    }
    m.append(h('div', { class: 'ss-sep' }));
    const add = h('button', { class: 'ss-mi' }, '＋  Add a profile'); add.onclick = () => { m.remove(); addProfile(); };
    const edit = h('button', { class: 'ss-mi' }, '✎  Edit my profile'); edit.onclick = () => { m.remove(); openSettingsTab('me'); };
    m.append(add);
    if (st.ready) { const g = h('button', { class: 'ss-mi' }, 'G  Sign in with Google'); g.onclick = () => { m.remove(); googleSignIn(); }; m.append(g); }
    m.append(edit);
    document.body.append(m);
    setTimeout(() => document.addEventListener('click', function f(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', f); } }), 0);
  }
  async function addProfile() {
    const n = h('input', { class: 'ss-in', placeholder: 'Name (e.g. Sara)' });
    const ok = await dialog('Add a profile', [h('p', {}, 'Each profile has its own subjects, notes, files and settings. The app restarts to switch.'), n], [{ label: 'Cancel', value: false }, { label: 'Create', kind: 'primary', onClick: () => { if (!n.value.trim()) throw new Error('Type a name.'); } }]);
    if (ok) await api.profCreate(n.value.trim());
  }
  async function googleSignIn() {
    toast('Your browser will open - sign in with Google there');
    const r = await api.gSignin(); if (!r.ok) return toast(r.error || 'Sign-in failed');
    if (r.switched) return; // app restarts into the other profile and asks about the backup there
    await renderChip(); await restorePrompt(r.backups, r.email); refreshCards();
  }

  // ---------- first-run wizard ----------
  async function maybeWizard() {
    const s = await getSet(); if (s.setupDone) return; openWizard(s);
  }
  async function openWizard(s) {
    s = s || await getSet();
    const prof = (await api.profList()).list.find(p => p.active) || {};
    const st = await api.gStatus();
    const W = { step: 0, name: prof.name || '', photo: prof.photo || '', inst: (prof.info || {}).institution || '', field: (prof.info || {}).field || '', theme: s.theme || 'system', pal: s.palette || 'coral', pomo: s.pomoOn === '1', focus: s.pomoFocus || '25', remind: s.remindersEnabled !== '0', week: s.weekStart || '1', date: s.dateFormat || 'DMY', freq: '7', target: 'local', pw: '', pw2: '', linked: prof.google ? prof.google.email : null };
    const root = h('div', { id: 'wizard' }); document.body.append(root);
    const STEPS = 6;
    const previewTheme = () => { const r = document.documentElement; const dark = W.theme === 'dark' || (W.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches); r.setAttribute('data-theme', dark ? 'dark' : 'light'); const p = PAL.find(x => x[0] === W.pal) || PAL[0]; r.style.setProperty('--accent', p[2]); };
    const dots = () => h('div', { class: 'wz-dots' }, Array.from({ length: STEPS }, (_, i) => h('i', { class: i === W.step ? 'on' : i < W.step ? 'done' : '' })));
    const sw = (key, onChange) => { const b = h('button', { class: 'wz-sw' + (W[key] ? ' on' : ''), type: 'button' }); b.onclick = () => { W[key] = !W[key]; b.classList.toggle('on', W[key]); onChange && onChange(); }; return b; };
    const sel = (key, opts, w) => { const e = h('select', { class: 'ss-in', style: `width:${w || 170}px` }, opts.map(o => h('option', { value: o[0] }, o[1]))); e.value = W[key]; e.onchange = () => { W[key] = e.value; }; return e; };
    const inp = (key, ph, type) => { const e = h('input', { class: 'ss-in', placeholder: ph, type: type || 'text', value: W[key] }); e.oninput = () => { W[key] = e.value; }; return e; };

    async function finish() {
      const settings = { theme: W.theme, palette: W.pal, accent: (PAL.find(x => x[0] === W.pal) || PAL[0])[2], pomoOn: W.pomo ? '1' : '0', pomoFocus: String(Math.max(1, parseInt(W.focus, 10) || 25)), remindersEnabled: W.remind ? '1' : '0', weekStart: W.week, dateFormat: W.date, setupDone: '1' };
      await api.profSave({ name: W.name.trim(), photo: W.photo, info: { institution: W.inst.trim(), field: W.field.trim() } });
      if (W.freq !== '0' && W.pw) { const r = await api.bkSetPassword(W.pw); if (!r.ok) throw new Error(r.error); }
      await api.bkConfig({ freq: W.freq, target: W.linked ? W.target : 'local' });
      await putSet(settings); location.reload();
    }
    async function skip() { if (await confirmBox('Skip setup?', 'You can change everything later in Settings.', 'Skip', '')) { await putSet({ setupDone: '1' }); root.remove(); } }

    function draw() {
      previewTheme();
      const c = h('div', { class: 'wz-card' }); const err = h('div', { class: 'ss-err' });
      const nav = (backOk, nextLabel, onNext) => h('div', { class: 'wz-nav' }, backOk ? h('button', { class: 'ss-btn ghost', onclick: () => { W.step--; draw(); } }, 'Back') : h('button', { class: 'ss-btn ghost', onclick: skip }, 'Skip setup'),
        h('div', { class: 'r' }, h('button', { class: 'ss-btn primary', onclick: async e => { err.textContent = ''; const b = e.currentTarget; b.disabled = true; try { await onNext(); } catch (x) { err.textContent = x.message || String(x); } b.disabled = false; } }, nextLabel)));
      if (W.step === 0) {
        c.append(h('div', { class: 'wz-logo' }), h('h1', { class: 'wz-h' }, 'Welcome to StudySpace'), h('p', { class: 'wz-s' }, 'Plan your studies, track your progress and keep everything in one calm place. Let’s set things up - it takes about a minute.'),
          h('div', { style: 'display:flex;justify-content:center;gap:10px' }, h('button', { class: 'ss-btn primary', style: 'padding:12px 34px;font-size:15px', onclick: () => { W.step = 1; draw(); } }, 'Get started')), h('div', { style: 'text-align:center;margin-top:14px' }, h('button', { class: 'ss-btn ghost small', onclick: skip }, 'Skip setup')));
      } else if (W.step === 1) {
        const av = avatar({ name: W.name, photo: W.photo }, 76); av.style.cursor = 'pointer'; av.onclick = async () => { const p = await pickPhoto(); if (p) { W.photo = p; draw(); } };
        c.append(dots(), h('h2', { class: 'wz-head' }, 'About you'), h('p', { class: 'wz-sub' }, 'This stays on your PC and in your encrypted backups.'),
          h('div', { class: 'wz-photo' }, av, h('div', {}, h('button', { class: 'ss-btn small', onclick: av.onclick }, W.photo ? 'Change photo' : 'Add a photo'), h('div', { class: 'ss-note' }, 'Optional'))),
          h('label', { class: 'ss-lab' }, 'Your name'), inp('name', 'e.g. Faizullah'), h('label', { class: 'ss-lab' }, 'School or university (optional)'), inp('inst', 'e.g. Dhaka Central University'), h('label', { class: 'ss-lab' }, 'What do you study? (optional)'), inp('field', 'e.g. Management'),
          err, nav(true, 'Continue', () => { if (!W.name.trim()) throw new Error('Please type your name.'); W.step = 2; draw(); }));
      } else if (W.step === 2) {
        const seg = h('div', { class: 'wz-seg' }, [['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => h('button', { class: W.theme === v ? 'on' : '', onclick: () => { W.theme = v; draw(); } }, l)));
        const pal = h('div', { class: 'wz-pal' }, PAL.map(([id, name]) => h('button', { class: W.pal === id ? 'on' : '', onclick: () => { W.pal = id; draw(); } }, h('img', { src: `logos/${id}/icon.svg`, alt: '' }), name)));
        c.append(dots(), h('h2', { class: 'wz-head' }, 'Make it yours'), h('p', { class: 'wz-sub' }, 'Pick a look. You can change it any time.'), h('label', { class: 'ss-lab' }, 'Appearance'), seg, h('label', { class: 'ss-lab' }, 'Color theme'), pal, nav(true, 'Continue', () => { W.step = 3; draw(); }));
      } else if (W.step === 3) {
        c.append(dots(), h('h2', { class: 'wz-head' }, 'How you study'), h('p', { class: 'wz-sub' }, 'Sensible defaults - change them later in Settings.'),
          h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Focus timer (Pomodoro)'), h('small', {}, 'Study in rounds with short breaks')), sw('pomo', draw)),
          W.pomo ? h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Focus length (minutes)')), h('input', { class: 'ss-in', style: 'width:90px', type: 'number', min: 1, max: 180, value: W.focus, oninput: e => { W.focus = e.target.value; } })) : '',
          h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Reminders'), h('small', {}, 'Notifications for routines and deadlines')), sw('remind')),
          h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Week starts on')), sel('week', [['1', 'Monday'], ['0', 'Sunday'], ['6', 'Saturday']], 150)),
          h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Date format')), sel('date', [['DMY', 'DD/MM/YYYY'], ['MDY', 'MM/DD/YYYY'], ['YMD', 'YYYY-MM-DD']], 150)),
          nav(true, 'Continue', () => { W.step = 4; draw(); }));
      } else if (W.step === 4) {
        const linkBtn = h('button', { class: 'ss-btn small', onclick: async e => { e.currentTarget.disabled = true; toast('Your browser will open - sign in with Google there'); const r = await api.gLink(); if (!r.ok) { err.textContent = r.error; e.currentTarget.disabled = false; return; } W.linked = r.email; W.target = 'both'; draw(); await restorePrompt(r.backups, r.email); } }, 'Link Google account');
        c.append(dots(), h('h2', { class: 'wz-head' }, 'Keep your data safe'), h('p', { class: 'wz-sub' }, 'Backups are encrypted with a password only you know. Not even we can open them.'),
          h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Automatic backups'), h('small', {}, 'How often to save a copy')), sel('freq', FREQ, 170)),
          W.freq !== '0' ? h('div', {}, h('label', { class: 'ss-lab' }, 'Backup password'), inp('pw', 'At least 6 characters', 'password'), h('div', { style: 'height:8px' }), inp('pw2', 'Type it again', 'password'), h('div', { class: 'ss-note' }, '⚠ If you forget this password, your backups cannot be opened. Write it down somewhere safe.')) : '',
          h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Google account'), h('small', {}, st.ready ? (W.linked ? 'Linked: ' + W.linked : 'Optional - also back up to your Google Drive and restore on any PC') : 'Not available in this build of the app')), W.linked ? h('span', { class: 'sp-pill' }, 'Linked') : (st.ready ? linkBtn : '')),
          W.linked && W.freq !== '0' ? h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Save backups to')), sel('target', TARGET, 190)) : '',
          err, nav(true, 'Continue', () => { if (W.freq !== '0') { if (W.pw.length < 6) throw new Error('Choose a backup password (at least 6 characters), or set backups to Off.'); if (W.pw !== W.pw2) throw new Error('The two passwords do not match.'); } W.step = 5; draw(); }));
      } else {
        const p = PAL.find(x => x[0] === W.pal) || PAL[0];
        const row = (a, b) => h('div', { class: 'wz-row' }, h('b', {}, a), h('span', { style: 'color:var(--muted);font-size:13.5px;text-align:right' }, b));
        c.append(dots(), h('div', { class: 'wz-done' }, h('div', { class: 'wz-check' }, '✓'), h('h2', { class: 'wz-head' }, `You’re all set, ${W.name.trim().split(' ')[0] || 'friend'}!`), h('p', { class: 'wz-sub' }, 'Here’s what we’ll use. Everything can be changed in Settings.'),
          h('div', { class: 'wz-sum' }, row('Look', `${W.theme === 'system' ? 'Automatic' : W.theme[0].toUpperCase() + W.theme.slice(1)} · ${p[1]}`), row('Focus timer', W.pomo ? `On · ${W.focus} min` : 'Off'), row('Backups', W.freq === '0' ? 'Off' : `${FREQ.find(f => f[0] === W.freq)[1]} · ${W.linked ? TARGET.find(t => t[0] === W.target)[1] : 'on this PC'}`))),
          err, nav(true, 'Open StudySpace', finish));
      }
      root.replaceChildren(c);
    }
    draw();
  }

  // ---------- Settings page: tabs, cleanup, new cards ----------
  const TABS = [['me', 'Profile & Account'], ['look', 'Appearance'], ['study', 'Study'], ['sys', 'Notifications & System'], ['data', 'Backup & Data'], ['about', 'About']];
  const SEC = [['appearance', 'look'], ['pomodoro', 'study'], ['study preferences', 'study'], ['calendar', 'study'], ['notifications', 'sys'], ['mini timer', 'sys'], ['run in the background', 'sys'], ['automatic backups', 'data'], ['your data', 'data'], ['about studyspace', 'about']];
  let curTab = 'me', cardsBuilt = false;

  function findSettingsPage() { return [...document.querySelectorAll('main .page')].find(p => /^settings$/i.test(((p.querySelector('h1') || {}).textContent || '').trim()) && p.querySelector('.srow')); }
  function openSettingsTab(t) { curTab = t; const n = document.querySelectorAll('nav a')[7]; if (n) n.click(); setTimeout(organize, 120); }
  function hideRow(page, label) { for (const b of page.querySelectorAll('.srow > div > b')) if (b.textContent.trim().toLowerCase().startsWith(label)) b.closest('.srow').classList.add('ss-hide'); }
  function organize() {
    const page = findSettingsPage(); if (!page) { cardsBuilt = false; return; }
    page.dataset.tab = curTab;
    // 1) tag the app's own cards and tidy their text
    for (const card of page.querySelectorAll(':scope > .card')) {
      if (card.id && card.id.startsWith('sp-')) continue;
      const tEl = card.querySelector('.card-title'), t = (tEl ? tEl.textContent : '').trim().toLowerCase();
      if (!tEl) { card.classList.add('ss-hide'); continue; } // the old "works 100% offline / no account" note
      const hit = SEC.find(([k]) => t.startsWith(k)); if (hit) card.dataset.sec = hit[1];
      if (t.startsWith('automatic backups') && tEl.textContent !== 'Daily safety copies (this PC)') tEl.textContent = 'Daily safety copies (this PC)';
      if (t.startsWith('your data') && tEl.textContent !== 'Manage your data') tEl.textContent = 'Manage your data';
      if (t.startsWith('about')) for (const el of card.querySelectorAll('div,p')) if (!el.children.length && /Antigravity/.test(el.textContent)) el.textContent = 'Background: “Threads” by React Bits (reactbits.dev), MIT + Commons Clause license. Intro animation: “Liquid Glass Logo” by ReactDrops (reactdrops.dev), used under the ReactDrops Component License. Notices are in the app’s licenses folder.';
      if (t.startsWith('about')) for (const el of card.querySelectorAll('div,p')) if (!el.children.length && /works 100% offline|No account, no internet/.test(el.textContent)) el.textContent = 'An offline-first study planner and progress tracker. Your data stays on this computer. Google sign-in and Drive backups are optional, and your backups are encrypted with your own password.';
    }
    // 2) remove settings that no longer do anything
    hideRow(page, 'animated background'); hideRow(page, 'subjects shown');
    // 3) my cards
    if (!$('#sp-profile', page)) { for (const [id, sec, title] of [['sp-profile', 'me', 'Your profile'], ['sp-google', 'me', 'Google account'], ['sp-backup', 'data', 'Encrypted backup & restore']]) { const c = h('div', { class: 'card mb', id, 'data-sec': sec }, h('div', { class: 'card-title' }, title), h('div', { class: 'sp-body' })); c.style.order = sec === 'data' ? -1 : 0; page.append(c); } refreshCards(); }
    // 4) tabs bar
    if (!$('#set-tabs', page)) { const bar = h('div', { id: 'set-tabs' }); const head = page.querySelector('.page-head') || page.querySelector('h1').parentElement; head.after(bar); }
    const bar = $('#set-tabs', page); if (bar.dataset.cur !== curTab) { bar.dataset.cur = curTab; bar.replaceChildren(...TABS.map(([k, l]) => { const b = h('button', { class: k === curTab ? 'on' : '' }, l); b.onclick = () => { curTab = k; organize(); }; return b; })); }
    page.style.display = 'flex'; page.style.flexDirection = 'column';
    const hd = page.querySelector(':scope > .page-head'); if (hd) hd.style.order = '-20'; bar.style.order = '-19';
    for (const c of page.querySelectorAll(':scope > .card[data-sec]')) { if (c.dataset.sec === curTab) c.setAttribute('data-sec-on', ''); else c.removeAttribute('data-sec-on'); }
  }

  async function refreshCards() {
    const page = findSettingsPage(); if (!page) return;
    const [pl, st, bk] = await Promise.all([api.profList(), api.gStatus(), api.bkStatus()]);
    const me = pl.list.find(p => p.active) || pl.list[0];
    // --- profile card
    const P = $('#sp-profile .sp-body'); if (P) {
      const name = h('input', { class: 'ss-in', value: me.name || '' }), inst = h('input', { class: 'ss-in', value: (me.info || {}).institution || '' }), field = h('input', { class: 'ss-in', value: (me.info || {}).field || '' }), bio = h('textarea', { class: 'ss-in', rows: 3, style: 'resize:vertical' }); bio.value = (me.info || {}).bio || '';
      let photo = me.photo || ''; const av = avatar({ name: me.name, photo }, 72); av.style.cursor = 'pointer';
      av.onclick = async () => { const p = await pickPhoto(); if (p) { photo = p; av.style.backgroundImage = `url("${p}")`; av.textContent = ''; } };
      const save = h('button', { class: 'ss-btn primary' }, 'Save profile'); save.onclick = async () => { await api.profSave({ name: name.value.trim(), photo, info: { institution: inst.value.trim(), field: field.value.trim(), bio: bio.value.trim() } }); toast('Profile saved'); renderChip(); refreshCards(); };
      P.replaceChildren(
        h('div', { class: 'sp-who' }, av, h('div', {}, h('div', { style: 'font:700 18px var(--font-ui);color:var(--text)' }, me.name || 'Your name'), h('div', { class: 'ss-note', style: 'margin:2px 0 8px' }, me.email || 'No email linked'), h('button', { class: 'ss-btn small', onclick: av.onclick }, 'Change photo'))),
        h('div', { class: 'sp-grid' }, h('div', {}, h('label', { class: 'ss-lab' }, 'Name'), name), h('div', {}, h('label', { class: 'ss-lab' }, 'School / university'), inst), h('div', {}, h('label', { class: 'ss-lab' }, 'Field of study'), field)),
        h('label', { class: 'ss-lab' }, 'About you'), bio, h('div', { class: 'sp-row' }, save),
        h('label', { class: 'ss-lab', style: 'margin-top:22px' }, 'Profiles on this PC'),
        h('div', { class: 'sp-plist' }, pl.list.map(p => h('div', { class: 'sp-prow' }, avatar(p, 34), h('div', { style: 'flex:1;min-width:0' }, h('b', { style: 'color:var(--text);font-size:14px' }, p.name || 'Unnamed profile'), h('div', { class: 'ss-note', style: 'margin:0' }, p.google ? p.google.email : 'No Google account')),
          p.active ? h('span', { class: 'sp-pill' }, 'Active') : [h('button', { class: 'ss-btn small', onclick: () => api.profSwitch(p.id) }, 'Switch'), h('button', { class: 'ss-btn small ghost', onclick: async () => { if (await confirmBox('Remove profile?', `This deletes all data of “${p.name || 'this profile'}” from this PC. Backups are not touched.`, 'Remove', 'danger')) { const r = await api.profRemove(p.id); if (!r.ok) toast(r.error || 'Could not remove'); refreshCards(); } } }, 'Remove')]))),
        h('div', { class: 'sp-row' }, h('button', { class: 'ss-btn small', onclick: addProfile }, '＋ Add a profile')));
    }
    // --- google card
    const G = $('#sp-google .sp-body'); if (G) {
      if (!st.ready) G.replaceChildren(h('p', { class: 'ss-note', style: 'margin:0' }, 'Google sign-in is not turned on in this copy of the app. Everything else works without it.'));
      else if (!st.linked) G.replaceChildren(h('p', { class: 'ss-note', style: 'margin:0 0 4px' }, 'Link a Google account to keep an encrypted copy of your data in your own Google Drive and restore it on any PC. StudySpace can only see its own hidden backup folder, never your other files.'),
        h('div', { class: 'sp-row' }, h('button', { class: 'ss-btn primary', onclick: async e => { e.currentTarget.disabled = true; toast('Your browser will open - sign in with Google there'); const r = await api.gLink(); if (!r.ok) toast(r.error || 'Could not link'); else { renderChip(); await restorePrompt(r.backups, r.email); } refreshCards(); } }, 'Link Google account'), h('button', { class: 'ss-btn', onclick: googleSignIn }, 'Sign in with a different Google account')));
      else G.replaceChildren(h('div', { class: 'sp-who' }, h('div', {}, h('span', { class: 'sp-pill' }, 'Linked'), h('div', { style: 'font:700 16px var(--font-ui);color:var(--text);margin-top:6px' }, st.linked.email))),
        h('div', { class: 'sp-row' }, h('button', { class: 'ss-btn small', onclick: async () => { const r = await api.gList(); if (!r.ok) return toast(r.error); if (!r.backups.length) return toast('No backups in this Google Drive yet'); await restorePrompt(r.backups, st.linked.email); } }, 'Check Drive for backups'), h('button', { class: 'ss-btn small ghost', onclick: async () => { if (await confirmBox('Unlink Google?', 'Your data on this PC stays. Backups already in Drive are kept, and automatic Drive backups stop.', 'Unlink')) { await api.gUnlink(); toast('Google account unlinked'); refreshCards(); } } }, 'Unlink')));
    }
    // --- backup card
    const B = $('#sp-backup .sp-body'); if (B) {
      const freq = h('select', { class: 'ss-in' }, FREQ.map(o => h('option', { value: o[0] }, o[1]))); freq.value = bk.freq; freq.onchange = async () => { await api.bkConfig({ freq: freq.value }); toast('Schedule saved'); };
      const target = h('select', { class: 'ss-in' }, TARGET.map(o => h('option', { value: o[0], disabled: o[0] !== 'local' && !bk.linked }, o[1]))); target.value = bk.target; target.onchange = async () => { await api.bkConfig({ target: target.value }); toast('Saved'); };
      const busy = async (btn, fn) => { const t = btn.textContent; btn.disabled = true; btn.textContent = 'Working…'; try { await fn(); } finally { btn.disabled = false; btn.textContent = t; } };
      const needPw = async text => { const r = bk.hasPassword ? null : await askPassword('Backup password', text, true); return r; };
      const nowBtn = h('button', { class: 'ss-btn primary' }, 'Back up now'); nowBtn.onclick = () => busy(nowBtn, async () => { let pw = null; if (!bk.hasPassword) { pw = await askPassword('Choose a backup password', 'Backups are encrypted. You need this password to restore them - if you forget it, they cannot be opened.', true); if (!pw) return; await api.bkSetPassword(pw); } const r = await api.bkNow({ password: pw || undefined }); toast(r.ok ? 'Backup saved' + (r.drive ? ' to Google Drive' : '') : r.error); refreshCards(); });
      const fileBtn = h('button', { class: 'ss-btn' }, 'Save to a file…'); fileBtn.onclick = () => busy(fileBtn, async () => { const pw = await askPassword('Password for this file', 'Choose the password that will open this backup file.', true); if (!pw) return; const r = await api.bkSaveAs(pw); if (r.ok) toast('Saved'); else if (!r.cancelled) toast(r.error); });
      const restBtn = h('button', { class: 'ss-btn' }, 'Restore from a file…'); restBtn.onclick = async () => { const f = await api.bkPick(); if (!f) return; const pw = await askPassword('Password for this backup', 'Enter the password that was used when this backup was made.', false); if (!pw) return; if (!(await confirmBox('Replace your data?', 'This replaces the data in this profile with the backup. A safety copy is made first.', 'Restore'))) return; busy(restBtn, async () => { const r = await api.bkRestoreFile(f, pw); toast(r.ok ? 'Backup restored' : r.error); }); };
      const pwIn = h('input', { class: 'ss-in', type: 'password', placeholder: bk.hasPassword ? 'Change password…' : 'Set a backup password (6+ characters)' });
      const pwBtn = h('button', { class: 'ss-btn small' }, bk.hasPassword ? 'Change' : 'Save password'); pwBtn.onclick = async () => { const r = await api.bkSetPassword(pwIn.value); toast(r.ok ? 'Password saved on this PC' : r.error); if (r.ok) refreshCards(); };
      B.replaceChildren(
        h('div', { class: 'ss-note', style: 'margin:0 0 6px' }, bk.last ? `Last automatic or manual backup: ${fmtTime(bk.last)}${/^ERR/.test(bk.msg) ? ' · last attempt failed: ' + bk.msg.slice(4) : ''}` : 'No encrypted backup made yet.'),
        h('label', { class: 'ss-lab' }, 'Backup password'), h('div', { class: 'sp-row', style: 'margin-top:0' }, h('div', { style: 'flex:1;min-width:200px' }, pwIn), pwBtn, bk.hasPassword ? h('button', { class: 'ss-btn small ghost', onclick: async () => { await api.bkClearPassword(); refreshCards(); } }, 'Forget on this PC') : ''),
        h('div', { class: 'ss-note' }, bk.hasPassword ? 'Saved on this PC (protected by Windows) so automatic backups can run. On a new PC you type it once to restore.' : '⚠ Needed for automatic backups. If you forget it, backups cannot be opened.'),
        h('div', { class: 'sp-grid' }, h('div', {}, h('label', { class: 'ss-lab' }, 'Automatic backup'), freq), h('div', {}, h('label', { class: 'ss-lab' }, 'Save to'), target)),
        h('div', { class: 'ss-note' }, `Backups on this PC go to: ${bk.dir}. The newest 5 are kept.`), h('div', { class: 'sp-row' }, h('button', { class: 'ss-btn small', onclick: async () => { const d = await api.bkChooseDir(); if (d) { await api.bkConfig({ dir: d }); refreshCards(); } } }, 'Choose another folder')),
        h('div', { class: 'ss-note' }, 'Backups include everything: subjects, notes, sessions, goals, flashcards, attached files, settings and your profile.'),
        h('div', { class: 'sp-row' }, nowBtn, fileBtn, restBtn, bk.linked ? h('button', { class: 'ss-btn', onclick: async () => { const r = await api.gList(); if (!r.ok) return toast(r.error); if (!r.backups.length) return toast('No backups in Google Drive yet'); restorePrompt(r.backups, bk.linked); } }, 'Restore from Google Drive…') : ''));
    }
  }

  // ---------- boot ----------
  let raf = 0; const obs = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(organize); });
  async function boot() {
    const root = $('#root'); if (!root || !$('main')) return setTimeout(boot, 300);
    obs.observe(root, { childList: true, subtree: true }); organize(); renderChip();
    maybeWizard();
    const pend = await api.gPending(); if (pend) restorePrompt(pend.backups, pend.email);
  }
  window.ssPro = { openWizard, refreshCards, openSettingsTab, organize };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 600)); else setTimeout(boot, 600);
})();

/* StudySpace - first-run setup wizard. Full screen, one step at a time, with morphing "grow" transitions.
   The Threads background (threads.js) keeps running behind it. */
(function () {
  'use strict';
  const api = window.api; if (!api) return;
  const GREETS = ['Hello', 'হ্যালো', 'Hola', 'Bonjour', 'مرحبا', 'नमस्ते', 'こんにちは', 'Ciao', 'Hallo', 'Olá', '你好', '안녕하세요'];
  const FIELDS = ['Management', 'Business', 'Engineering', 'Computer Science', 'Medicine', 'Law', 'Science', 'Arts', 'Education'];
  const STEPS = ['hello', 'name', 'study', 'look', 'rhythm', 'safe', 'done'];

  function open(s0) {
    const K = window.ssKit; if (!K || document.getElementById('wizard')) return;
    const { h, avatar, pickPhoto, toast, restorePrompt, putSet, PAL, FREQ, TARGET } = K;
    (async () => {
      const s = s0 || await K.getSet();
      const prof = (await api.profList()).list.find(p => p.active) || {};
      const st = await api.gStatus();
      const W = { i: 0, name: prof.name || '', photo: prof.photo || '', inst: (prof.info || {}).institution || '', field: (prof.info || {}).field || '', theme: s.theme || 'system', pal: s.palette || 'coral',
        pomo: s.pomoOn === '1', focus: parseInt(s.pomoFocus, 10) || 25, remind: s.remindersEnabled !== '0', week: s.weekStart || '1', date: s.dateFormat || 'DMY', freq: '7', target: 'local', pw: '', pw2: '', linked: prof.google ? prof.google.email : null };
      const root = document.documentElement;
      document.body.classList.add('wz-open');
      const wz = h('div', { id: 'wizard' }); document.body.append(wz);
      const seg = h('div', { class: 'wz-seg' }, STEPS.map(() => h('i')));
      const skip = h('button', { class: 'wz-skip' }, 'Skip setup');
      const stage = h('div', { class: 'wz-stage' });
      const err = h('div', { class: 'wz-err' });
      const back = h('button', { class: 'wz-back' }, '‹  Back');
      const go = h('button', { class: 'wz-go' });
      wz.append(h('div', { class: 'wz-top' }, seg, skip), stage, err, h('div', { class: 'wz-foot' }, back, go));
      let cleanup = [], busy = false, confettiRaf = 0, current = null, trans = false;

      // ---------- live theme preview (Threads + logo recolour as you pick) ----------
      function preview() {
        const dark = W.theme === 'dark' || (W.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
        root.setAttribute('data-theme', dark ? 'dark' : 'light');
        const p = PAL.find(x => x[0] === W.pal) || PAL[0];
        root.style.setProperty('--accent', p[2]); root.style.setProperty('--accent2', p[3]);
      }
      // ---------- small builders ----------
      const title = txt => h('h1', { class: 'ws-title' }, ...txt.split(' ').flatMap((w, n) => [h('span', { class: 'w', style: `--d:${n}` }, w), ' ']));
      const idx = (el, n) => { el.style.setProperty('--i', n); return el; };
      const sw = (key, after) => { const b = h('button', { class: 'wz-sw' + (W[key] ? ' on' : ''), type: 'button' }); b.onclick = () => { W[key] = !W[key]; b.classList.toggle('on', W[key]); after && after(); }; return b; };
      function tilt(el) { el.addEventListener('pointermove', e => { const r = el.getBoundingClientRect(); el.style.setProperty('--ry', ((e.clientX - r.left) / r.width - .5) * 14 + 'deg'); el.style.setProperty('--rx', (.5 - (e.clientY - r.top) / r.height) * 14 + 'deg'); }); el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); }); return el; }
      function fill(el, e) { const r = el.getBoundingClientRect(); let x = e.clientX - r.left, y = e.clientY - r.top; if (!e.detail || x < 0 || y < 0 || x > r.width || y > r.height) { x = r.width / 2; y = r.height / 2; } el.style.setProperty('--cx', x + 'px'); el.style.setProperty('--cy', y + 'px'); }
      const tile = (content, on, onClick) => { const t = tilt(h('button', { class: 'wz-tile' + (on ? ' on' : ''), type: 'button' }, content)); t.onclick = e => { fill(t, e); onClick(t); }; return t; };
      const chips = (opts, key, after) => h('div', { class: 'wz-seg3' }, opts.map(([v, l]) => { const b = h('button', { type: 'button', class: String(W[key]) === String(v) ? 'on' : '' }, l); b.onclick = () => { W[key] = v; [...b.parentElement.children].forEach(c => c.classList.toggle('on', c === b)); after && after(); }; return b; }));
      const input = (key, ph, o = {}) => { const e = h('input', { class: 'wz-in' + (o.sm ? ' sm' : ''), placeholder: ph, type: o.type || 'text', value: W[key], autocomplete: 'off' }); e.oninput = () => { W[key] = e.value; err.textContent = ''; o.on && o.on(e.value); }; return e; };

      // ---------- steps ----------
      const build = {
        hello() {
          const logo = h('div', { class: 'hello-logo' }), t = h('h1', { class: 'hello-t' }, GREETS[0]);
          const wrap = h('div', { class: 'ws-in' }, idx(logo, 0), idx(t, 1), idx(h('p', { class: 'ws-sub' }, 'Welcome to StudySpace. Let’s get everything set up - it only takes a minute.'), 2));
          let n = 0; const timer = setInterval(() => { t.classList.add('sw'); setTimeout(() => { n = (n + 1) % GREETS.length; t.textContent = GREETS[n]; t.classList.remove('sw'); }, 520); }, 2300); cleanup.push(() => clearInterval(timer));
          const mv = e => { const r = logo.getBoundingClientRect(); logo.style.setProperty('--ry', Math.max(-40, Math.min(40, (e.clientX - (r.left + r.width / 2)) / 14)) + 'deg'); logo.style.setProperty('--rx', Math.max(-40, Math.min(40, -(e.clientY - (r.top + r.height / 2)) / 14)) + 'deg'); };
          window.addEventListener('pointermove', mv); cleanup.push(() => window.removeEventListener('pointermove', mv));
          return wrap;
        },
        name() {
          const av = h('div', { class: 'wz-ava' }, avatar({ name: W.name, photo: W.photo }, 120)); av.onclick = async () => { const p = await pickPhoto(); if (p) { W.photo = p; const n = avatar({ name: W.name, photo: W.photo }, 120); av.firstChild.replaceWith(n); } };
          return h('div', { class: 'ws-in' }, h('div', { class: 'ws-eye' }, 'Step 1 · About you'), title('What should we call you?'), idx(av, 1),
            idx(h('div', { class: 'wz-panel glass' }, input('name', 'Your name', { on: v => { const a = av.firstChild; if (!W.photo) a.textContent = (v.trim()[0] || '?').toUpperCase(); } }), h('div', { class: 'wz-note', style: 'text-align:center' }, 'Add a photo by tapping the circle. Everything stays on your PC.')), 2));
        },
        study() {
          const f = input('field', 'Or type your own…', { sm: true, on: () => tiles.forEach(t => t.classList.toggle('on', t.dataset.f === W.field)) });
          const tiles = FIELDS.map(n => { const t = tile(n, W.field === n, t => { W.field = n; f.value = n; tiles.forEach(x => x.classList.toggle('on', x === t)); err.textContent = ''; }); t.dataset.f = n; return t; });
          return h('div', { class: 'ws-in' }, h('div', { class: 'ws-eye' }, 'Step 2 · Studies'), title('What do you study?'), idx(h('p', { class: 'ws-sub' }, 'Pick one, or type your own. This is optional.'), 1),
            idx(h('div', { class: 'wz-panel glass' }, h('div', { class: 'wz-grid' }, tiles), f, h('div', { class: 'wz-lab' }, 'School or university'), input('inst', 'School or university', { sm: true })), 2));
        },
        look() {
          const mode = chips([['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']], 'theme', preview);
          const pal = PAL.map(([id, name]) => { const t = tile([h('img', { src: `logos/${id}/icon.svg`, alt: '' }), name], W.pal === id, t => { W.pal = id; pals.forEach(x => x.classList.toggle('on', x === t)); preview(); }); return t; }); const pals = pal;
          return h('div', { class: 'ws-in' }, h('div', { class: 'ws-eye' }, 'Step 3 · Look'), title('Make it yours.'), idx(h('p', { class: 'ws-sub' }, 'Everything around you updates live as you choose.'), 1),
            idx(h('div', { class: 'wz-panel glass', style: 'align-items:center' }, mode, h('div', { class: 'wz-grid' }, pals)), 2));
        },
        rhythm() {
          const num = h('div', { class: 'wz-num' }, String(W.focus), h('small', {}, 'min'));
          const r = h('input', { class: 'wz-range', type: 'range', min: 10, max: 90, step: 5, value: W.focus });
          const upd = () => { W.focus = +r.value; num.firstChild.textContent = String(W.focus); r.style.setProperty('--p', ((W.focus - 10) / 80 * 100) + '%'); }; r.oninput = upd; upd();
          return h('div', { class: 'ws-in' }, h('div', { class: 'ws-eye' }, 'Step 4 · Rhythm'), title('Set your rhythm.'), idx(h('p', { class: 'ws-sub' }, 'How long can you focus? You can change all of this later.'), 1),
            idx(h('div', { class: 'wz-panel glass' }, h('div', { class: 'wz-lab', style: 'text-align:center' }, 'Focus session length'), num, r,
              h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Pomodoro mode'), h('small', {}, 'Focus in rounds with short breaks')), sw('pomo')),
              h('div', { class: 'wz-row' }, h('div', {}, h('b', {}, 'Reminders'), h('small', {}, 'Notifications for routines and deadlines')), sw('remind')),
              h('div', { class: 'wz-row' }, h('b', {}, 'Week starts on'), chips([['1', 'Mon'], ['0', 'Sun'], ['6', 'Sat']], 'week')),
              h('div', { class: 'wz-row' }, h('b', {}, 'Date format'), chips([['DMY', 'DD/MM'], ['MDY', 'MM/DD'], ['YMD', 'YYYY-MM-DD']], 'date'))), 2));
        },
        safe() {
          const holder = h('div', { style: 'display:contents' });
          const draw = () => {
            const link = h('button', { class: 'wz-g' + (W.linked ? ' ok' : ''), type: 'button' }, h('div', { class: 'ic' }, 'G'), h('div', { style: 'flex:1' }, h('b', {}, W.linked ? 'Google linked' : 'Link a Google account'), h('small', {}, W.linked || (st.ready ? 'Optional - back up to your own Google Drive and restore on any PC' : 'Not available in this build of the app'))), W.linked ? h('span', { style: 'color:#34C759;font-size:22px' }, '✓') : '');
            if (st.ready && !W.linked) link.onclick = async () => { link.style.opacity = .6; toast('Your browser will open - sign in with Google there'); const r = await api.gLink(); link.style.opacity = 1; if (!r.ok) { err.textContent = r.error || 'Could not link'; return; } W.linked = r.email; W.target = 'both'; draw(); await restorePrompt(r.backups, r.email); }; else link.style.cursor = 'default';
            holder.replaceChildren(
              h('div', { class: 'wz-lab', style: 'text-align:center' }, 'Automatic backup'), chips(FREQ, 'freq', draw),
              W.freq !== '0' ? h('div', { style: 'display:grid;gap:8px;width:100%' }, input('pw', 'Backup password (6+ characters)', { sm: true, type: 'password' }), input('pw2', 'Type it again', { sm: true, type: 'password' }), h('div', { class: 'wz-note' }, '⚠ Your backups are encrypted with this password. If you forget it, they cannot be opened - not even by us.')) : '',
              link, W.linked && W.freq !== '0' ? h('div', { class: 'wz-row', style: 'width:100%' }, h('b', {}, 'Save backups to'), chips(TARGET.map(t => [t[0], t[0] === 'local' ? 'This PC' : t[0] === 'drive' ? 'Drive' : 'Both']), 'target')) : '');
          }; draw();
          return h('div', { class: 'ws-in' }, h('div', { class: 'ws-eye' }, 'Step 5 · Safety'), title('Keep it safe.'), idx(h('p', { class: 'ws-sub' }, 'Encrypted backups, saved on this PC and optionally to your Google Drive.'), 1), idx(h('div', { class: 'wz-panel glass', style: 'align-items:center' }, holder), 2));
        },
        done() {
          const p = PAL.find(x => x[0] === W.pal) || PAL[0], first = W.name.trim().split(' ')[0] || 'friend';
          const cv = h('canvas', { id: 'wz-confetti' });
          const wrap = h('div', { class: 'ws-in' }, h('div', { class: 'wz-check' }, '✓'), title(`You’re all set, ${first}.`), idx(h('p', { class: 'ws-sub' }, 'StudySpace is ready. Everything can be changed later in Settings.'), 1),
            idx(h('div', { class: 'wz-sum' }, [`${W.theme === 'system' ? 'Automatic' : W.theme[0].toUpperCase() + W.theme.slice(1)} · ${p[1]}`, W.field ? W.field : null, W.pomo ? `Focus ${W.focus} min` : 'Focus timer off', W.freq === '0' ? 'Backups off' : `Backup ${FREQ.find(f => f[0] === W.freq)[1].toLowerCase()}`, W.linked ? 'Google linked' : null].filter(Boolean).map(x => h('span', {}, x))), 2));
          setTimeout(() => confetti(cv), 350); return h('div', { style: 'display:contents' }, cv, wrap);
        }
      };

      // ---------- confetti (accent coloured) ----------
      function confetti(cv) {
        const parent = cv.parentElement; if (!parent || !parent.isConnected) return;
        const w = cv.width = parent.clientWidth, hh = cv.height = parent.clientHeight, c = cv.getContext('2d'), cs = getComputedStyle(root);
        const cols = [cs.getPropertyValue('--accent').trim() || '#F4685B', cs.getPropertyValue('--accent2').trim() || '#F58A5B', '#fff', '#FFD60A', '#34C759'];
        const ps = Array.from({ length: 110 }, () => ({ x: w / 2 + (Math.random() - .5) * 120, y: hh * .38, vx: (Math.random() - .5) * 15, vy: -Math.random() * 15 - 4, r: Math.random() * 6 + 3, a: Math.random() * 6, va: (Math.random() - .5) * .3, col: cols[(Math.random() * cols.length) | 0], life: 1 }));
        let t0 = performance.now();
        (function loop(now) { c.clearRect(0, 0, w, hh); let alive = 0; for (const p of ps) { p.vy += .35; p.vx *= .992; p.x += p.vx; p.y += p.vy; p.a += p.va; p.life -= .006; if (p.life > 0 && p.y < hh + 20) { alive++; c.save(); c.globalAlpha = Math.max(0, p.life); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = p.col; c.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); c.restore(); } } if (alive && cv.isConnected) confettiRaf = requestAnimationFrame(loop); })(t0);
      }

      // ---------- transitions: the next step grows out of the button you pressed ----------
      function show(i, from, dir) {
        cleanup.forEach(f => f()); cleanup = []; cancelAnimationFrame(confettiRaf);
        W.i = i; const old = current;
        stage.querySelectorAll('.ws').forEach(x => { if (x !== old) x.remove(); }); // never leave a stale screen behind
        const el = h('section', { class: 'ws enter' }, build[STEPS[i]]()); stage.append(el); current = el;
        trans = true; setTimeout(() => { trans = false; }, 760);
        const sr = stage.getBoundingClientRect(), x = from ? from.left + from.width / 2 - sr.left : sr.width / 2, y = from ? from.top + from.height / 2 - sr.top : sr.height / 2;
        const R = Math.hypot(Math.max(x, sr.width - x), Math.max(y, sr.height - y)) + 20;
        if (old) {
          old.style.pointerEvents = 'none';
          const gone = () => old.remove(); setTimeout(gone, 900);
          old.animate([{ transform: 'none', opacity: 1, filter: 'blur(0)' }, { transform: `translateZ(-220px) rotateX(${dir > 0 ? -7 : 7}deg) scale(.88)`, opacity: 0, filter: 'blur(16px)' }], { duration: 640, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).finished.then(gone).catch(gone);
          el.animate([{ clipPath: `circle(0px at ${x}px ${y}px)`, transform: `translateZ(-120px) rotateX(${dir > 0 ? 9 : -9}deg) scale(.94)`, filter: 'blur(10px)' }, { clipPath: `circle(${R}px at ${x}px ${y}px)`, transform: 'none', filter: 'blur(0)' }], { duration: 820, easing: 'cubic-bezier(.22,.9,.25,1)' });
        }
        [...seg.children].forEach((b, n) => { b.classList.toggle('done', n < i); b.classList.toggle('cur', n === i); });
        back.hidden = i === 0; skip.style.visibility = i === STEPS.length - 1 ? 'hidden' : 'visible';
        go.replaceChildren(i === 0 ? 'Get started' : i === STEPS.length - 1 ? 'Open StudySpace' : 'Continue', h('span', { class: 'ar' }, '→')); err.textContent = '';
        const f = el.querySelector('input.wz-in'); if (f && i !== 5) setTimeout(() => f.focus({ preventScroll: true }), 650);
      }
      function validate() {
        const i = W.i;
        if (STEPS[i] === 'name' && !W.name.trim()) throw new Error('Please tell us your name.');
        if (STEPS[i] === 'safe' && W.freq !== '0') { if (W.pw.length < 6) throw new Error('Choose a backup password (6+ characters), or set automatic backup to Off.'); if (W.pw !== W.pw2) throw new Error('The two passwords do not match.'); }
      }
      async function finish() {
        const p = PAL.find(x => x[0] === W.pal) || PAL[0];
        await api.profSave({ name: W.name.trim(), photo: W.photo, info: { institution: W.inst.trim(), field: W.field.trim() } });
        if (W.freq !== '0' && W.pw) { const r = await api.bkSetPassword(W.pw); if (!r.ok) throw new Error(r.error); }
        await api.bkConfig({ freq: W.freq, target: W.linked ? W.target : 'local' });
        await putSet({ theme: W.theme, palette: W.pal, accent: p[2], pomoOn: W.pomo ? '1' : '0', pomoFocus: String(W.focus), remindersEnabled: W.remind ? '1' : '0', weekStart: W.week, dateFormat: W.date, setupDone: '1' });
      }
      go.onclick = async () => {
        if (busy || trans) return; busy = true; go.disabled = true;
        try {
          validate();
          const r = go.getBoundingClientRect();
          if (W.i < STEPS.length - 1) show(W.i + 1, r, 1);
          else { await finish(); const g = h('div', { class: 'wz-grow' }); document.body.append(g); const cx = r.left + r.width / 2, cy = r.top + r.height / 2; const R = Math.hypot(Math.max(cx, innerWidth - cx), Math.max(cy, innerHeight - cy)) + 30; await g.animate([{ clipPath: `circle(0px at ${cx}px ${cy}px)` }, { clipPath: `circle(${R}px at ${cx}px ${cy}px)` }], { duration: 750, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }).finished; location.reload(); return; }
        } catch (e) { err.textContent = e.message || String(e); }
        busy = false; go.disabled = false;
      };
      back.onclick = () => { if (!busy && !trans && W.i > 0) show(W.i - 1, back.getBoundingClientRect(), -1); };
      skip.onclick = async () => { if (await K.confirmBox('Skip setup?', 'You can change everything later in Settings.', 'Skip', '')) { await putSet({ setupDone: '1' }); cleanup.forEach(f => f()); wz.classList.add('out'); setTimeout(() => { wz.remove(); document.body.classList.remove('wz-open'); location.reload(); }, 450); } };
      wz.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') go.click(); });
      preview(); show(0, null, 1);
    })();
  }
  window.ssWizard = { open };
})();

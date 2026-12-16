(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const MINE_KEY = 'pitchside:mine';
  const PIN_KEY = 'pitchside:pin';

  let state = null;
  let seenIds = new Set();
  let firstRender = true;
  let adminPin = sessionStorage.getItem(PIN_KEY) || '';

  // ---------- local "my spots" ----------
  const getMine = () => { try { return JSON.parse(localStorage.getItem(MINE_KEY)) || []; } catch { return []; } };
  const setMine = (list) => localStorage.setItem(MINE_KEY, JSON.stringify(list));

  // ---------- helpers ----------
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c) node.append(c);
    return node;
  }

  function jersey(num) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 64 60');
    svg.setAttribute('class', 'jersey');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML =
      '<path class="jersey__body" d="M20 2 L8 8 L0 22 L10 28 L14 22 L14 58 L50 58 L50 22 L54 28 L64 22 L56 8 L44 2 C42 7 37 10 32 10 C27 10 22 7 20 2 Z"/>' +
      '<path class="jersey__trim" d="M20 2 C22 7 27 10 32 10 C37 10 42 7 44 2 L41 1 C39 5 36 7 32 7 C28 7 25 5 23 1 Z"/>' +
      '<path class="jersey__trim" d="M0 22 L10 28 L11.5 25.5 L1.5 19.5 Z"/>' +
      '<path class="jersey__trim" d="M64 22 L54 28 L52.5 25.5 L62.5 19.5 Z"/>';
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', '32'); t.setAttribute('y', '43'); t.setAttribute('text-anchor', 'middle');
    t.setAttribute('class', 'jersey__num');
    t.textContent = num;
    svg.append(t);
    return svg;
  }

  function toast(msg, type = 'ok') {
    const t = el('div', { class: `toast${type === 'error' ? ' toast--error' : ''}`, text: msg });
    $('toasts').append(t);
    setTimeout(() => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 300); }, 3200);
  }

  function celebrate(origin) {
    const r = origin.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const bits = ['⚽', '⚽', '🥅', '🎉', '✨', '👟'];
    for (let i = 0; i < 18; i++) {
      const b = el('span', { class: 'burst', text: bits[i % bits.length] });
      b.style.left = cx + 'px'; b.style.top = cy + 'px';
      document.body.append(b);
      const angle = Math.random() * Math.PI * 2;
      const dist = 80 + Math.random() * 140;
      b.animate([
        { transform: 'translate(-50%,-50%) scale(0.4)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(angle) * dist}px), calc(-50% + ${Math.sin(angle) * dist - 60}px)) rotate(${Math.random() * 540}deg) scale(1)`, opacity: 0 },
      ], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => b.remove();
    }
  }

  function formatDate(iso) {
    if (!iso) return 'Date TBA';
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const diff = Math.round((date - today) / 86400000);
    const label = date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    if (diff === 0) return `Tonight · ${label}`;
    if (diff === 1) return `Tomorrow · ${label}`;
    return label;
  }

  function formatTime(hhmm) {
    if (!hhmm) return '—';
    const [h, m] = hhmm.split(':').map(Number);
    return 'Kick-off ' + new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (opts.admin) headers['x-admin-pin'] = adminPin;
    const res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
    return data;
  }

  // ---------- render ----------
  function bumpDigit(node, value) {
    if (node.textContent !== String(value)) {
      node.textContent = value;
      node.classList.remove('bump'); void node.offsetWidth; node.classList.add('bump');
    }
  }

  function render() {
    if (!state) return;
    const { players, waitlist, capacity, open } = state;
    const filled = players.length;
    const left = Math.max(0, capacity - filled);
    const full = left === 0;

    // prune my spots that no longer exist (removed by organizer / reset)
    const allIds = new Set([...players, ...waitlist].map(p => p.id));
    const mine = getMine().filter(m => allIds.has(m.id));
    setMine(mine);
    const mineIds = new Set(mine.map(m => m.id));

    document.title = `${filled}/${capacity} · ${state.title} · Pitchside`;
    $('sessionTitle').textContent = state.title;
    $('metaDate').textContent = formatDate(state.date);
    $('metaTime').textContent = formatTime(state.time);
    $('metaLocation').textContent = state.location;
    $('metaLocationWrap').hidden = !state.location;
    $('notes').textContent = state.notes;
    $('notes').hidden = !state.notes;

    bumpDigit($('countFilled'), filled);
    bumpDigit($('countCap'), capacity);
    $('barFill').style.width = `${capacity ? (filled / capacity) * 100 : 0}%`;
    $('bar').classList.toggle('is-full', full);
    $('bar').setAttribute('aria-valuemax', capacity);
    $('bar').setAttribute('aria-valuenow', filled);

    const pill = $('statusPill');
    pill.className = 'status';
    const tba = !open && !state.date;
    if (tba) { pill.textContent = '📅 Next session coming soon'; pill.classList.add('status--closed'); }
    else if (!open) { pill.textContent = '🔒 Sign-ups are closed'; pill.classList.add('status--closed'); }
    else if (full) { pill.textContent = `Full house! ${waitlist.length ? waitlist.length + ' on the bench' : 'Join the bench'}`; pill.classList.add('status--full'); }
    else if (left <= 3) pill.textContent = `🔥 Only ${left} spot${left === 1 ? '' : 's'} left`;
    else pill.textContent = `${left} spots up for grabs`;

    $('spotsLeftChip').textContent = full ? 'FULL' : `${left} OPEN`;

    // claim card
    $('claimBtn').querySelector('.btn__label').textContent = full ? 'Join the bench' : "I'm in";
    $('claimHint').textContent = tba
      ? "The next session hasn't been scheduled yet. Check back soon."
      : !open
      ? 'The organizer has closed sign-ups for this session.'
      : full
        ? "The team sheet's full — add your name to the bench and you'll be subbed on if someone drops."
        : "Pop your name in and you're on the team sheet.";
    document.querySelector('.claim').classList.toggle('is-closed', !open);

    // my spots
    $('mine').hidden = mine.length === 0;
    $('mineList').replaceChildren(...mine.map(m => {
      const onBench = waitlist.some(w => w.id === m.id);
      return el('li', { class: 'mine__item' }, [
        el('span', { text: m.name }),
        el('span', { class: 'mine__tag', text: onBench ? 'Bench' : 'In' }),
        el('button', { class: 'mine__drop', type: 'button', text: 'Drop out', onclick: () => leave(m) }),
      ]);
    }));

    // roster
    const slots = [];
    for (let i = 0; i < capacity; i++) {
      const p = players[i];
      if (p) {
        const isNew = !firstRender && !seenIds.has(p.id);
        const isMine = mineIds.has(p.id);
        slots.push(el('li', { class: `slot${isMine ? ' slot--mine' : ''}${isNew ? ' slot--new' : ''}` }, [
          isMine ? el('span', { class: 'slot__you', text: 'You' }) : null,
          jersey(i + 1),
          el('span', { class: 'slot__name', text: p.name }),
          el('button', { class: 'slot__remove', type: 'button', 'aria-label': `Remove ${p.name}`, text: '✕', onclick: () => adminRemove(p) }),
        ]));
      } else {
        slots.push(el('li', { class: 'slot slot--open' }, [
          jersey(i + 1),
          el('span', { class: 'slot__name', text: 'Open spot' }),
        ]));
      }
    }
    $('roster').replaceChildren(...slots);

    // bench
    $('benchSection').hidden = waitlist.length === 0;
    $('benchList').replaceChildren(...waitlist.map(p => el('li', { class: `bench__item${mineIds.has(p.id) ? ' is-mine' : ''}` }, [
      el('span', { text: p.name + (mineIds.has(p.id) ? ' (you)' : '') }),
      el('button', { class: 'bench__remove', type: 'button', 'aria-label': `Remove ${p.name}`, text: '✕', onclick: () => adminRemove(p) }),
    ])));

    seenIds = allIds;
    firstRender = false;
  }

  // ---------- actions ----------
  $('claimForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('nameInput');
    const name = input.value.trim();
    if (!name) return;
    const btn = $('claimBtn');
    btn.disabled = true;
    try {
      const res = await api('/api/claim', { method: 'POST', body: { name } });
      setMine([...getMine(), { id: res.id, token: res.token, name: res.name }]);
      input.value = '';
      celebrate(btn);
      toast(res.status === 'confirmed' ? `You're in, ${res.name}! See you on the pitch ⚽` : `${res.name}, you're on the bench — we'll sub you on if a spot opens.`);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  async function leave(m) {
    if (!confirm(`Drop ${m.name} from tonight's session?`)) return;
    try {
      await api('/api/leave', { method: 'POST', body: { id: m.id, token: m.token } });
      setMine(getMine().filter(x => x.id !== m.id));
      toast(`${m.name} has dropped out.`);
      refresh();
    } catch (err) {
      if (err.status === 404) setMine(getMine().filter(x => x.id !== m.id));
      toast(err.message, 'error');
    }
  }

  async function adminRemove(p) {
    if (!adminPin || !confirm(`Remove ${p.name} from the list?`)) return;
    try {
      await api(`/api/admin/player/${encodeURIComponent(p.id)}`, { method: 'DELETE', admin: true });
      toast(`${p.name} removed.`);
      refresh();
    } catch (err) { handleAdminError(err); }
  }

  // ---------- organizer ----------
  const dialog = $('adminDialog');

  function setAdmin(on) {
    document.body.classList.toggle('is-admin', on);
    $('pinForm').hidden = on;
    $('settingsForm').hidden = !on;
    $('organizerBtn').textContent = on ? 'Organizer ✓' : 'Organizer';
  }

  function fillSettings() {
    if (!state) return;
    $('fTitle').value = state.title;
    $('fDate').value = state.date || new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    $('fTime').value = state.time;
    $('fLocation').value = state.location;
    $('fCapacity').value = state.capacity;
    $('fNotes').value = state.notes;
    // After an auto-reset there's no date and sign-ups are closed; scheduling a new date should reopen them.
    $('fOpen').checked = state.open || !state.date;
    $('fAutoReset').checked = state.autoReset;
    $('fResetHours').value = state.resetHours;
    const tz = $('fTimezone');
    if (![...tz.options].some(o => o.value === state.timezone)) tz.add(new Option(state.timezone, state.timezone));
    tz.value = state.timezone;
    document.querySelectorAll('#fDays .day').forEach(b => {
      b.setAttribute('aria-pressed', String(state.gameDays.includes(Number(b.dataset.day))));
    });
    updateResetPreview();
  }

  // Shows the organizer exactly when the next automatic reset will happen.
  function updateResetPreview() {
    const on = $('fAutoReset').checked;
    document.querySelector('.autoreset').classList.toggle('is-off', !on);
    const date = $('fDate').value, time = $('fTime').value;
    const hours = Number($('fResetHours').value);
    const days = selectedDays();
    let text = '';
    if (on && date && time && hours >= 1) {
      const [y, m, d] = date.split('-').map(Number);
      const [h, mi] = time.split(':').map(Number);
      const at = new Date(y, m - 1, d, h + hours, mi);
      const when = at.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      const label = $('fTimezone').selectedOptions[0]?.textContent || $('fTimezone').value;
      const zone = (label.match(/\(([^)]+)\)/) || [, label])[1]; // "Mountain (Edmonton)" -> "Edmonton"
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      text = `List clears ${when} (${zone} time). ` + (days.length
        ? `It then moves to the next ${days.map(i => dayNames[i]).join('/')} and reopens sign-ups.`
        : 'Sign-ups then close until you set the next date.');
    }
    $('resetPreview').textContent = text;
  }

  const selectedDays = () =>
    [...document.querySelectorAll('#fDays .day[aria-pressed="true"]')].map(b => Number(b.dataset.day));

  document.querySelectorAll('#fDays .day').forEach(b => b.addEventListener('click', () => {
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    updateResetPreview();
  }));
  ['fAutoReset', 'fResetHours', 'fTimezone', 'fDate', 'fTime'].forEach(id => {
    $(id).addEventListener('input', updateResetPreview);
    $(id).addEventListener('change', updateResetPreview);
  });

  function handleAdminError(err) {
    if (err.status === 401) {
      adminPin = ''; sessionStorage.removeItem(PIN_KEY); setAdmin(false);
    }
    toast(err.message, 'error');
  }

  $('organizerBtn').addEventListener('click', () => {
    fillSettings();
    dialog.showModal();
    (adminPin ? $('fTitle') : $('pinInput')).focus();
  });

  $('pinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    adminPin = $('pinInput').value.trim();
    try {
      await api('/api/admin/verify', { method: 'POST', admin: true });
      sessionStorage.setItem(PIN_KEY, adminPin);
      $('pinInput').value = '';
      setAdmin(true);
      fillSettings();
      toast('Organizer mode unlocked.');
    } catch (err) { handleAdminError(err); }
  });

  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      state = await api('/api/admin/session', {
        method: 'PUT', admin: true,
        body: {
          title: $('fTitle').value, date: $('fDate').value, time: $('fTime').value,
          location: $('fLocation').value, capacity: Number($('fCapacity').value),
          notes: $('fNotes').value, open: $('fOpen').checked,
          autoReset: $('fAutoReset').checked, resetHours: Number($('fResetHours').value),
          timezone: $('fTimezone').value, gameDays: selectedDays(),
        },
      });
      render();
      dialog.close();
      toast('Session updated.');
    } catch (err) { handleAdminError(err); }
  });

  document.querySelectorAll('.stepper__btn').forEach(b => b.addEventListener('click', () => {
    const input = $('fCapacity');
    input.value = Math.min(100, Math.max(1, (Number(input.value) || 0) + Number(b.dataset.step)));
  }));
  document.querySelectorAll('.preset').forEach(b => b.addEventListener('click', () => { $('fCapacity').value = b.dataset.cap; }));

  $('resetBtn').addEventListener('click', async () => {
    if (!confirm('Clear everyone from the team sheet and bench? This can\'t be undone.')) return;
    try {
      state = await api('/api/admin/reset', { method: 'POST', admin: true });
      render(); fillSettings();
      toast('Fresh session — list cleared.');
    } catch (err) { handleAdminError(err); }
  });

  // ---------- live data (polling; only fetches the full list when something changed) ----------
  const POLL_MS = 5000;
  let pollTimer = null;

  function setLive(on) {
    $('live').classList.toggle('is-off', !on);
    $('liveText').textContent = on ? 'LIVE' : 'RECONNECTING';
  }

  async function refresh() {
    try {
      const since = state ? `?since=${state.updatedAt}` : '';
      const data = await api('/api/session' + since);
      setLive(true);
      if (!data.unchanged) { state = data; render(); }
    } catch {
      setLive(false);
    }
  }

  function schedule() {
    clearTimeout(pollTimer);
    if (document.hidden) return; // pause while the tab is in the background
    pollTimer = setTimeout(async () => { await refresh(); schedule(); }, POLL_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh().then(schedule);
    else clearTimeout(pollTimer);
  });

  if (adminPin) setAdmin(true);
  refresh().then(schedule);
})();

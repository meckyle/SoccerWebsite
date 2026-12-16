'use strict';

const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'session.json');
const MAX_CAPACITY = 100;
const MAX_NAME = 24;

let ADMIN_PIN = process.env.ADMIN_PIN;
if (!ADMIN_PIN) {
  ADMIN_PIN = String(crypto.randomInt(100000, 999999));
  console.warn(`\n⚠  ADMIN_PIN not set. Using a temporary organizer PIN for this run: ${ADMIN_PIN}\n`);
}

// ---------- storage ----------

function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function defaultState() {
  return {
    title: "Tonight's Match",
    date: localDate(),
    time: '19:00',
    location: 'Main Pitch',
    notes: '',
    capacity: 21,
    open: true,
    players: [],   // { id, name, token, joinedAt }
    waitlist: [],  // same shape
    updatedAt: Date.now(),
  };
}

function load() {
  try {
    return { ...defaultState(), ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) };
  } catch {
    return defaultState();
  }
}

let state = load();

function save() {
  state.updatedAt = Date.now();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, DATA_FILE); // atomic replace
  broadcast();
}

// Keep the confirmed list exactly at capacity: promote from / demote to the bench.
function rebalance() {
  while (state.players.length < state.capacity && state.waitlist.length) {
    state.players.push(state.waitlist.shift());
  }
  while (state.players.length > state.capacity) {
    state.waitlist.unshift(state.players.pop());
  }
}

const publicPlayer = ({ id, name, joinedAt }) => ({ id, name, joinedAt });

function publicState() {
  return {
    title: state.title,
    date: state.date,
    time: state.time,
    location: state.location,
    notes: state.notes,
    capacity: state.capacity,
    open: state.open,
    players: state.players.map(publicPlayer),
    waitlist: state.waitlist.map(publicPlayer),
    updatedAt: state.updatedAt,
  };
}

// ---------- live updates (Server-Sent Events) ----------

const clients = new Set();

function broadcast() {
  const msg = `data: ${JSON.stringify(publicState())}\n\n`;
  for (const res of clients) res.write(msg);
}

// ---------- helpers ----------

function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

function cleanText(raw, max) {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '';
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function requireAdmin(req, res, next) {
  if (safeEqual(req.get('x-admin-pin') || '', ADMIN_PIN)) return next();
  res.status(401).json({ error: 'Wrong organizer PIN.' });
}

// Tiny per-IP limiter for write endpoints.
const hits = new Map();
function rateLimit(limit, windowMs) {
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip + req.path;
    const entry = hits.get(key) || { n: 0, reset: now + windowMs };
    if (now > entry.reset) { entry.n = 0; entry.reset = now + windowMs; }
    entry.n++;
    hits.set(key, entry);
    if (entry.n > limit) return res.status(429).json({ error: 'Slow down a bit and try again.' });
    next();
  };
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now > v.reset) hits.delete(k); }, 60_000).unref();

// ---------- app ----------

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/session', (req, res) => res.json(publicState()));

app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write(`data: ${JSON.stringify(publicState())}\n\n`);
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => { clearInterval(ping); clients.delete(res); });
});

app.post('/api/claim', rateLimit(10, 60_000), (req, res) => {
  if (!state.open) return res.status(403).json({ error: 'Sign-ups are closed for this session.' });
  const name = cleanName(req.body?.name);
  if (name.length < 2) return res.status(400).json({ error: 'Enter a name (at least 2 characters).' });

  const lower = name.toLowerCase();
  if ([...state.players, ...state.waitlist].some(p => p.name.toLowerCase() === lower)) {
    return res.status(409).json({ error: `"${name}" is already on the list.` });
  }

  const player = { id: crypto.randomUUID(), name, token: crypto.randomBytes(18).toString('base64url'), joinedAt: Date.now() };
  let status;
  if (state.players.length < state.capacity) { state.players.push(player); status = 'confirmed'; }
  else { state.waitlist.push(player); status = 'waitlist'; }
  save();
  res.status(201).json({ id: player.id, name, token: player.token, status });
});

app.post('/api/leave', rateLimit(20, 60_000), (req, res) => {
  const { id, token } = req.body || {};
  for (const list of [state.players, state.waitlist]) {
    const i = list.findIndex(p => p.id === id);
    if (i !== -1) {
      if (!token || !safeEqual(token, list[i].token)) return res.status(403).json({ error: 'You can only remove your own spot.' });
      list.splice(i, 1);
      rebalance();
      save();
      return res.json({ ok: true });
    }
  }
  res.status(404).json({ error: 'That spot no longer exists.' });
});

// ----- organizer -----

app.post('/api/admin/verify', rateLimit(10, 60_000), requireAdmin, (req, res) => res.json({ ok: true }));

app.put('/api/admin/session', rateLimit(30, 60_000), requireAdmin, (req, res) => {
  const b = req.body || {};
  if (b.capacity !== undefined) {
    const cap = Math.floor(Number(b.capacity));
    if (!Number.isFinite(cap) || cap < 1 || cap > MAX_CAPACITY) {
      return res.status(400).json({ error: `Spots must be between 1 and ${MAX_CAPACITY}.` });
    }
    state.capacity = cap;
  }
  if (b.title !== undefined) state.title = cleanText(b.title, 60) || "Tonight's Match";
  if (b.date !== undefined) state.date = /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : state.date;
  if (b.time !== undefined) state.time = /^\d{2}:\d{2}$/.test(b.time) ? b.time : state.time;
  if (b.location !== undefined) state.location = cleanText(b.location, 80);
  if (b.notes !== undefined) state.notes = cleanText(b.notes, 280);
  if (b.open !== undefined) state.open = Boolean(b.open);
  rebalance();
  save();
  res.json(publicState());
});

app.delete('/api/admin/player/:id', rateLimit(60, 60_000), requireAdmin, (req, res) => {
  for (const list of [state.players, state.waitlist]) {
    const i = list.findIndex(p => p.id === req.params.id);
    if (i !== -1) { list.splice(i, 1); rebalance(); save(); return res.json({ ok: true }); }
  }
  res.status(404).json({ error: 'Player not found.' });
});

app.post('/api/admin/reset', rateLimit(10, 60_000), requireAdmin, (req, res) => {
  state.players = [];
  state.waitlist = [];
  state.open = true;
  save();
  res.json(publicState());
});

app.listen(PORT, () => console.log(`⚽ Pitchside running on http://localhost:${PORT}`));

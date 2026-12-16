// Pitchside API on Cloudflare Workers + D1.
// Static files in /public are served by Workers Assets; everything under /api lands here.

const MAX_CAPACITY = 100;
const MAX_NAME = 24;
const PIN_MAX_FAILURES = 8;
const PIN_WINDOW_MS = 15 * 60 * 1000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
const fail = (status, error) => json({ error }, status);

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function equalHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const cleanName = (raw) =>
  typeof raw === 'string'
    ? raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)
    : '';
const cleanText = (raw, max) =>
  typeof raw === 'string' ? raw.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '';

async function readBody(request) {
  try { return await request.json(); } catch { return {}; }
}

// ---------- state ----------

const getSettings = (env) => env.DB.prepare('SELECT * FROM settings WHERE id = 1').first();
const touch = (env) => env.DB.prepare('UPDATE settings SET updated_at = ?1 WHERE id = 1').bind(Date.now());

async function fullState(env, settings) {
  settings ??= await getSettings(env);
  const { results } = await env.DB.prepare('SELECT id, name, joined_at FROM players ORDER BY seq').all();
  const all = results.map(r => ({ id: r.id, name: r.name, joinedAt: r.joined_at }));
  return {
    title: settings.title,
    date: settings.date,
    time: settings.time,
    location: settings.location,
    notes: settings.notes,
    capacity: settings.capacity,
    open: Boolean(settings.open),
    players: all.slice(0, settings.capacity),
    waitlist: all.slice(settings.capacity),
    updatedAt: settings.updated_at,
  };
}

// ---------- organizer auth (with lockout against PIN guessing) ----------

async function checkAdmin(request, env) {
  if (!env.ADMIN_PIN) return fail(503, 'Organizer PIN is not configured on the server.');
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const now = Date.now();
  const row = await env.DB.prepare('SELECT failures, window_start FROM pin_attempts WHERE ip = ?1').bind(ip).first();
  const inWindow = row && now - row.window_start < PIN_WINDOW_MS;
  if (inWindow && row.failures >= PIN_MAX_FAILURES) {
    return fail(429, 'Too many wrong PINs. Try again in 15 minutes.');
  }
  const given = request.headers.get('x-admin-pin') || '';
  if (equalHex(await sha256(given), await sha256(env.ADMIN_PIN))) return null;

  await env.DB.prepare(
    `INSERT INTO pin_attempts (ip, failures, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(ip) DO UPDATE SET
       failures     = CASE WHEN ?2 - window_start < ?3 THEN failures + 1 ELSE 1 END,
       window_start = CASE WHEN ?2 - window_start < ?3 THEN window_start ELSE ?2 END`
  ).bind(ip, now, PIN_WINDOW_MS).run();
  return fail(401, 'Wrong organizer PIN.');
}

// ---------- handlers ----------

async function getSession(url, env) {
  const settings = await getSettings(env);
  const since = Number(url.searchParams.get('since'));
  if (since && since === settings.updated_at) return json({ unchanged: true, updatedAt: since });
  return json(await fullState(env, settings));
}

async function claim(request, env) {
  const settings = await getSettings(env);
  if (!settings.open) return fail(403, 'Sign-ups are closed for this session.');

  const name = cleanName((await readBody(request)).name);
  if (name.length < 2) return fail(400, 'Enter a name (at least 2 characters).');

  const id = crypto.randomUUID();
  const token = randomToken();
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO players (id, name, name_key, token_hash, joined_at) VALUES (?1, ?2, ?3, ?4, ?5)')
        .bind(id, name, name.toLowerCase(), await sha256(token), Date.now()),
      touch(env),
    ]);
  } catch (err) {
    if (String(err).includes('UNIQUE')) return fail(409, `"${name}" is already on the list.`);
    throw err;
  }

  const { position } = await env.DB.prepare(
    'SELECT COUNT(*) AS position FROM players WHERE seq <= (SELECT seq FROM players WHERE id = ?1)'
  ).bind(id).first();
  const status = position <= settings.capacity ? 'confirmed' : 'waitlist';
  return json({ id, name, token, status }, 201);
}

async function leave(request, env) {
  const { id, token } = await readBody(request);
  if (typeof id !== 'string') return fail(400, 'Missing spot id.');
  const row = await env.DB.prepare('SELECT token_hash FROM players WHERE id = ?1').bind(id).first();
  if (!row) return fail(404, 'That spot no longer exists.');
  if (typeof token !== 'string' || !equalHex(await sha256(token), row.token_hash)) {
    return fail(403, 'You can only remove your own spot.');
  }
  await env.DB.batch([env.DB.prepare('DELETE FROM players WHERE id = ?1').bind(id), touch(env)]);
  return json({ ok: true });
}

async function updateSession(request, env) {
  const b = await readBody(request);
  const s = await getSettings(env);

  if (b.capacity !== undefined) {
    const cap = Math.floor(Number(b.capacity));
    if (!Number.isFinite(cap) || cap < 1 || cap > MAX_CAPACITY) {
      return fail(400, `Spots must be between 1 and ${MAX_CAPACITY}.`);
    }
    s.capacity = cap;
  }
  if (b.title !== undefined) s.title = cleanText(b.title, 60) || "Tonight's Match";
  if (typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date)) s.date = b.date;
  if (typeof b.time === 'string' && /^\d{2}:\d{2}$/.test(b.time)) s.time = b.time;
  if (b.location !== undefined) s.location = cleanText(b.location, 80);
  if (b.notes !== undefined) s.notes = cleanText(b.notes, 280);
  if (b.open !== undefined) s.open = b.open ? 1 : 0;
  s.updated_at = Date.now();

  await env.DB.prepare(
    `UPDATE settings SET title = ?1, date = ?2, time = ?3, location = ?4, notes = ?5,
       capacity = ?6, open = ?7, updated_at = ?8 WHERE id = 1`
  ).bind(s.title, s.date, s.time, s.location, s.notes, s.capacity, s.open, s.updated_at).run();
  return json(await fullState(env, s));
}

async function removePlayer(id, env) {
  const { meta } = await env.DB.prepare('DELETE FROM players WHERE id = ?1').bind(id).run();
  if (!meta.changes) return fail(404, 'Player not found.');
  await touch(env).run();
  return json({ ok: true });
}

async function reset(env) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM players'),
    env.DB.prepare('UPDATE settings SET open = 1, updated_at = ?1 WHERE id = 1').bind(Date.now()),
  ]);
  return json(await fullState(env));
}

// ---------- router ----------

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname: path } = url;
    const method = request.method;

    try {
      if (path === '/api/session' && method === 'GET') return await getSession(url, env);
      if (path === '/api/claim' && method === 'POST') return await claim(request, env);
      if (path === '/api/leave' && method === 'POST') return await leave(request, env);

      if (path.startsWith('/api/admin/')) {
        const denied = await checkAdmin(request, env);
        if (denied) return denied;
        if (path === '/api/admin/verify' && method === 'POST') return json({ ok: true });
        if (path === '/api/admin/session' && method === 'PUT') return await updateSession(request, env);
        if (path === '/api/admin/reset' && method === 'POST') return await reset(env);
        const m = path.match(/^\/api\/admin\/player\/([\w-]+)$/);
        if (m && method === 'DELETE') return await removePlayer(m[1], env);
      }

      if (path.startsWith('/api/')) return fail(404, 'Not found.');
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    } catch (err) {
      console.error(err);
      return fail(500, 'Server error. Please try again.');
    }
  },
};

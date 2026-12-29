import { randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { attachDatabasePool } from '@neon/functions';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
attachDatabasePool(pool);
const q = (text, params) => pool.query(text, params);

const DAY = 86400, STAY = 60 * DAY, SHORT = DAY / 2;
const AI_PER_USER = 60, AI_TOTAL = 600; // assistant calls a day
const CATS = ['dairy', 'veg', 'fruit', 'meat', 'sauce', 'drink', 'bakery', 'pantry', 'other'];
const UNITS = ['יח׳', 'גרם', 'ק״ג', 'ליטר', 'מ״ל', 'חבילה'];
const LOCS = ['top', 'mid', 'low', 'veg', 'door', 'freezer', 'pantry'];

class Fail extends Error { constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra; } }
const sha = s => createHash('sha256').update(s).digest('hex');
const scryptP = promisify(scrypt), cost = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
async function hash(secret) { const salt = randomBytes(16); return salt.toString('hex') + ':' + (await scryptP(secret, salt, 32, cost)).toString('hex'); }
async function check(secret, stored) {
  const [salt, want] = stored.split(':');
  return timingSafeEqual(await scryptP(secret, Buffer.from(salt, 'hex'), 32, cost), Buffer.from(want, 'hex'));
}
const dummy = hash('nobody'); // unknown users take as long as wrong passwords
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from({ length: 12 }, (_, i) => (i && i % 4 === 0 ? '-' : '') + LETTERS[randomInt(LETTERS.length)]).join('');
const codeNorm = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const userKey = s => String(s).normalize('NFKC').trim().toLowerCase();

// counts one use of key; throws once more than max happened inside the window
async function limit(key, max, seconds) {
  const { rows: [c] } = await q(`insert into fridgewise.counters as c (key, n, resets_at) values ($1, 1, now() + make_interval(secs => $2))
    on conflict (key) do update set n = case when c.resets_at < now() then 1 else c.n + 1 end,
      resets_at = case when c.resets_at < now() then excluded.resets_at else c.resets_at end
    returning n, ceil(extract(epoch from resets_at - now()))::int as wait`, [key, seconds]);
  if (c.n > max) throw new Fail(429, 'too_many', { wait: c.wait });
}
// The last public address; anything a visitor puts in the header themselves comes before it. A whole campus can share one address, so the limits are wide
const INNER = /^(::ffff:)?(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^(::1$|f[cd])/i;
const clientIp = req => (req.headers.get('x-forwarded-for') || '').split(',').map(x => x.trim()).filter(x => x && !INNER.test(x)).pop() || 'unknown';

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const cookie = (value, age) => `fw_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax` + (age === null ? '' : `; Max-Age=${age}`);
const tokenOf = req => (/(?:^|;\s*)fw_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.get('cookie') || '') || [])[1];

async function openSession(userId, stay) {
  const token = randomBytes(32).toString('base64url');
  await q('delete from fridgewise.sessions where expires_at < now()');
  await q('insert into fridgewise.sessions values ($1, $2, now() + make_interval(secs => $3))', [sha(token), userId, stay ? STAY : SHORT]);
  return { 'set-cookie': cookie(token, stay ? STAY : null) };
}
async function me(req) {
  const t = tokenOf(req);
  const row = t && (await q('select u.* from fridgewise.sessions s join fridgewise.users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()', [sha(t)])).rows[0];
  if (!row) throw new Fail(401, 'signed_out');
  return row;
}
async function body(req, max) {
  if (!/^application\/json/.test(req.headers.get('content-type') || '')) throw new Fail(415, 'bad_request');
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== (req.headers.get('x-forwarded-host') || req.headers.get('host'))) throw new Fail(403, 'bad_origin');
  const text = await req.text();
  if (text.length > max) throw new Fail(413, 'too_big');
  try { const d = JSON.parse(text); if (d && typeof d === 'object') return d; } catch {}
  throw new Fail(400, 'bad_request');
}
function credentials(d) {
  const user = String(d.user || '').normalize('NFKC').trim(), pass = String(d.pass || '');
  if (user.length < 3 || user.length > 40) throw new Fail(400, 'bad_user');
  if (pass.length < 8 || pass.length > 200) throw new Fail(400, 'bad_pass');
  return { user, pass };
}

async function signup(req) {
  const d = await body(req, 4000), { user, pass } = credentials(d);
  await limit('signup:' + clientIp(req), 200, 3600);
  const code = makeCode();
  const { rows: [u] } = await q('insert into fridgewise.users (username, username_key, pass_hash, recovery_hash) values ($1, $2, $3, $4) on conflict (username_key) do nothing returning id',
    [user, userKey(user), await hash(pass), await hash(codeNorm(code))]);
  if (!u) throw new Fail(409, 'user_taken');
  return json({ code, user }, 200, await openSession(u.id, !!d.stay));
}
async function login(req) {
  const d = await body(req, 4000), key = userKey(d.user || '').slice(0, 40), pass = String(d.pass || '').slice(0, 200);
  await limit('login:' + key, 10, 600);
  await limit('loginip:' + clientIp(req), 300, 600);
  const u = (await q('select id, username, pass_hash from fridgewise.users where username_key = $1', [key])).rows[0];
  const ok = await check(pass, u ? u.pass_hash : await dummy);
  if (!u || !ok) throw new Fail(403, 'wrong');
  await q('delete from fridgewise.counters where key = $1', ['login:' + key]);
  return json({ user: u.username }, 200, await openSession(u.id, !!d.stay));
}
async function reset(req) {
  const d = await body(req, 4000), { user, pass } = credentials(d), key = userKey(user);
  await limit('reset:' + key, 5, 3600);
  await limit('loginip:' + clientIp(req), 300, 600);
  const u = (await q('select id, username, recovery_hash from fridgewise.users where username_key = $1', [key])).rows[0];
  const ok = await check(codeNorm(d.code || ''), u ? u.recovery_hash : await dummy);
  if (!u || !ok) throw new Fail(403, 'wrong');
  const code = makeCode();
  await q('update fridgewise.users set pass_hash = $2, recovery_hash = $3 where id = $1', [u.id, await hash(pass), await hash(codeNorm(code))]);
  await q('delete from fridgewise.sessions where user_id = $1', [u.id]);
  return json({ code, user: u.username }, 200, await openSession(u.id, !!d.stay));
}
async function logout(req) {
  await body(req, 100);
  const t = tokenOf(req);
  if (t) await q('delete from fridgewise.sessions where token_hash = $1', [sha(t)]);
  return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
}

async function state(req) {
  const u = await me(req);
  const [items, shop] = await Promise.all([
    q("select id, name, cat, qty, unit, to_char(exp, 'YYYY-MM-DD') as exp, loc, note, added::float8 as added from fridgewise.items where user_id = $1 order by added, id", [u.id]),
    q('select id, name, why, done, added::float8 as added from fridgewise.shopping_items where user_id = $1 order by added, id', [u.id])]);
  return json({ user: u.username, stored: !!u.last_update, meta: { lastUpdate: u.last_update ? +u.last_update : Date.now(), demo: u.demo, log: u.use_log }, chat: u.chat, items: items.rows, shopping: shop.rows });
}
const str = (v, max) => String(v ?? '').slice(0, max), one = (v, list, other) => list.includes(v) ? v : other;
const stamp = v => Number.isSafeInteger(v) && v >= 0 ? v : 0;
function day(v) {
  if (!/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) throw new Fail(400, 'bad_request');
  return v;
}
function capped(v, max) { const t = JSON.stringify(v); if (t.length > max) throw new Fail(400, 'bad_request'); return t; }
async function sync(req) {
  const u = await me(req), d = await body(req, 1_000_000);
  if (d.user !== u.username) throw new Fail(401, 'signed_out'); // another tab switched user
  if (!Array.isArray(d.changes) || d.changes.length > 1000) throw new Fail(400, 'bad_request');
  const c = await pool.connect();
  try {
    await c.query('begin');
    for (const { k, v } of d.changes) {
      const m = /^(items|shopping)\/([\w-]{1,60})$/.exec(k);
      if (k === 'meta' && v) await c.query('update fridgewise.users set last_update = to_timestamp($2::float8 / 1000), demo = $3, use_log = $4 where id = $1', [u.id, Math.min(stamp(v.lastUpdate) || Date.now(), Date.now()), !!v.demo, capped(v.log || {}, 20_000)]);
      else if (k === 'chat' && Array.isArray(v)) await c.query('update fridgewise.users set chat = $2 where id = $1', [u.id, capped(v.slice(-40), 200_000)]);
      else if (m && !v) await c.query(`delete from fridgewise.${m[1] === 'items' ? 'items' : 'shopping_items'} where user_id = $1 and id = $2`, [u.id, m[2]]);
      else if (m && m[1] === 'items') {
        if (!(+v.qty > 0) || !str(v.name, 80)) throw new Fail(400, 'bad_request');
        await c.query(`insert into fridgewise.items (user_id, id, name, cat, qty, unit, exp, loc, note, added) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
          on conflict (user_id, id) do update set name=excluded.name, cat=excluded.cat, qty=excluded.qty, unit=excluded.unit, exp=excluded.exp, loc=excluded.loc, note=excluded.note, added=excluded.added`,
          [u.id, m[2], str(v.name, 80), one(v.cat, CATS, 'other'), +v.qty, one(v.unit, UNITS, UNITS[0]), day(v.exp), one(v.loc, LOCS, 'mid'), str(v.note, 140), stamp(v.added)]);
      } else if (m) {
        if (!str(v.name, 80)) throw new Fail(400, 'bad_request');
        await c.query(`insert into fridgewise.shopping_items (user_id, id, name, why, done, added) values ($1,$2,$3,$4,$5,$6)
          on conflict (user_id, id) do update set name=excluded.name, why=excluded.why, done=excluded.done, added=excluded.added`, [u.id, m[2], str(v.name, 80), str(v.why, 80), !!v.done, stamp(v.added)]);
      } else throw new Fail(400, 'bad_request');
    }
    const { rows: [n] } = await c.query('select (select count(*) from fridgewise.items where user_id = $1) + (select count(*) from fridgewise.shopping_items where user_id = $1) as n', [u.id]);
    if (+n.n > 2000) throw new Fail(409, 'full');
    await c.query('commit');
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  return json({ ok: true });
}

async function agent(req) {
  const u = await me(req), d = await body(req, 120_000);
  const base = process.env.NEON_AI_GATEWAY_BASE_URL, token = process.env.NEON_AI_GATEWAY_TOKEN, model = process.env.AI_MODEL;
  if (!base || !token || !model) throw new Fail(503, 'sampling_disabled');
  if (!Array.isArray(d.messages) || !d.messages.length || d.messages.length > 60) throw new Fail(400, 'bad_request');
  try { await limit('ai:' + u.id, AI_PER_USER, DAY); await limit('ai:all', AI_TOTAL, DAY); } catch (e) { throw e.code === 'too_many' ? new Fail(429, 'rate_limited') : e; }
  const messages = [{ role: 'system', content: 'You are the FridgeWise kitchen assistant. Help only with food, cooking, the fridge and shopping; decline anything else in one short Hebrew sentence.' },
    ...d.messages.filter(m => ['user', 'assistant', 'tool'].includes(m.role))];
  const r = await fetch(base + '/v1/chat/completions', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({ model, messages, max_tokens: 1500, ...(Array.isArray(d.tools) && d.tools.length ? { tools: d.tools.slice(0, 10) } : {}) }) });
  if (!r.ok) {
    console.error('ai gateway', r.status, (await r.text()).slice(0, 300));
    throw r.status === 429 ? new Fail(429, 'rate_limited') : [401, 402, 403].includes(r.status) ? new Fail(503, 'sampling_disabled') : new Fail(502, 'upstream_error');
  }
  const m = (await r.json()).choices?.[0]?.message;
  if (!m) throw new Fail(502, 'upstream_error');
  const text = Array.isArray(m.content) ? m.content.filter(p => p.type === 'text').map(p => p.text).join('') : m.content || '';
  return json({ message: { role: 'assistant', content: text, ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) } });
}

const POST = { signup, login, reset, logout, sync, agent };
export default {
  async fetch(req) {
    const path = new URL(req.url).pathname;
    try {
      if (req.method === 'GET' && path === '/api/health') { await q('select 1'); return json({ ok: true }); }
      if (req.method === 'GET' && path === '/api/state') return await state(req);
      const name = path.startsWith('/api/') ? path.slice(5) : '';
      if (req.method === 'POST' && Object.hasOwn(POST, name)) return await POST[name](req);
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.code, ...e.extra }, e.status);
      console.error(path, e);
      return json({ error: 'server' }, 500);
    }
  },
};

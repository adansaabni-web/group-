// Accounts: username and password, sessions in an HttpOnly cookie, and each user's saved data in Postgres.
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';

const DAY = 86400, STAY = 60 * DAY, SHORT = DAY / 2;
const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 }) : null;
if (pool) pool.on('error', e => console.error('db', e.message));
export const enabled = !!pool;
// For /health. query_timeout drops the connection if the database stops answering.
export const ping = pool && (() => pool.query({ text: 'select 1', query_timeout: 3000 }));
const q = async (text, params) => (await pool.query(text, params)).rows;

// Own schema, so nothing else in the same database is touched
export async function setup() {
  if (!pool) return;
  await pool.query(`select pg_advisory_xact_lock(72701);
    create schema if not exists fridgewise_app;
    create table if not exists fridgewise_app.users (
      id bigint generated always as identity primary key, username text not null, username_key text not null unique,
      pass_hash text not null, recovery_hash text not null, data jsonb not null default '{}', version int not null default 0,
      created_at timestamptz not null default now());
    -- When the data last changed on the server. Stays empty for older accounts until their next save.
    alter table fridgewise_app.users add column if not exists updated_at timestamptz;
    alter table fridgewise_app.users alter column updated_at set default now();
    create table if not exists fridgewise_app.sessions (
      token_hash text primary key, user_id bigint not null references fridgewise_app.users(id) on delete cascade, expires_at timestamptz not null);
    create table if not exists fridgewise_app.counters (key text primary key, n int not null, resets_at timestamptz not null);`);
  // Only for people looking at the database, so a problem here never stops the server.
  await pool.query(USERS_VIEW).catch(e => console.error('view public.users', e.message));
}

// The registered users, easy to read in the Neon console: no password hashes and no fridge contents.
// "offset 0" makes it read-only. Without it, deleting a row in the console would delete the real account.
const USERS_VIEW = `select pg_advisory_xact_lock(72701);
  create or replace view public.users as
  select id, username,
    (created_at at time zone 'Asia/Jerusalem')::timestamp(0) as joined,
    (updated_at at time zone 'Asia/Jerusalem')::timestamp(0) as last_saved,
    case when jsonb_typeof(data->'fridge'->'items') = 'array' then jsonb_array_length(data->'fridge'->'items') else 0 end as products,
    case when jsonb_typeof(data->'shop') = 'array' then jsonb_array_length(data->'shop') else 0 end as shopping_items
  from fridgewise_app.users order by created_at desc offset 0`;

export class Fail extends Error { constructor(status, code, wait) { super(code); Object.assign(this, { status, code, wait }); } }
const sha = s => createHash('sha256').update(s).digest('hex');
const scryptP = promisify(scrypt), cost = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export async function hash(secret) { const salt = randomBytes(16); return salt.toString('hex') + ':' + (await scryptP(secret, salt, 32, cost)).toString('hex'); }
async function check(secret, stored) {
  const [salt, want] = stored.split(':');
  return timingSafeEqual(await scryptP(secret, Buffer.from(salt, 'hex'), 32, cost), Buffer.from(want, 'hex'));
}
const dummy = hash('nobody'); // unknown users take as long as wrong passwords
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 12 }, (_, i) => (i && i % 4 === 0 ? '-' : '') + LETTERS[randomInt(LETTERS.length)]).join('');
const codeNorm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);
const clean = s => String(s || '').normalize('NFKC').trim(), keyOf = s => clean(s).toLowerCase().slice(0, 40);

async function limit(key, max, seconds) {
  const [c] = await q(`insert into fridgewise_app.counters as c (key, n, resets_at) values ($1, 1, now() + make_interval(secs => $2))
    on conflict (key) do update set n = case when c.resets_at < now() then 1 else c.n + 1 end,
      resets_at = case when c.resets_at < now() then excluded.resets_at else c.resets_at end
    returning n, ceil(extract(epoch from resets_at - now()))::int as wait`, [key, seconds]);
  if (c.n > max) throw new Fail(429, 'too_many', c.wait);
}
const cookie = (value, age) => `fw_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax` + (age === null ? '' : `; Max-Age=${age}`);
const tokenOf = req => (/(?:^|;\s*)fw_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '') || [])[1];

async function open(userId, stay) {
  const token = randomBytes(32).toString('base64url');
  await q('delete from fridgewise_app.sessions where expires_at < now()');
  await q('insert into fridgewise_app.sessions values ($1, $2, now() + make_interval(secs => $3))', [sha(token), userId, stay ? STAY : SHORT]);
  return cookie(token, stay ? STAY : null);
}
export async function currentUser(req) {
  const t = tokenOf(req);
  const [u] = t ? await q('select u.id, u.username, u.data, u.version from fridgewise_app.sessions s join fridgewise_app.users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()', [sha(t)]) : [];
  if (!u) throw new Fail(401, 'signed_out');
  return u;
}
function credentials(d) {
  const user = clean(d.user), pass = String(d.pass || '');
  if (user.length < 3 || user.length > 40) throw new Fail(400, 'bad_user');
  if (pass.length < 8 || pass.length > 200) throw new Fail(400, 'bad_pass');
  return { user, pass };
}
const plain = v => v && typeof v === 'object' && !Array.isArray(v);

// Each route gets (request, parsed body, visitor address) and returns { data, cookie? }
export const routes = {
  async 'POST /api/signup'(req, d, ip) {
    const { user, pass } = credentials(d), code = newCode();
    await limit('signup:' + ip, 200, 3600);
    const [u] = await q('insert into fridgewise_app.users (username, username_key, pass_hash, recovery_hash, data) values ($1, $2, $3, $4, $5) on conflict (username_key) do nothing returning id',
      [user, keyOf(user), await hash(pass), await hash(codeNorm(code)), JSON.stringify(plain(d.data) ? d.data : {})]);
    if (!u) throw new Fail(409, 'user_taken');
    return { data: { code, user }, cookie: await open(u.id, !!d.stay) };
  },
  async 'POST /api/login'(req, d, ip) {
    const key = keyOf(d.user);
    await limit('login:' + key, 10, 600); await limit('loginip:' + ip, 300, 600);
    const [u] = await q('select id, username, pass_hash from fridgewise_app.users where username_key = $1', [key]);
    const ok = await check(String(d.pass || '').slice(0, 200), u ? u.pass_hash : await dummy);
    if (!u || !ok) throw new Fail(403, 'wrong');
    await q('delete from fridgewise_app.counters where key = $1', ['login:' + key]);
    return { data: { user: u.username }, cookie: await open(u.id, !!d.stay) };
  },
  async 'POST /api/reset'(req, d, ip) {
    const { user, pass } = credentials(d), key = keyOf(user), code = newCode();
    await limit('reset:' + key, 5, 3600); await limit('loginip:' + ip, 300, 600);
    const [u] = await q('select id, username, recovery_hash from fridgewise_app.users where username_key = $1', [key]);
    const ok = await check(codeNorm(d.code), u ? u.recovery_hash : await dummy);
    if (!u || !ok) throw new Fail(403, 'wrong');
    await q('update fridgewise_app.users set pass_hash = $2, recovery_hash = $3 where id = $1', [u.id, await hash(pass), await hash(codeNorm(code))]);
    await q('delete from fridgewise_app.sessions where user_id = $1', [u.id]);
    return { data: { code, user: u.username }, cookie: await open(u.id, !!d.stay) };
  },
  async 'POST /api/logout'(req) {
    const t = tokenOf(req);
    if (t) await q('delete from fridgewise_app.sessions where token_hash = $1', [sha(t)]);
    return { data: { ok: true }, cookie: cookie('', 0) };
  },
  // Ends every session of this user, on all devices, including this one
  async 'POST /api/logout-all'(req) {
    const u = await currentUser(req);
    await q('delete from fridgewise_app.sessions where user_id = $1', [u.id]);
    return { data: { ok: true }, cookie: cookie('', 0) };
  },
  async 'GET /api/state'(req) {
    const u = await currentUser(req);
    return { data: { user: u.username, version: u.version, data: u.data } };
  },
  // Saves only if nobody saved in between (version); otherwise returns the newer data to merge
  async 'POST /api/state'(req, d) {
    const u = await currentUser(req);
    if (d.user !== u.username) throw new Fail(401, 'signed_out'); // another tab switched user
    if (!plain(d.data) || !Number.isInteger(d.version)) throw new Fail(400, 'bad_request');
    const [r] = await q('update fridgewise_app.users set data = $3, version = version + 1, updated_at = now() where id = $1 and version = $2 returning version', [u.id, d.version, JSON.stringify(d.data)]);
    if (r) return { data: { version: r.version } };
    const n = await currentUser(req);
    return { status: 409, data: { error: 'newer', version: n.version, data: n.data } };
  },
};

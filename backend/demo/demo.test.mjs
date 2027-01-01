// The demo users, and the checks that keep them out of the real databases.
// The database part uses its own new databases next to DATABASE_URL (this computer only) and drops them at the end.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import pg from 'pg';
import { demoUrl } from './guard.mjs';
import { LOW, makeUsers, PERSONAS, USERS } from './data.mjs';
import { PASSWORD } from './seed.mjs';

describe('guard', () => {
  const stopped = (url, env = {}) => assert.throws(() => demoUrl({ DEMO_DATABASE_URL: url, ...env }), /^Error: Stopped, nothing was changed/);

  test('accepts a local demo database', () => {
    for (const url of ['postgres://postgres@127.0.0.1:5433/fridgewise_demo', 'postgres://u:p@localhost/demo']) assert.equal(demoUrl({ DEMO_DATABASE_URL: url }), url);
  });
  test('refuses any other server, also when it hides behind a local address', () => {
    stopped('postgres://u:p@ep-example.eu-central-1.aws.neon.tech/fridgewise_demo');
    stopped('postgres://u:p@postgres.railway.internal:5432/fridgewise_demo');
    stopped('postgres://u:p@localhost/fridgewise_demo?host=db.example.com');
    stopped('postgres://u:p@localhost.example.com/fridgewise_demo');
  });
  test('refuses a database whose name has no "demo"', () => {
    for (const name of ['fridgewise', 'neondb', 'fridgewise_test', 'democracy', '']) stopped('postgres://u:p@localhost/' + name);
  });
  test('never uses DATABASE_URL, and never runs on Railway', () => {
    stopped(undefined, { DATABASE_URL: 'postgres://u:p@localhost/fridgewise_demo' });
    stopped('postgres://u:p@localhost/fridgewise_demo', { RAILWAY_ENVIRONMENT_NAME: 'dev' });
  });
  test('an error never shows the address', () => {
    for (const url of ['postgres://u:hidden-word@db.example.com/demo', 'postgres://u:hidden-word@[/demo']) {
      assert.throws(() => demoUrl({ DEMO_DATABASE_URL: url }), e => !String(e.stack).includes('hidden-word'));
    }
  });
});

describe('data', () => {
  const now = new Date(2027, 0, 15, 21), users = makeUsers({ now });
  const fridges = users.map(u => u.data.fridge), at = iso => { const [y, m, d] = iso.split('-'); return new Date(y, m - 1, d); };
  const left = it => Math.round((at(it.expiry) - new Date(2027, 0, 15)) / 864e5);
  const app = vm.createContext({}); app.window = app;
  for (const f of ['data', 'lang-en', 'lang-he']) vm.runInContext(readFileSync(new URL(`../../js/${f}.js`, import.meta.url), 'utf8'), app);
  const { FW } = app;

  test('50 users, all clearly named as demo, with every usage pattern', () => {
    assert.equal(users.length, USERS);
    assert.equal(new Set(users.map(u => u.user)).size, USERS);
    for (const u of users) assert.match(u.user, /^demo-\d\d-[a-z-]+$/);
    assert.deepEqual(new Set(users.map(u => u.persona)), new Set(Object.keys(PERSONAS)));
  });
  test('the same moment gives the same data', () => assert.deepEqual(makeUsers({ now }), users));

  test('everything fits what the app saves', () => {
    const names = new Set(FW.PRODUCTS.flatMap(p => [p.name, FW.LANGS.he.products[p.name]])), day = /^\d{4}-\d\d-\d\d$/, today = '2027-01-15';
    for (const u of users) {
      const { fridge, shop } = u.data, ids = [...fridge.items, ...fridge.removed, ...shop].map(x => x.id);
      assert.equal(new Set(ids).size, ids.length);
      assert.ok(fridge.items.length && shop.length);
      for (const it of fridge.items) {
        assert.ok(names.has(it.name), it.name);
        assert.ok(it.qty > 0 && Number.isInteger(it.qty) && it.unit in LOW && FW.CATEGORIES.includes(it.category) && FW.PLACES.some(p => p.id === it.place));
        assert.match(it.expiry, day); assert.match(it.added, day);
        assert.ok(it.added <= today && !('lowOn' in it));
      }
      for (const r of fridge.removed) assert.ok(names.has(r.name) && r.date <= today && ['used', 'wasted'].includes(r.how) && Number.isInteger(r.left));
      const cooked = fridge.cooking.log.map(c => c.id + c.date);
      assert.equal(new Set(cooked).size, cooked.length);
      for (const c of [...fridge.cooking.log, ...fridge.favorites]) assert.ok(FW.RECIPES.some(r => r.id === c.id));
      const home = new Set(fridge.items.map(i => i.name));
      assert.equal(new Set(shop.map(s => s.name)).size, shop.length);
      for (const s of shop) assert.ok(names.has(s.name) && typeof s.bought === 'boolean' && !home.has(s.name));
      assert.ok(u.created <= u.updated && u.updated <= now);
    }
  });
  test('both places, every expiry status, and Hebrew and English names', () => {
    for (const f of fridges.slice(0, 2)) {
      assert.deepEqual(new Set(f.items.map(i => i.place)), new Set(['fridge', 'freezer']));
      for (const is of [d => d < 0, d => d === 0, d => d >= 1 && d <= 3, d => d > 3]) assert.ok(f.items.some(i => is(left(i))));
      for (const unit in LOW) assert.ok(f.items.some(i => i.unit === unit && i.qty <= LOW[unit]), 'low ' + unit);
    }
    assert.ok(fridges[0].items.every(i => !/[א-ת]/.test(i.name)) && fridges[1].items.every(i => /[א-ת]/.test(i.name)));
  });
  test('three months of activity, different for each pattern', () => {
    for (const u of users.filter(x => !['lapsed', 'new'].includes(x.persona))) {
      assert.ok(new Set(u.data.fridge.removed.map(r => r.date.slice(0, 7))).size >= 4, u.user); // October to January
    }
    const wasted = persona => { const all = users.filter(u => u.persona === persona).flatMap(u => u.data.fridge.removed); return all.filter(r => r.how === 'wasted').length / all.length; };
    assert.ok(wasted('careful') < .05 && wasted('wasteful') > .3);
    for (const u of users.filter(x => x.persona === 'lapsed')) assert.ok(now - u.updated > 14 * 864e5);
  });
  test('the monthly statistics of the app count them', () => {
    const code = readFileSync(new URL('../../js/logic.js', import.meta.url), 'utf8'), t = new Date(), list = makeUsers();
    app.FW.i18n = { t: k => k, toEnglish: s => s, date: d => String(d) };
    vm.runInContext(code, app);
    for (const u of list.slice(0, 40)) {
      const f = u.data.fridge, s = app.FW.logic.monthStats(f.removed, -1, f.cooking), last = new Date(t.getFullYear(), t.getMonth() - 1, 1);
      const month = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}`;
      assert.equal(s.total, f.removed.filter(r => r.date.startsWith(month)).length);
      assert.ok(s.total > 5 && s.used && s.total === s.used + s.wasted);
    }
  });
  test('diets are respected', () => {
    for (const u of users.filter(x => x.data.fridge.diet.length)) {
      const avoid = FW.DIETS.find(d => d.id === u.data.fridge.diet[0]).avoid;
      for (const r of [...u.data.fridge.items, ...u.data.fridge.removed]) {
        const en = (Object.entries(FW.LANGS.he.products).find(([, he]) => he === r.name) || [r.name])[0].toLowerCase();
        assert.ok(!avoid.includes(FW.ALIASES[en] || en), u.user + ' ' + en);
      }
    }
  });
  test('low-stock fields only on request', () => {
    const items = makeUsers({ now, lowStock: true }).flatMap(u => u.data.fridge.items).filter(i => 'lowOn' in i);
    assert.ok(items.some(i => i.lowOn && i.qty <= i.lowAt) && items.some(i => i.lowOn && i.qty > i.lowAt) && items.some(i => !i.lowOn));
  });
});

const base = process.env.DATABASE_URL;
if (base) { // the same rule as accounts.test.mjs
  let host; try { host = new pg.Client({ connectionString: base }).host; } catch {}
  if (host !== 'localhost' && host !== '127.0.0.1') throw new Error('Tests stopped: DATABASE_URL must point to localhost or 127.0.0.1.');
}

describe('database', { skip: base ? false : 'no DATABASE_URL' }, () => {
  const run = randomBytes(4).toString('hex'), name = 'demo_' + run, real = 'demo_real_' + run;
  const at = db => { const u = new URL(base); u.pathname = '/' + db; return u.href; };
  const cli = (db, ...args) => new Promise(done => {
    const env = { ...process.env, DEMO_DATABASE_URL: at(db) }; delete env.DATABASE_URL;
    for (const k of Object.keys(env)) if (k.startsWith('RAILWAY_')) delete env[k];
    execFile(process.execPath, [fileURLToPath(new URL('seed.mjs', import.meta.url)), ...args], { env }, (e, out, err) => done({ code: e ? e.code : 0, out, err }));
  });
  let admin, db, accounts;
  const users = async () => (await db.query('select u.*, d.persona from fridgewise_app.users u left join fridgewise_demo.users d on d.user_id = u.id order by username')).rows;
  const post = (path, body, cookie) => accounts.routes['POST ' + path]({ headers: cookie ? { cookie } : {} }, body, 'test');

  before(async () => {
    admin = new pg.Client({ connectionString: base }); await admin.connect();
    await admin.query(`create database ${name}`); await admin.query(`create database ${real}`);
    db = new pg.Client({ connectionString: at(name) }); await db.connect();
  });
  after(async () => {
    await db?.end();
    for (const d of [name, real]) await admin?.query(`drop database if exists ${d} with (force)`);
    await admin?.end();
  });

  test('refuses a database it did not create, even a local one named demo', async () => {
    const other = new pg.Client({ connectionString: at(real) }); await other.connect();
    await other.query(`create schema fridgewise_app; create table fridgewise_app.users (username text); insert into fridgewise_app.users values ('someone')`);
    for (const command of ['seed', 'clear', 'status']) {
      const r = await cli(real, command);
      assert.equal(r.code, 1); assert.match(r.err, /^Stopped, nothing was changed/);
    }
    const { rows } = await other.query(`select (select count(*)::int from fridgewise_app.users) as users, to_regnamespace('fridgewise_demo') is null as clean`);
    await other.end();
    assert.deepEqual(rows[0], { users: 1, clean: true });
  });
  test('creates 50 users in an empty database', async () => {
    const r = await cli(name, 'seed');
    assert.equal(r.code, 0, r.err);
    const all = await users();
    assert.equal(all.length, USERS);
    assert.ok(all.every(u => u.persona && u.username.startsWith('demo-') && u.created_at < u.updated_at && u.version > 0));
  });
  test('a demo user can sign in and save, and sees only their own data', async () => {
    process.env.DATABASE_URL = at(name);
    accounts = await import('../accounts.mjs');
    const { cookie } = await post('/api/login', { user: 'demo-02-balanced', pass: PASSWORD }), c = cookie.split(';')[0];
    const { data: s } = await accounts.routes['GET /api/state']({ headers: { cookie: c } });
    assert.equal(s.user, 'demo-02-balanced');
    assert.ok(s.data.fridge.items.every(i => i.id.startsWith('demo-2-')));
    assert.equal((await post('/api/state', { user: s.user, version: s.version, data: { fridge: { items: [] }, shop: [] } }, c)).data.version, s.version + 1);
  });
  test('running again replaces the demo users, and clear deletes only them', async () => {
    await post('/api/signup', { user: 'visitor', pass: 'visitor-password', data: { fridge: { items: [] } } });
    await post('/api/signup', { user: 'demo-visitor', pass: 'visitor-password' });
    const mine = async () => JSON.stringify((await users()).filter(u => !u.persona)), before = await mine();
    const r = await cli(name, 'seed', '--low-stock');
    assert.equal(r.code, 0, r.err); assert.match(r.out, /replaced 50/);
    let all = await users();
    assert.equal(all.length, USERS + 2);
    assert.ok(all.find(u => u.username === 'demo-02-balanced').data.fridge.items.some(i => i.lowOn));
    assert.equal(await mine(), before);
    assert.match((await cli(name, 'status')).out, /50 of 50 demo users, 2 other users/);

    assert.match((await cli(name, 'clear')).out, /Deleted 50 demo users/);
    assert.match((await cli(name, 'clear')).out, /Deleted 0 demo users/);
    all = await users();
    assert.deepEqual(all.map(u => u.username), ['demo-visitor', 'visitor']);
    assert.equal(await mine(), before);
    assert.equal((await db.query(`select count(*)::int as n from fridgewise_app.sessions where user_id not in (select id from fridgewise_app.users)`)).rows[0].n, 0);
  });
  test('if something goes wrong, nothing changes', async () => {
    assert.equal((await cli(name, 'seed')).code, 0);
    await cli(name, 'clear');
    await post('/api/signup', { user: 'demo-50-new', pass: 'visitor-password' });
    const r = await cli(name, 'seed');
    assert.equal(r.code, 1); assert.match(r.err, /Nothing was changed/);
    assert.equal((await users()).length, 3);
  });
  test('wrong commands are refused', async () => {
    for (const args of [[], ['drop'], ['clear', '--low-stock'], ['seed', '--force']]) assert.equal((await cli(name, ...args)).code, 1);
  });
});

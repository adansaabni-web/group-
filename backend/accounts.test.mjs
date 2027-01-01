// Accounts against a real, temporary Postgres on this machine. Without DATABASE_URL these tests are skipped.
// Run with: DATABASE_URL=postgres://postgres@127.0.0.1:5432/fridgewise_test npm test
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

const url = process.env.DATABASE_URL;

// Asks pg itself which host it would use, because "?host=" in the address overrides the host before it.
// Creating a Client doesn't connect.
function assertLocal(address) {
  let host;
  try { host = new pg.Client({ connectionString: address }).host; } catch {} // the error could show the address
  if (host !== 'localhost' && host !== '127.0.0.1') {
    throw new Error('Tests stopped: DATABASE_URL must point to localhost or 127.0.0.1, never to the dev or production database.');
  }
}
if (url) assertLocal(url);

describe('accounts', { skip: url ? false : 'no DATABASE_URL' }, () => {
  const run = 't' + randomBytes(4).toString('hex'), ip = 'test-' + run; // names of this run only
  const PASS = 'first-password';
  let routes, db;

  const request = cookie => ({ headers: cookie ? { cookie } : {} });
  const post = (path, body, cookie) => routes['POST ' + path](request(cookie), body, ip);
  const state = cookie => routes['GET /api/state'](request(cookie), null, ip);
  const save = (user, cookie, version, data) => post('/api/state', { user, version, data }, cookie);
  const cookieOf = result => result.cookie.split(';')[0]; // what the browser sends back
  const fails = (promise, status, code) => assert.rejects(promise, { status, code });
  const row = async user => (await db.query('select * from fridgewise_app.users where username = $1', [user])).rows[0];
  async function signup(name, data) {
    const user = `${run}-${name}`, result = await post('/api/signup', { user, pass: PASS, data });
    return { user, code: result.data.code, cookie: cookieOf(result), result };
  }

  before(async () => {
    const accounts = await import('./accounts.mjs'); // only after the address was checked
    routes = accounts.routes;
    await accounts.setup();
    db = new pg.Client({ connectionString: url });
    await db.connect();
  });
  after(async () => {
    if (!db) return;
    await db.query('delete from fridgewise_app.users where starts_with(username_key, $1)', [run]);
    await db.query('delete from fridgewise_app.counters where strpos(key, $1) > 0', [run]);
    await db.end();
  });

  test('setup can run again without losing data', async () => {
    const a = await signup('setup', { items: ['milk'] });
    await (await import('./accounts.mjs')).setup();
    assert.deepEqual((await state(a.cookie)).data.data, { items: ['milk'] });
  });

  test('the view public.users lists the users without secrets, and is read-only', async () => {
    const a = await signup('view', { fridge: { items: [{ name: 'Milk' }, { name: 'Eggs' }] }, shop: [{ name: 'Rice' }] });
    const b = await signup('view-odd', { fridge: { items: 'none' } });
    const { rows } = await db.query('select * from public.users where username = any($1) order by id', [[a.user, b.user]]);
    assert.deepEqual(Object.keys(rows[0]), ['id', 'username', 'joined', 'last_saved', 'products', 'shopping_items']);
    assert.deepEqual(rows.map(r => [r.username, r.products, r.shopping_items]), [[a.user, 2, 1], [b.user, 0, 0]]);
    await assert.rejects(db.query('delete from public.users where username = $1', [a.user]), { code: '55000' });
    await assert.rejects(db.query("update public.users set username = 'x' where username = $1", [a.user]), { code: '55000' });
    assert.ok(await row(a.user));
  });

  test('sign-up creates the account, signs in and gives a recovery code', async () => {
    const a = await signup('signup', { items: ['eggs'] });
    assert.equal(a.result.data.user, a.user);
    assert.match(a.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.match(a.result.cookie, /; HttpOnly; Secure; SameSite=Lax/);
    assert.deepEqual((await state(a.cookie)).data, { user: a.user, version: 0, data: { items: ['eggs'] } });
  });

  test('the password, recovery code and session are not stored as they are', async () => {
    const a = await signup('hashes'), u = await row(a.user);
    for (const stored of [u.pass_hash, u.recovery_hash]) assert.match(stored, /^[0-9a-f]{32}:[0-9a-f]{64}$/);
    const { rows } = await db.query('select token_hash from fridgewise_app.sessions where user_id = $1', [u.id]);
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].token_hash, a.cookie.split('=')[1]);
  });

  test('a taken username is refused, also in other letter case', async () => {
    const a = await signup('taken', { items: ['rice'] });
    await fails(post('/api/signup', { user: a.user, pass: 'other-password' }), 409, 'user_taken');
    await fails(post('/api/signup', { user: a.user.toUpperCase(), pass: 'other-password' }), 409, 'user_taken');
    assert.deepEqual((await state(a.cookie)).data.data, { items: ['rice'] });
    await post('/api/login', { user: a.user, pass: PASS }); // the first password still works
  });

  test('sign-in opens a new session on the same data', async () => {
    const a = await signup('login', { items: ['bread'] });
    const result = await post('/api/login', { user: a.user, pass: PASS });
    assert.deepEqual(result.data, { user: a.user });
    assert.notEqual(cookieOf(result), a.cookie);
    assert.deepEqual((await state(cookieOf(result))).data.data, { items: ['bread'] });
  });

  test('a wrong password and an unknown user get the same answer', async () => {
    const a = await signup('wrong');
    await fails(post('/api/login', { user: a.user, pass: 'not-the-password' }), 403, 'wrong');
    await fails(post('/api/login', { user: `${run}-nobody`, pass: PASS }), 403, 'wrong');
  });

  test('reset with the recovery code changes the password and signs out other devices', async () => {
    const a = await signup('reset', { items: ['tuna'] }), pass = 'second-password';
    await fails(post('/api/reset', { user: a.user, pass, code: 'AAAA-AAAA-AAAA' }), 403, 'wrong');
    await state(a.cookie); // a wrong code changes nothing

    const result = await post('/api/reset', { user: a.user, pass, code: a.code });
    assert.notEqual(result.data.code, a.code);
    assert.deepEqual((await state(cookieOf(result))).data.data, { items: ['tuna'] });
    await fails(state(a.cookie), 401, 'signed_out');
    await fails(post('/api/login', { user: a.user, pass: PASS }), 403, 'wrong');
    await post('/api/login', { user: a.user, pass });
    await fails(post('/api/reset', { user: a.user, pass: 'third-password', code: a.code }), 403, 'wrong'); // works once
  });

  test('sign-out ends this session only', async () => {
    const a = await signup('logout');
    const other = cookieOf(await post('/api/login', { user: a.user, pass: PASS }));
    const result = await post('/api/logout', {}, a.cookie);
    assert.match(result.cookie, /^fw_session=;.*Max-Age=0/);
    await fails(state(a.cookie), 401, 'signed_out');
    assert.equal((await state(other)).data.user, a.user);
  });

  test('sign-out from all devices ends every session of this user only', async () => {
    const a = await signup('logoutall', { items: ['jam'] }), b = await signup('bystander');
    const phone = cookieOf(await post('/api/login', { user: a.user, pass: PASS, stay: true }));
    await fails(post('/api/logout-all', {}), 401, 'signed_out'); // needs a session
    const result = await post('/api/logout-all', {}, a.cookie);
    assert.match(result.cookie, /^fw_session=;.*Max-Age=0/);
    for (const old of [a.cookie, phone]) {
      await fails(state(old), 401, 'signed_out');
      await fails(save(a.user, old, 0, { items: [] }), 401, 'signed_out');
    }
    await fails(post('/api/logout-all', {}, phone), 401, 'signed_out');
    assert.equal((await state(b.cookie)).data.user, b.user);
    const again = cookieOf(await post('/api/login', { user: a.user, pass: PASS }));
    assert.deepEqual((await state(again)).data.data, { items: ['jam'] }); // the data is kept
  });

  test('no cookie or an unknown one is signed out', async () => {
    await fails(state(), 401, 'signed_out');
    await fails(state('fw_session=' + 'A'.repeat(43)), 401, 'signed_out');
  });

  test('three users never see or change each other\'s data', async () => {
    const users = [];
    for (const name of ['dana', 'noa', 'maya']) users.push(await signup(name, { items: [name + '-start'] }));
    for (const [i, u] of users.entries()) {
      assert.deepEqual((await save(u.user, u.cookie, 0, { items: [u.user] })).data, { version: 1 });
      for (const [j, other] of users.entries()) { // after every save, all three are as expected
        const expected = j <= i ? [other.user] : [['dana', 'noa', 'maya'][j] + '-start'];
        assert.deepEqual((await state(other.cookie)).data, { user: other.user, version: j <= i ? 1 : 0, data: { items: expected } });
      }
    }
    // One user's name with another user's session
    await fails(save(users[1].user, users[0].cookie, 1, { items: ['stolen'] }), 401, 'signed_out');
    assert.deepEqual((await state(users[0].cookie)).data.data, { items: [users[0].user] });
    assert.deepEqual((await state(users[1].cookie)).data.data, { items: [users[1].user] });
  });

  test('saving raises version by 1 and updates updated_at', async () => {
    const a = await signup('save');
    for (const version of [0, 1]) {
      await db.query("update fridgewise_app.users set updated_at = '2020-01-01' where username = $1", [a.user]);
      assert.deepEqual((await save(a.user, a.cookie, version, { n: version })).data, { version: version + 1 });
      const { rows: [r] } = await db.query("select version, data, updated_at > now() - interval '1 minute' as fresh from fridgewise_app.users where username = $1", [a.user]);
      assert.deepEqual(r, { version: version + 1, data: { n: version }, fresh: true });
    }
  });

  test('saving with an old version returns 409 with the newer data and changes nothing', async () => {
    const a = await signup('stale');
    await save(a.user, a.cookie, 0, { from: 'phone' });
    const before = await row(a.user);
    const result = await save(a.user, a.cookie, 0, { from: 'laptop' });
    assert.deepEqual(result, { status: 409, data: { error: 'newer', version: 1, data: { from: 'phone' } } });
    assert.deepEqual(await row(a.user), before);
  });

  test('two saves at the same moment: one wins, the other gets 409', async () => {
    const a = await signup('race');
    const results = await Promise.all(['x', 'y'].map(v => save(a.user, a.cookie, 0, { v })));
    assert.deepEqual(results.map(r => r.status || 200).sort(), [200, 409]);
    assert.equal((await row(a.user)).version, 1);
  });
});

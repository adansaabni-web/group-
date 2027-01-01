// Synthetic demo users for FridgeWise, in a local database only (see guard.mjs and README.md).
//   node demo/seed.mjs seed [--low-stock]   create the 50 demo users, or replace them
//   node demo/seed.mjs clear                delete the demo users only
//   node demo/seed.mjs status               count what is there
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { claim, demoUrl, requireDemo } from './guard.mjs';
import { makeUsers, USERS } from './data.mjs';

// Not a secret: these accounts exist only in a demo database on this computer
export const PASSWORD = 'fridgewise-demo';

// Only the users listed in fridgewise_demo.users, which only this script fills. Their sessions go with them.
async function removeDemoUsers(db) {
  await db.query(`delete from fridgewise_app.counters c using fridgewise_demo.users d join fridgewise_app.users u on u.id = d.user_id
    where c.key in ('login:' || u.username_key, 'reset:' || u.username_key)`);
  return (await db.query('delete from fridgewise_app.users where id in (select user_id from fridgewise_demo.users)')).rowCount;
}

async function seed(db, url, lowStock) {
  const users = makeUsers({ lowStock });
  await claim(db);
  process.env.DATABASE_URL = url; // accounts.mjs reads it when it loads. The address was checked by now.
  const { setup, hash } = await import('../accounts.mjs');
  await setup();
  await db.query(`create table if not exists fridgewise_demo.users (
    user_id bigint primary key references fridgewise_app.users(id) on delete cascade, persona text not null)`);
  const hashes = await Promise.all(users.map(async () => [await hash(PASSWORD), await hash(randomBytes(16).toString('hex'))]));
  await db.query('begin'); // all or nothing
  await db.query('select pg_advisory_xact_lock(72702)');
  const old = await removeDemoUsers(db);
  for (const [i, u] of users.entries()) {
    await db.query(`with u as (insert into fridgewise_app.users (username, username_key, pass_hash, recovery_hash, data, version, created_at, updated_at)
      values ($1, $1, $2, $3, $4, $5, $6, $7) returning id)
      insert into fridgewise_demo.users select id, $8 from u`,
    [u.user, ...hashes[i], JSON.stringify(u.data), u.version, u.created, u.updated, u.persona]);
  }
  await db.query('commit');
  console.log(`Created ${users.length} demo users` + (old ? ` (replaced ${old})` : '') + '. They are not real people.');
  console.log(`Sign in as ${users[0].user} (English names) or ${users[1].user} (Hebrew names). Password: ${PASSWORD}`);
}

async function clear(db) {
  await requireDemo(db);
  await db.query('begin');
  const n = await removeDemoUsers(db);
  await db.query('commit');
  console.log(`Deleted ${n} demo users. Other users were not touched.`);
}

async function status(db) {
  await requireDemo(db);
  const { rows } = await db.query(`select d.persona, count(*)::int as users, sum(jsonb_array_length(u.data->'fridge'->'items'))::int as products,
      sum(jsonb_array_length(u.data->'fridge'->'removed'))::int as used_or_thrown, sum(jsonb_array_length(u.data->'fridge'->'cooking'->'log'))::int as cooked,
      sum(jsonb_array_length(u.data->'shop'))::int as shopping
    from fridgewise_demo.users d join fridgewise_app.users u on u.id = d.user_id group by 1 order by 2 desc, 1`);
  const { rows: [other] } = await db.query('select count(*)::int as n from fridgewise_app.users where id not in (select user_id from fridgewise_demo.users)');
  console.table(rows);
  console.log(`${rows.reduce((n, r) => n + r.users, 0)} of ${USERS} demo users, ${other.n} other users`);
}

async function main([command, ...options]) {
  const known = { seed, clear, status }[command], lowStock = options.includes('--low-stock');
  if (!known || options.some(o => o !== '--low-stock') || (lowStock && command !== 'seed')) throw new Error('Usage: node demo/seed.mjs seed [--low-stock] | clear | status');
  const url = demoUrl(), db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  try {
    await db.connect();
    await known(db, url, lowStock);
  } finally { await db.end().catch(() => {}); }
}

if (import.meta.main) main(process.argv.slice(2)).then(() => process.exit(0), e => {
  console.error(e.code === 'ECONNREFUSED' ? 'No database answers at DEMO_DATABASE_URL. Is it running?'
    : e.code === '23505' ? 'Someone signed up with the name of a demo user. Nothing was changed.' : e.message);
  process.exit(1);
});

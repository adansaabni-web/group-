// Keeps the demo scripts away from the real dev and production databases. Every demo script goes through here.
// There is no option to switch these checks off.
import pg from 'pg';

const LOCAL = ['localhost', '127.0.0.1', '::1'];
const stop = why => { throw new Error('Stopped, nothing was changed: ' + why); };

// Before connecting. Returns the address of the demo database.
export function demoUrl(env = process.env) {
  if (Object.keys(env).some(k => k.startsWith('RAILWAY_'))) stop('this looks like a Railway server.');
  const url = env.DEMO_DATABASE_URL; // its own name, so the DATABASE_URL of a real server is never picked up
  if (!url) stop('set DEMO_DATABASE_URL to a local database, e.g. postgres://postgres@127.0.0.1:5433/fridgewise_demo');
  // Asks pg itself where it would connect, because "?host=" in the address overrides the host before it.
  // The address isn't shown in errors: it could hold a password.
  let c;
  try { c = new pg.Client({ connectionString: url }); } catch { stop('DEMO_DATABASE_URL is not a valid address.'); }
  if (!LOCAL.includes(c.host)) stop('DEMO_DATABASE_URL must point to this computer (localhost or 127.0.0.1).');
  if (!/(^|_)demo(_|$)/.test(c.database || '')) stop('the database name must contain "demo", e.g. fridgewise_demo.');
  return url;
}

// After connecting, for the case that "localhost" is a tunnel to a real database: a database belongs to the demo only
// if it was completely empty when the demo first used it. That is remembered in the schema fridgewise_demo.
export async function isDemo(db) {
  return (await db.query(`select to_regclass('fridgewise_demo.info') is not null as ok`)).rows[0].ok;
}
export async function requireDemo(db) {
  if (!await isDemo(db)) stop('this database was not created by the demo script. Run "npm run demo:seed" on an empty database first.');
}
export async function claim(db) {
  if (await isDemo(db)) return;
  const { rows: [{ n }] } = await db.query(`select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and s.nspname <> 'information_schema' and s.nspname !~ '^pg_'`);
  if (n) stop('this database already has tables that the demo script did not create. Use a new, empty database.');
  await db.query(`create schema fridgewise_demo;
    create table fridgewise_demo.info (note text not null);
    insert into fridgewise_demo.info values ('Synthetic demo data for FridgeWise. Nobody here is a real person.');`);
}

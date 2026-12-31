// Run with: node --test   (no database needed)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import { createHealth } from './health.mjs';

const info = { voice: false, model: 'test-model' };
const quiet = t => t.mock.method(console, 'error', () => {});

test('database answers: 200 with voice, model and accounts', async () => {
  const health = createHealth(info, async () => [{ ok: 1 }]);
  assert.deepEqual(await health(), { status: 200, data: { voice: false, model: 'test-model', accounts: true } });
});

test('database fails: 503 without the error details', async t => {
  quiet(t);
  const health = createHealth(info, async () => { throw new Error('secret-host refused the connection'); });
  const r = await health();
  assert.equal(r.status, 503);
  assert.deepEqual(r.data, { error: 'unavailable' });
});

test('database is too slow: 503 when the time is up', async t => {
  quiet(t);
  const start = Date.now();
  const r = await createHealth(info, () => new Promise(() => {}), 50)();
  assert.equal(r.status, 503);
  assert.ok(Date.now() - start < 2000);
});

test('recovers: 200 again once the database is back', async t => {
  quiet(t);
  let up = false;
  const health = createHealth(info, async () => { if (!up) throw new Error('down'); });
  assert.equal((await health()).status, 503);
  up = true;
  assert.equal((await health()).status, 200);
});

test('requests that arrive together share one check', async () => {
  let checks = 0;
  const health = createHealth(info, async () => { checks++; });
  await Promise.all([health(), health(), health()]);
  assert.equal(checks, 1);
});

test('no database: 200 with accounts: false', async () => {
  assert.deepEqual(await createHealth(info, null)(), { status: 200, data: { ...info, accounts: false } });
});

test('the real server without DATABASE_URL', { timeout: 20_000 }, async t => {
  const probe = net.createServer().listen(0);
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');

  const env = { ...process.env, PORT: String(port) };
  delete env.DATABASE_URL; // never touch a real database from a test
  delete env.OPENAI_API_KEY;
  const server = spawn(process.execPath, ['server.mjs'], { cwd: import.meta.dirname, env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => server.kill());
  await once(server.stdout, 'data'); // "backend up"

  const res = await fetch(`http://localhost:${port}/health`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(Object.keys(data).sort(), ['accounts', 'model', 'voice']);
  assert.equal(data.accounts, false);
  assert.equal(data.voice, false);
});

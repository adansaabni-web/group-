// The app with the demo users, on this computer only: http://localhost:5179
// The same origin serves the app and /api, like the real site. Voice uses the browser mode.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { demoUrl, requireDemo } from './guard.mjs';

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
const PORT = +process.env.DEMO_PORT || 5179;

async function start() {
  const url = demoUrl(), db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  try { await db.connect(); await requireDemo(db); } finally { await db.end().catch(() => {}); }
  process.env.DATABASE_URL = url;
  const { routes, Fail } = await import('../accounts.mjs');

  const send = (res, status, data, cookie) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(cookie ? { 'set-cookie': cookie } : {}) }).end(JSON.stringify(data));
  async function body(req) {
    const origin = req.headers.origin;
    if (!/^application\/json/.test(req.headers['content-type'] || '') || (origin && new URL(origin).host !== req.headers.host)) throw new Fail(400, 'bad_request');
    const parts = []; let size = 0;
    for await (const c of req) { if ((size += c.length) > 1_000_000) throw new Fail(413, 'too_big'); parts.push(c); }
    try { const d = JSON.parse(Buffer.concat(parts)); if (d && typeof d === 'object') return d; } catch {}
    throw new Fail(400, 'bad_request');
  }

  http.createServer(async (req, res) => {
    const path = req.url.split('?')[0], route = req.method + ' ' + path;
    try {
      if (path === '/health') return send(res, 200, { voice: false, accounts: true });
      if (Object.hasOwn(routes, route)) {
        const r = await routes[route](req, req.method === 'POST' ? await body(req) : null, 'demo');
        return send(res, r.status || 200, r.data, r.cookie);
      }
      // Only the files of the app
      const file = path === '/' ? 'index.html' : (/^\/((?:index|accessibility)\.html|styles\.css|js\/[\w-]+\.js)$/.exec(path) || [])[1];
      if (req.method !== 'GET' || !file) return send(res, 404, { error: 'not_found' });
      const data = await readFile(new URL('../../' + file, import.meta.url));
      res.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] + '; charset=utf-8', 'cache-control': 'no-store' }).end(data);
    } catch (e) {
      if (e instanceof Fail) return send(res, e.status, { error: e.code, wait: e.wait });
      if (e.code === 'ENOENT') return send(res, 404, { error: 'not_found' });
      console.error(path, e.message); send(res, 500, { error: 'server' });
    }
  }).listen(PORT, 'localhost', () => console.log(`FridgeWise with demo data: http://localhost:${PORT} (Ctrl+C stops it)`));
}
start().catch(e => { console.error(e.code === 'ECONNREFUSED' ? 'No database answers at DEMO_DATABASE_URL. Is it running?' : e.message); process.exit(1); });

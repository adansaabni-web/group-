// Backend of FridgeWise for Railway: accounts and saved data (/api, see accounts.mjs), and the /health and /token
// routes of server/serve.ps1 for the voice agent.
// The OpenAI key stays here (OPENAI_API_KEY); the browser only gets a 10-minute key.
import http from 'node:http';
import { enabled as accounts, setup, routes, currentUser, Fail } from './accounts.mjs';

const KEY = (process.env.OPENAI_API_KEY || '').trim();
const MODEL = process.env.VOICE_MODEL || 'gpt-realtime-2.1', VOICE = process.env.VOICE_NAME || 'marin';
const PER_VISITOR = 10, PER_DAY = +process.env.VOICE_DAILY_LIMIT || 100; // every key costs money: 10 an hour each, 100 a day in all
const seen = new Map(); let day = '', today = 0;

function allowed(ip) {
  const now = Date.now(), d = new Date().toISOString().slice(0, 10);
  if (d !== day) { day = d; today = 0; }
  if (seen.size > 5000) for (const [k, v] of seen) if (v.until < now) seen.delete(k);
  let s = seen.get(ip);
  if (!s || s.until < now) seen.set(ip, s = { n: 0, until: now + 3600_000 });
  if (s.n >= PER_VISITOR || today >= PER_DAY) return false;
  s.n++; today++; return true;
}
const send = (res, status, data, cookie) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(cookie ? { 'set-cookie': cookie } : {}) }).end(JSON.stringify(data));
const visitor = req => req.headers['x-real-ip'] || 'unknown'; // set by Railway

// Shown when someone opens the backend's own address: there is no app here, so link to it
const APP = process.env.RAILWAY_ENVIRONMENT_NAME === 'dev' ? 'https://group-dev.up.railway.app' : 'https://frontend-production-6261ab13.up.railway.app';
const HOME = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FridgeWise backend</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 18px/1.5 system-ui, sans-serif; text-align: center; }
  main { padding: 24px; }
  a { display: inline-block; padding: 12px 24px; border-radius: 14px; background: #1d56c0; color: #fff; font-weight: 700; text-decoration: none; }
  a:focus-visible { outline: 3px solid CanvasText; outline-offset: 3px; }
</style>
</head>
<body>
<main>
  <h1>FridgeWise backend is running</h1>
  <p>This is the server behind the app. To use FridgeWise, open the app.</p>
  <a href="${APP}">Open FridgeWise</a>
</main>
</body>
</html>`;

async function body(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Fail(415, 'bad_request');
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== (req.headers['x-forwarded-host'] || req.headers.host)) throw new Fail(403, 'bad_origin');
  const parts = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 1_000_000) throw new Fail(413, 'too_big'); parts.push(c); }
  let d; try { d = JSON.parse(Buffer.concat(parts)); } catch {}
  if (!d || typeof d !== 'object') throw new Fail(400, 'bad_request');
  return d;
}
async function api(req, res, path) {
  const route = Object.hasOwn(routes, req.method + ' ' + path) && routes[req.method + ' ' + path];
  if (!accounts || !route) return send(res, 404, { error: 'not_found' });
  try {
    const r = await route(req, req.method === 'POST' ? await body(req) : null, visitor(req));
    send(res, r.status || 200, r.data, r.cookie);
  } catch (e) {
    if (e instanceof Fail) return send(res, e.status, { error: e.code, wait: e.wait });
    console.error(path, e); send(res, 500, { error: 'server' });
  }
}

await setup();

http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (path.startsWith('/api/')) return api(req, res, path);
  req.resume();
  if (path === '/health') return send(res, 200, { voice: !!KEY, model: MODEL, accounts });
  if (path === '/' && (req.method === 'GET' || req.method === 'HEAD')) return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(HOME);
  if (path !== '/token') return send(res, 404, { error: 'Not found' });
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return send(res, 403, { error: 'Open the app to use voice' });
  if (!KEY) return send(res, 503, { error: 'Voice is not set up yet: the server has no OPENAI_API_KEY.' });
  if (accounts && !await currentUser(req).catch(() => null)) return send(res, 401, { error: 'Sign in to use voice.' });
  if (!allowed(visitor(req))) return send(res, 429, { error: 'Voice limit reached. Try again later.' });
  try {
    const r = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ expires_after: { anchor: 'created_at', seconds: 600 }, session: { type: 'realtime', model: MODEL, audio: { output: { voice: VOICE } } } }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status + ' ' + (d.error?.message || ''));
    send(res, 200, { value: d.value, expires_at: d.expires_at, model: MODEL });
  } catch (e) { console.error('OpenAI', e.message); send(res, 502, { error: 'OpenAI rejected the request. Check the server log.' }); }
}).listen(+process.env.PORT || 8080, '::', () => console.log('backend up, voice ' + (KEY ? 'on' : 'off') + ', accounts ' + (accounts ? 'on' : 'off')));

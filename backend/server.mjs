// Backend of the group's English app: the /health and /token routes of server/serve.ps1, for Railway.
// The OpenAI key stays here (OPENAI_API_KEY); the browser only gets a 10-minute key.
import http from 'node:http';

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
const send = (res, status, data) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(data));

http.createServer(async (req, res) => {
  const path = req.url.split('?')[0]; req.resume();
  if (path === '/health') return send(res, 200, { voice: !!KEY, model: MODEL });
  if (path !== '/token') return send(res, 404, { error: 'Not found' });
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return send(res, 403, { error: 'Open the app to use voice' });
  if (!KEY) return send(res, 503, { error: 'Voice is not set up yet: the server has no OPENAI_API_KEY.' });
  if (!allowed(req.headers['x-real-ip'] || 'unknown')) return send(res, 429, { error: 'Voice limit reached. Try again later.' });
  try {
    const r = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ expires_after: { anchor: 'created_at', seconds: 600 }, session: { type: 'realtime', model: MODEL, audio: { output: { voice: VOICE } } } }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status + ' ' + (d.error?.message || ''));
    send(res, 200, { value: d.value, expires_at: d.expires_at, model: MODEL });
  } catch (e) { console.error('OpenAI', e.message); send(res, 502, { error: 'OpenAI rejected the request. Check the server log.' }); }
}).listen(+process.env.PORT || 8080, '::', () => console.log('backend up, voice ' + (KEY ? 'on' : 'off')));

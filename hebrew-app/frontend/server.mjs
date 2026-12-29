// Serves the page and passes /api to the backend, so the browser sees one address and the session cookie stays first-party
import http from 'node:http';
import { readFileSync } from 'node:fs';

const BACKEND = new URL(process.env.BACKEND_URL || 'http://localhost:8080');
const DEV = process.env.RAILWAY_ENVIRONMENT_NAME === 'dev';
let page = readFileSync(new URL('public/index.html', import.meta.url), 'utf8');
if (DEV) page = page.replace('<title>', '<title>DEV · ').replace('</body>', '<div style="position:fixed;top:0;left:0;z-index:99;padding:2px 8px;background:#7c2d12;color:#fff;font:700 12px sans-serif;pointer-events:none">DEV</div></body>');
const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'permissions-policy': 'microphone=(self), camera=(), geolocation=()',
  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

http.createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/' && (req.method === 'GET' || req.method === 'HEAD')) return res.writeHead(200, PAGE_HEADERS).end(req.method === 'GET' ? page : undefined);
  if (!path.startsWith('/api/')) return res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  const up = http.request({ hostname: BACKEND.hostname, port: BACKEND.port || 80, path: req.url, method: req.method, headers: { ...req.headers, 'x-forwarded-host': req.headers.host, 'x-forwarded-for': req.headers['x-real-ip'] || '' /* Railway sets this one to the visitor */ }, timeout: 100_000 }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('timeout', () => up.destroy(new Error('timeout')));
  up.on('error', e => { console.error('backend', e.message); if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' }); res.end('{"error":"server"}'); });
  req.pipe(up);
}).listen(+process.env.PORT || 3000, () => console.log('frontend up'));

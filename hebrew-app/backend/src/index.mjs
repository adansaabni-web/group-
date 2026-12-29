// Neon Function: page and API from one address
import api from './api.mjs';
import page from './page.mjs';

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'permissions-policy': 'microphone=(self), camera=(), geolocation=()',
  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

export default {
  async fetch(req) {
    if (req.method === 'GET' && new URL(req.url).pathname === '/') return new Response(page, { headers: PAGE_HEADERS });
    return api.fetch(req);
  },
};

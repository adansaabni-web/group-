// Railway: the API as a plain Node server, reached only by the frontend over the private network
import http from 'node:http';
import api from './src/api.mjs';

http.createServer(async (req, res) => {
  try {
    const parts = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 2_000_000) { res.writeHead(413, { connection: 'close' }).end(); return; } parts.push(c); }
    const r = await api.fetch(new Request('http://' + (req.headers.host || 'backend') + req.url, { method: req.method, headers: req.headers, body: parts.length ? Buffer.concat(parts) : undefined }));
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }
}).listen(+process.env.PORT || 8080, '::', () => console.log('backend up'));

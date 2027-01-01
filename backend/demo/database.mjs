// A small database for the demo (PGlite, a Postgres that runs inside Node), for a computer without Postgres.
// It answers on this computer only and keeps its files in backend/demo/.pgdata. Ctrl+C stops it.
import { fileURLToPath } from 'node:url';

const INSTALL = 'npm install --no-save @electric-sql/pglite@0.6.4 @electric-sql/pglite-socket@0.3.5';
const port = +process.env.DEMO_PG_PORT || 5433;
try {
  const { PGlite } = await import('@electric-sql/pglite'), { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  const db = await PGlite.create(fileURLToPath(new URL('.pgdata', import.meta.url)));
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 10 });
  await server.start();
  process.on('SIGINT', async () => { await server.stop(); await db.close(); process.exit(0); });
  console.log(`Ready. In another terminal, set DEMO_DATABASE_URL to postgres://postgres@127.0.0.1:${port}/fridgewise_demo`);
} catch (e) {
  console.error(e.code === 'ERR_MODULE_NOT_FOUND' ? 'Run this first: ' + INSTALL : e.message);
  process.exit(1);
}

// Applies schema.sql over HTTPS (works where port 5432 is blocked). Usage: DATABASE_URL=... npm run migrate
import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
const sql = neon(process.env.DATABASE_URL);
const parts = readFileSync(new URL('schema.sql', import.meta.url), 'utf8').replace(/^--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
await sql.transaction(parts.map(p => sql.query(p)));
console.log('applied', parts.length, 'statements');

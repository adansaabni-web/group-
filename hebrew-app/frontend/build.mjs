// Wraps ../fridgewise.html in a full document with the browser side of the API: public/index.html for Railway, page.mjs for the Neon Function.
import { readFileSync, writeFileSync } from 'node:fs';
const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const html = read('../fridgewise.html'), cut = html.indexOf('</style>') + 8;
if (cut < 8) throw new Error('no </style> in fridgewise.html');
const page = '<!DOCTYPE html>\n<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' +
  html.slice(0, cut) + '\n</head><body>\n<script>\n' + read('client.js') + '\n</script>\n' + html.slice(cut) + '\n</body></html>\n';
writeFileSync(new URL('public/index.html', import.meta.url), page);
writeFileSync(new URL('../backend/src/page.mjs', import.meta.url), 'export default ' + JSON.stringify(page) + ';\n'); // for the Neon Function
console.log('page', page.length);

// Quick check of a deployed site: node backend/smoke.mjs dev|production
// Sends GET requests only and never signs in, so it changes nothing. Exits with code 1 if a check fails.
const SITES = {
  dev: 'https://group-dev.up.railway.app',
  production: 'https://frontend-production-6261ab13.up.railway.app',
};
const TIMEOUT = 15_000;

const CHECKS = [
  { name: 'Home page', path: '/', status: 200 },
  {
    name: 'Health', path: '/health', status: 200,
    also: async res => (await res.json().catch(() => null))?.accounts === true ? '' : 'expected accounts: true',
  },
  { name: 'State without signing in', path: '/api/state', status: 401 },
];

// Returns what went wrong, or '' if the check passed
async function run(site, { path, status, also }) {
  try {
    const res = await fetch(site + path, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
    if (res.status !== status) return `expected ${status}, got ${res.status}`;
    return also ? await also(res) : '';
  } catch (e) {
    return e.name === 'TimeoutError' ? `no answer within ${TIMEOUT / 1000} seconds` : `request failed (${e.cause?.code || e.message})`;
  }
}

const name = process.argv[2];
if (!Object.hasOwn(SITES, name ?? '')) {
  console.error('Usage: node backend/smoke.mjs dev|production');
  process.exitCode = 1;
} else {
  console.log(`${name}: ${SITES[name]}`);
  let failed = 0;
  for (const check of CHECKS) {
    const problem = await run(SITES[name], check);
    if (problem) failed++;
    console.log(`${problem ? 'FAIL' : 'PASS'}  ${check.name} (GET ${check.path})${problem ? ': ' + problem : ''}`);
  }
  console.log(failed ? `${failed} of ${CHECKS.length} checks failed` : `All ${CHECKS.length} checks passed`);
  if (failed) process.exitCode = 1;
}

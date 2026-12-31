// The answer to GET /health. Kept apart from the server so it can be tested with a fake database.
// info: what is set up, e.g. { voice, model }. ping: a function that asks the database for an answer, or null without one.
export function createHealth(info, ping, ms = 3000) {
  let running = null; // requests that arrive together share one check, so /health can't use up the connections

  async function check() {
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); });
    try {
      await Promise.race([ping(), late]);
      return true;
    } catch (e) {
      console.error('health: no answer from the database', e?.code || e?.name || ''); // only in the server log
      return false;
    } finally { clearTimeout(timer); }
  }

  return async function health() {
    if (!ping) return { status: 200, data: { ...info, accounts: false } };
    running ??= check().finally(() => { running = null; });
    return await running ? { status: 200, data: { ...info, accounts: true } } : { status: 503, data: { error: 'unavailable' } };
  };
}

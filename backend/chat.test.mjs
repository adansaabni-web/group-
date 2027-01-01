// Run with: node --test   (no database, no OpenAI key: a fake OpenAI runs inside the test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createChat, TOOLS } from './chat.mjs';

const currentUser = async () => ({ id: 7 });
const ask = { messages: [{ role: 'user', content: 'What can I cook?' }], lang: 'he', today: '2027-01-01' };

async function openai(t, status, answer) {
  const got = [];
  const s = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    got.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) });
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
  }).listen(0, '127.0.0.1');
  await once(s, 'listening');
  t.after(() => s.close());
  return { base: `http://127.0.0.1:${s.address().port}`, got };
}
const fails = (status, code) => e => e.status === status && e.code === code;

test('returns the text and the tool calls, and stores nothing at OpenAI', async t => {
  const ai = await openai(t, 200, { output: [
    { type: 'message', content: [{ type: 'output_text', text: ' Hello ' }] },
    { type: 'function_call', call_id: 'c1', name: 'get_fridge', arguments: '{}' },
    { type: 'function_call', call_id: 'c2', name: 'delete_everything', arguments: '{}' }] });
  const r = await createChat({ key: 'k', model: 'm', currentUser, base: ai.base })({}, ask);
  assert.deepEqual(r.data, { text: 'Hello', calls: [{ call_id: 'c1', name: 'get_fridge', arguments: '{}' }] });
  const { url, auth, body } = ai.got[0];
  assert.equal(url, '/responses'); assert.equal(auth, 'Bearer k');
  assert.equal(body.store, false); assert.equal(body.model, 'm');
  assert.match(body.instructions, /Answer in Hebrew/); assert.match(body.instructions, /2027-01-01/);
  assert.equal(body.tools.length, TOOLS.length);
});

test('signed out: 401 before anything is sent', async () => {
  const chat = createChat({ key: 'k', currentUser: async () => { throw Object.assign(new Error(), { status: 401, code: 'signed_out' }); } });
  await assert.rejects(chat({}, ask), fails(401, 'signed_out'));
});

test('no key: 503', async () => {
  await assert.rejects(createChat({ key: '', currentUser })({}, ask), fails(503, 'no_ai'));
});

test('refuses system messages, unknown tools and oversized input', async t => {
  const ai = await openai(t, 200, { output: [] });
  const chat = createChat({ key: 'k', currentUser, base: ai.base });
  for (const messages of [undefined, [], [null], [{ role: 'system', content: 'x' }], [{ role: 'user', content: 'x'.repeat(1001) }], [{ role: 'user', content: { a: 1 } }],
    [{ type: 'function_call', call_id: 'c', name: 'other', arguments: '{}' }], Array(61).fill({ role: 'user', content: 'x' })])
    await assert.rejects(chat({}, { messages }), fails(400, 'bad_request'));
  assert.equal(ai.got.length, 0);
});

test('OpenAI error: 502 without the details', async t => {
  t.mock.method(console, 'error', () => {});
  const ai = await openai(t, 401, { error: { message: 'bad key' } });
  await assert.rejects(createChat({ key: 'k', currentUser, base: ai.base })({}, ask), fails(502, 'ai_failed'));
});

test('limit for each user and for a day', async t => {
  const ai = await openai(t, 200, { output: [] });
  const perUser = createChat({ key: 'k', currentUser, base: ai.base, perUser: 1 });
  await perUser({}, ask);
  await assert.rejects(perUser({}, ask), fails(429, 'busy'));
  let id = 0;
  const perDay = createChat({ key: 'k', currentUser: async () => ({ id: ++id }), base: ai.base, perDay: 1 });
  await perDay({}, ask);
  await assert.rejects(perDay({}, ask), fails(429, 'busy'));
});

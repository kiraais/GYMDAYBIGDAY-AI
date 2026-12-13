import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createApp } from '../src/server.js';

test('recovery isolates demo credentials and logs delivery failures', async t => {
  const original = process.env;
  process.env = { ...original, SUPABASE_URL: 'https://fixture.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture', APP_URL: 'https://gym.example.com',
    RESET_DEMO: 'true', SUPABASE_SECRET_KEY: 'sb_secret_fixture' };
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => { server.close(); process.env = original; });
  await once(server, 'listening');
  const send = email => fetch('http://127.0.0.1:' + server.address().port + '/api/forgot-password',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
  const logs = t.mock.method(console, 'error', () => {});
  const originalFetch = globalThis.fetch;
  let fail = true;
  t.mock.method(globalThis, 'fetch', (input, options) => {
    const url = new URL(input);
    if (url.hostname === '127.0.0.1') return originalFetch(input, options);
    const key = new Headers(options.headers).get('apikey');
    if (url.pathname === '/auth/v1/admin/generate_link') {
      assert.equal(key, 'sb_secret_fixture');
      assert.equal(JSON.parse(options.body).email, 'gymday-reset@example.com');
      return Response.json({ hashed_token: 'fixture-token', id: 'demo' });
    }
    assert.equal(key, 'sb_publishable_fixture');
    assert.equal(url.pathname, '/auth/v1/recover');
    assert.equal(url.searchParams.get('redirect_to'), 'https://gym.example.com/?reset=1');
    return fail ? Response.json({ message: 'SMTP failed for member@example.com' }, { status: 500 }) : Response.json({});
  });
  assert.equal((await send('')).status, 400);
  const failed = await send('member@example.com');
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /SMTP|fixture-token/);
  assert.match(logs.mock.calls[0].arguments[1].message, /SMTP failed for \[redacted\]/);
  const demo = await send('gymday-reset@example.com');
  assert.equal(demo.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await demo.json(), { token: 'fixture-token' });
  fail = false;
  process.env.RESET_DEMO = 'false';
  assert.deepEqual(await (await send('gymday-reset@example.com')).json(), { ok: true });
});

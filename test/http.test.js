import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createApp } from '../src/server.js';

test('HTTP shell, assets, security headers, and configuration failure', async () => {
  const restore = { SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY };
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const response = await fetch(base);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    assert.match(await response.text(), /GYMDAYBIGDAY AI/);
    assert.deepEqual(await (await fetch(base + '/health')).json(), { status: 'ok' });
    for (const asset of ['/vendor/bootstrap.css', '/vendor/supabase.js', '/vendor/chart.js', '/vendor/jspdf.js', '/app.js']) {
      const file = await fetch(base + asset);
      assert.equal(file.status, 200, asset);
      await file.arrayBuffer();
    }
    assert.equal((await fetch(base + '/api/config')).status, 503);
    assert.equal((await fetch(base + '/api/fitness')).status, 401);
    assert.equal((await fetch(base + '/health/database')).status, 401);
    assert.equal((await fetch(base + '/health/database', { headers: { Authorization: 'Bearer fake-test-token' } })).status, 503);
    assert.equal((await fetch(base + '/api/profile', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '"'.repeat(70000),
    })).status, 413);
  } finally {
    await new Promise(resolve => server.close(resolve));
    for (const [key, value] of Object.entries(restore)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('verified user token is forwarded to Supabase, while invalid tokens are rejected', async () => {
  const config = { SUPABASE_URL: 'https://fictional-project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' };
  const restore = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  const originalFetch = globalThis.fetch;
  const userId = '00000000-0000-4000-8000-000000000001';
  globalThis.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input);
    if (url.origin !== config.SUPABASE_URL) return originalFetch(input, options);
    const headers = new Headers(options?.headers ?? input.headers);
    if (headers.get('Authorization') !== 'Bearer fixture-good') {
      return Response.json({ message: 'Invalid token' }, { status: 401 });
    }
    assert.equal(headers.get('apikey'), config.SUPABASE_PUBLISHABLE_KEY);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: userId, aud: 'authenticated' });
    assert.equal(url.pathname, '/rest/v1/profiles');
    assert.equal(url.searchParams.get('user_id'), 'eq.' + userId);
    return Response.json([{ user_id: userId, display_name: 'Fictional tester' }]);
  };
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const route = 'http://127.0.0.1:' + server.address().port + '/api/profile';
    const bad = await fetch(route, { headers: { Authorization: 'Bearer fixture-invalid' } });
    assert.equal(bad.status, 401);
    const good = await fetch(route, { headers: { Authorization: 'Bearer fixture-good' } });
    assert.equal(good.status, 200);
    assert.equal((await good.json()).user_id, userId);
  } finally {
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(restore)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

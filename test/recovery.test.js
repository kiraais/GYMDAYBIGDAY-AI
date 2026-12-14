import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createApp } from '../src/server.js';
import { recoveryUrl } from '../src/recovery.js';
import { createClient } from '@supabase/supabase-js';
import { authLimitMessage } from '../public/auth-errors.js';

test('registration uses immediate sessions and preserves provider cooldown messages', async () => {
  const message = 'For security purposes, you can only request this after 27 seconds.';
  let limited = false;
  const client = createClient('https://fixture.supabase.co', 'sb_publishable_fixture', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async () => limited ? Response.json({ message }, { status: 429 }) :
      Response.json({ access_token: 'fixture', refresh_token: 'refresh', expires_in: 3600, user: { id: 'new' } }) },
  });
  const signup = () => client.auth.signUp({ email: 'new@example.com', password: 'Fixture-password' });
  assert.equal((await signup()).data.session.user.id, 'new');
  limited = true;
  assert.equal(authLimitMessage((await signup()).error), message);
  assert.equal(authLimitMessage({ code: 'over_email_send_rate_limit', message: 'Email quota' }), 'Email quota');
  assert.equal(authLimitMessage({ status: 500, message: 'Database error' }), null);
});

test('reset redirects stay on Render in production and preserve the local request port in development', () => {
  const req = { protocol: 'http', get: () => 'localhost:4317' };
  assert.equal(recoveryUrl(req, {}), 'http://localhost:4317/?reset=1');
  assert.equal(recoveryUrl(req, { NODE_ENV: 'production', APP_URL: 'http://localhost:3000' }),
    'https://gymdaybigday-ai.onrender.com/?reset=1');
  assert.equal(recoveryUrl(req, { RENDER_EXTERNAL_URL: 'https://sample.onrender.com/' }),
    'https://sample.onrender.com/?reset=1');
});

test('signup awaits verification and resend preserves the callback', async () => {
  const origin = 'https://gym.example.com/';
  const email = 'pending@example.com';
  const requests = [];
  const client = createClient('https://fixture.supabase.co', 'sb_publishable_fixture', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, options) => {
      const url = new URL(input);
      const body = JSON.parse(options.body);
      assert.equal(body.email, email);
      requests.push(url.pathname);
      if (url.pathname === '/auth/v1/token') {
        return Response.json({ code: 'email_not_confirmed', message: 'Email not confirmed' },
          { status: 400, headers: { 'x-supabase-api-version': '2024-01-01' } });
      }
      assert.equal(url.searchParams.get('redirect_to'), origin);
      if (url.pathname === '/auth/v1/resend') {
        assert.equal(body.type, 'signup');
        return Response.json({});
      }
      return Response.json({ id: 'fictional-pending', email });
    } },
  });
  const credentials = { email, password: 'Fixture-password' };
  const signup = await client.auth.signUp({ ...credentials, options: { emailRedirectTo: origin } });
  assert.equal(signup.error, null);
  assert.equal(signup.data.session, null);
  assert.equal((await client.auth.signInWithPassword(credentials)).error.code, 'email_not_confirmed');
  assert.equal((await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: origin } })).error, null);
  assert.deepEqual(requests, ['/auth/v1/signup', '/auth/v1/token', '/auth/v1/resend']);
});

test('managed recovery verifies the token, updates with the session and signs out', async () => {
  const user = { id: 'fictional', email: 'fixture@example.com' };
  const events = [];
  const client = createClient('https://fixture.supabase.co', 'sb_publishable_fixture', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, options) => {
      const path = new URL(url).pathname;
      if (path === '/auth/v1/verify') {
        const body = JSON.parse(options.body);
        assert.equal(body.type, 'recovery');
        if (body.token_hash !== 'valid') return Response.json({ message: 'Expired' }, { status: 403 });
        return Response.json({ access_token: 'fixture', refresh_token: 'refresh', expires_in: 3600, user });
      }
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fixture');
      if (path === '/auth/v1/logout') return new Response(null, { status: 204 });
      assert.equal(path, '/auth/v1/user');
      assert.equal(JSON.parse(options.body).password, 'Fixture-new-password');
      return Response.json(user);
    } },
  });
  client.auth.onAuthStateChange(event => { events.push(event); });
  assert.ok((await client.auth.verifyOtp({ token_hash: 'expired', type: 'recovery' })).error);
  assert.ok(!events.includes('PASSWORD_RECOVERY'));
  assert.equal((await client.auth.verifyOtp({ token_hash: 'valid', type: 'recovery' })).error, null);
  assert.ok(events.includes('PASSWORD_RECOVERY'));
  assert.equal((await client.auth.updateUser({ password: 'Fixture-new-password' })).error, null);
  assert.equal((await client.auth.signOut({ scope: 'local' })).error, null);
  assert.equal(events.at(-1), 'SIGNED_OUT');
});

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
    if (fail === 429) return Response.json({ message: 'Email rate limit exceeded' }, { status: 429 });
    return fail ? Response.json({ message: 'SMTP failed for member@example.com' }, { status: 500 }) : Response.json({});
  });
  assert.equal((await send('')).status, 400);
  const failed = await send('member@example.com');
  assert.equal(failed.status, 200);
  assert.deepEqual(await failed.json(), { ok: true });
  assert.match(logs.mock.calls[0].arguments[1].message, /SMTP failed for \[redacted\]/);
  const demo = await send('gymday-reset@example.com');
  assert.equal(demo.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await demo.json(), { token: 'fixture-token' });
  fail = false;
  process.env.RESET_DEMO = 'false';
  assert.deepEqual(await (await send('gymday-reset@example.com')).json(), { ok: true });
  fail = 429;
  const providerLimited = await send('member@example.com');
  assert.equal(providerLimited.status, 200);
  assert.deepEqual(await providerLimited.json(), { ok: true });
  const limited = await send('member@example.com');
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.deepEqual(await limited.json(), { error: 'Too many reset requests. Wait a minute and try again.' });
});

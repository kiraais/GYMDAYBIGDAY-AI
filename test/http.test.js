import '../public/pages.js';
import '../public/workouts.js';
import '../public/admin.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createApp } from '../src/server.js';

test('admin routes require membership and use caller-scoped aggregate and catalog functions', async () => {
  const config = { SUPABASE_URL: 'https://fictional-admin.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' };
  const restore = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  const originalFetch = globalThis.fetch;
  const adminId = '10000000-0000-4000-8000-000000000001';
  const memberId = '10000000-0000-4000-8000-000000000002';
  const exerciseId = '10000000-0000-4000-8000-000000000003';
  const muscleId = '10000000-0000-4000-8000-000000000004';
  const report = { memberAccounts: 2, activeMembers: 2, completedWorkouts: 3, loggedSets: 4, exercises: [], muscles: [] };
  let adminEnabled = true;
  let roleUnavailable = false;
  let oldReport = false;
  const invoked = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input);
    if (url.origin !== config.SUPABASE_URL) return originalFetch(input, options);
    const token = new Headers(options.headers).get('authorization');
    const userId = token === 'Bearer admin' ? adminId : memberId;
    if (url.pathname === '/auth/v1/user') return Response.json({ id: userId });
    if (url.pathname === '/rest/v1/admin_memberships') {
      assert.equal(url.searchParams.get('user_id'), 'eq.' + userId);
      if (roleUnavailable) return Response.json({ code: 'PGRST205' }, { status: 404 });
      return Response.json(userId === adminId && adminEnabled ? [{ user_id: userId }] : []);
    }
    assert.equal(token, 'Bearer admin');
    if (url.pathname === '/rest/v1/exercises') return Response.json([]);
    if (url.pathname === '/rest/v1/muscle_groups') return Response.json([{ id: muscleId, name: 'Chest' }]);
    assert.ok(url.pathname.startsWith('/rest/v1/rpc/'));
    const rpc = url.pathname.split('/').at(-1);
    if (rpc === 'admin_activity' && oldReport) return Response.json({ activeMembers: 0 });
    invoked.push([rpc, JSON.parse(options.body)]);
    return Response.json(rpc === 'admin_activity' ? report : exerciseId);
  };
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    const request = (path, role, body) => fetch(base + path, {
      method: body ? 'PUT' : 'GET',
      headers: { ...(role ? { Authorization: 'Bearer ' + role } : {}), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal((await request('/admin/activity')).status, 401);
    assert.equal((await request('/profile')).status, 401);
    assert.deepEqual(await (await request('/access', 'member')).json(), { admin: false });
    assert.deepEqual(await (await request('/access', 'admin')).json(), { admin: true });
    assert.equal((await request('/admin/activity', 'member')).status, 403);
    assert.equal((await request('/admin/catalog', 'member')).status, 403);
    assert.equal((await request('/admin/catalog/' + exerciseId, 'member', {})).status, 403);
    for (const path of ['/profile', '/fitness', '/chat', '/schedule/auto-fill', '/workouts/session/' + exerciseId,
      '/goals/' + exerciseId, '/measurements/' + exerciseId, '/recommendations/' + exerciseId]) {
      assert.equal((await request(path, 'admin', path === '/fitness' ? undefined : {})).status, 403, path);
    }
    assert.equal((await request('/profile', 'admin')).status, 403);
    roleUnavailable = true;
    assert.equal((await request('/access', 'admin')).status, 503);
    assert.equal((await request('/fitness', 'admin')).status, 503);
    roleUnavailable = false;
    assert.equal((await request('/admin/activity?days=8', 'admin')).status, 400);
    assert.deepEqual(await (await request('/admin/activity?days=30', 'admin')).json(), report);
    oldReport = true;
    assert.equal((await request('/admin/activity', 'admin')).status, 503);
    oldReport = false;
    assert.deepEqual(await (await request('/admin/catalog', 'admin')).json(), {
      catalog: [], muscles: [{ id: muscleId, name: 'Chest' }],
    });
    const payload = { editing: false, name: 'Fixture exercise', instructions: 'Fixture instructions',
      equipment: ['dumbbell', 'flat-bench'], difficulty: 'beginner', exercise_type: 'repetitions',
      primary: [muscleId], secondary: [] };
    const editPath = '/admin/catalog/' + exerciseId;
    assert.equal((await request(editPath, 'admin', { ...payload, secondary: [muscleId] })).status, 400);
    assert.equal((await request(editPath, 'admin', { ...payload, equipment: ['none', 'dumbbell'] })).status, 400);
    assert.deepEqual(await (await request(editPath, 'admin', payload)).json(), { id: exerciseId });
    assert.deepEqual(await (await request(editPath + '/archive', 'admin', { archive: true })).json(), { id: exerciseId });
    adminEnabled = false;
    assert.equal((await request('/admin/activity', 'admin')).status, 403);
    assert.deepEqual(invoked, [
      ['admin_activity', { period_days: 30 }],
      ['admin_save_exercise', { exercise_key: exerciseId, editing: false, exercise_name: payload.name,
        exercise_instructions: payload.instructions, equipment_ids: payload.equipment, exercise_difficulty: 'beginner',
        movement_type: 'repetitions', primary_ids: [muscleId], secondary_ids: [] }],
      ['admin_archive_exercise', { exercise_key: exerciseId, archive: true }],
    ]);
  } finally {
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(restore)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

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
    for (const asset of ['/vendor/bootstrap.css', '/vendor/supabase.js', '/vendor/chart.js', '/app.js']) {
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
    if (url.pathname === '/rest/v1/admin_memberships') return Response.json([]);
    assert.equal(url.pathname, '/rest/v1/profiles');
    if (options.method === 'POST') {
      const profile = JSON.parse(options.body);
      assert.equal(profile.user_id, userId);
      assert.equal(profile.workout_preferences.minutes, 73);
      assert.ok(!Object.hasOwn(profile, 'avatar_path'));
      return Response.json(profile);
    }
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

    const saved = await fetch(route, {
      method: 'PUT', headers: { Authorization: 'Bearer fixture-good', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        display_name: 'Fictional tester', age_years: 25, height_cm: 170, weight_kg: 65,
        experience_level: 'beginner', workout_preferences: { objective: 'General Fitness', minutes: 73, frequency: 3, equipment: [] },
        avatar_path: '00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003.webp',
      }),
    });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).workout_preferences.minutes, 73);
  } finally {
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(restore)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('AI submissions need no provider flags and fall back when the provider is rate limited', async () => {
  const config = {
    SUPABASE_URL: 'https://fictional-project.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture', GEMINI_API_KEY: 'fixture-key',
    GEMINI_MODEL: 'gemini-2.5-flash-lite',
  };
  const restore = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  const originalFetch = globalThis.fetch;
  const userId = '00000000-0000-4000-8000-000000000001';
  const profile = {
    user_id: userId, display_name: 'Fixture', age_years: 25, height_cm: 170, weight_kg: 65,
    experience_level: 'beginner', workout_preferences: { objective: 'General Fitness', minutes: 30, frequency: 3, equipment: [] },
  };
  const catalog = ['chest', 'core', 'glutes', 'quadriceps'].map(group => ({
    id: group, name: group, slug: group, equipment: 'none', difficulty: 'beginner',
    exercise_muscle_groups: [{ is_primary: true, muscle_groups: { slug: group, name: group } }],
  }));
  const batches = [];
  let aiCalls = 0;
  globalThis.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input);
    if (url.hostname === 'generativelanguage.googleapis.com') {
      assert.match(url.pathname, /gemini-2\.5-flash-lite:generateContent$/);
      aiCalls += 1;
      if (aiCalls === 3 || aiCalls === 4) {
        const system = JSON.parse(options.body).systemInstruction.parts[0].text;
        assert.match(system, /hard constraints/);
        assert.match(system, /"recentWorkouts":\[\],"currentSchedule":\[\]/);
      }
      if (aiCalls === 4) return Response.json({ candidates: [{ content: { parts: [{ text: 'Start with an easy walk.' }] } }] });
      return Response.json({ error: { code: 429, message: 'Private fixture error' } }, { status: 429 });
    }
    if (url.origin !== config.SUPABASE_URL) {
      assert.equal(url.hostname, '127.0.0.1');
      return originalFetch(input, options);
    }
    if (url.pathname === '/auth/v1/user') return Response.json({ id: userId, aud: 'authenticated' });
    if (url.pathname === '/rest/v1/admin_memberships') return Response.json([]);
    if (url.pathname === '/rest/v1/profiles') return Response.json([profile]);
    if (url.pathname === '/rest/v1/exercises') {
      const select = url.searchParams.get('select');
      if (select.includes('exercise_type')) return Response.json({ code: '42703' }, { status: 400 });
      assert.match(select, /^\*,exercise_muscle_groups\(/);
      return Response.json(catalog);
    }
    if (['/rest/v1/fitness_goals', '/rest/v1/progress_records'].includes(url.pathname)) return Response.json([]);
    if (url.pathname === '/rest/v1/workout_sessions') return Response.json([]);
    if (url.pathname === '/rest/v1/workout_schedules') return Response.json([]);
    if (url.pathname === '/rest/v1/rpc/fill_workout_week') {
      const body = JSON.parse(options.body);
      assert.equal(body.local_today, new Date().toISOString().slice(0, 10));
      assert.equal(body.plans.length, 3);
      assert.ok(body.plans.every(plan => plan.items.length && plan.items.every(item => item.target_sets > 0)));
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fixture');
      return Response.json(3);
    }
    assert.equal(url.pathname, '/rest/v1/ai_recommendations');
    if (options.method === 'POST') {
      const record = JSON.parse(options.body);
      batches.unshift(record);
      return Response.json([record]);
    }
    const id = url.searchParams.get('id');
    return Response.json(id ? batches.filter(record => 'eq.' + record.id === id) : batches);
  };
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    const submit = (path, method, body) => fetch(base + path, {
      method, body: JSON.stringify(body), headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    });
    const dashboard = await fetch(base + '/fitness', { headers: { Authorization: 'Bearer fixture' } });
    assert.equal(dashboard.status, 200);
    assert.equal((await dashboard.json()).catalog.length, 4);
    let previousBatch = null;
    for (let number = 2; number <= 3; number += 1) {
      const id = '00000000-0000-4000-8000-00000000000' + number;
      const response = await submit('/recommendations/' + id, 'PUT', { previousBatch });
      const body = await response.json();
      assert.equal(response.status, 200, body.error);
      assert.equal(body.source, 'rule_based');
      assert.equal(body.content.options.length, 3);
      previousBatch = id;
    }
    const chat = await submit('/chat', 'POST', { messages: [{ role: 'user', text: 'What is a good warm-up?' }] });
    assert.equal(chat.status, 503);
    assert.deepEqual(await chat.json(), { error: 'The fitness assistant is unavailable. Try again later.' });
    const retry = await submit('/chat', 'POST', { messages: [{ role: 'user', text: 'What is a good warm-up?' }] });
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), { reply: 'Start with an easy walk.' });
    assert.equal(aiCalls, 4);
    const fill = await submit('/schedule/auto-fill', 'POST', { today: new Date().toISOString().slice(0, 10) });
    assert.equal(fill.status, 200);
    assert.deepEqual(await fill.json(), { added: 3 });
    assert.equal(aiCalls, 5);
  } finally {
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(restore)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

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
  const submitted = { id: exerciseId, user_id: memberId, requester_name: 'Fixture Member', status: 'pending' };
  let exerciseRequests = [];
  let cancelled = false;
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
    if (url.pathname === '/rest/v1/exercise_requests') {
      if (userId === memberId) assert.equal(url.searchParams.get('user_id'), 'eq.' + memberId);
      return Response.json(exerciseRequests);
    }
    if (url.pathname === '/rest/v1/rpc/submit_exercise_request') {
      assert.equal(token, 'Bearer member');
      assert.equal(JSON.parse(options.body).exercise_name, 'Fixture movement');
      if (exerciseRequests.length) return Response.json({ code: '23505' }, { status: 409 });
      exerciseRequests = [submitted];
      return Response.json(exerciseId);
    }
    if (url.pathname === '/rest/v1/workout_schedules' && options.method === 'PATCH') {
      assert.equal(token, 'Bearer member');
      assert.equal(url.searchParams.get('user_id'), 'eq.' + memberId);
      assert.equal(url.searchParams.get('cancelled_at'), 'is.null');
      assert.ok(Date.parse(JSON.parse(options.body).cancelled_at));
      if (cancelled) return Response.json(null);
      cancelled = true;
      return Response.json({ id: exerciseId });
    }
    assert.equal(token, 'Bearer admin');
    if (url.pathname === '/rest/v1/exercises') return Response.json([]);
    if (url.pathname === '/rest/v1/muscle_groups') return Response.json([{ id: muscleId, name: 'Chest' }]);
    assert.ok(url.pathname.startsWith('/rest/v1/rpc/'));
    const rpc = url.pathname.split('/').at(-1);
    if (rpc === 'review_exercise_request') {
      const body = JSON.parse(options.body);
      assert.equal(body.request_key, exerciseId);
      assert.equal(body.exercise_name, 'Reviewed fixture movement');
      assert.deepEqual(body.primary_ids, [muscleId]);
      exerciseRequests = [{ ...submitted, status: body.decision, remarks: body.reviewer_remarks }];
      return Response.json(body.decision);
    }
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
    assert.equal((await request('/admin/exercise-requests', 'member')).status, 403);
    const submitRequest = body => fetch(base + '/exercise-requests', { method: 'POST',
      headers: { Authorization: 'Bearer member', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await submitRequest({ name: 'Fixture movement' })).status, 400);
    const proposal = { name: 'Fixture movement', description: 'Movement description.', reason: 'Catalog coverage.' };
    assert.equal((await submitRequest(proposal)).status, 201);
    assert.equal((await submitRequest(proposal)).status, 409);
    assert.equal((await (await request('/exercise-requests', 'member')).json())[0].status, 'pending');
    assert.equal((await (await request('/admin/exercise-requests', 'admin')).json()).requests[0].requester_name, 'Fixture Member');
    const decision = await request('/admin/exercise-requests/' + exerciseId, 'admin', {
      status: 'approved', name: 'Reviewed fixture movement', instructions: 'Controlled movement.',
      difficulty: 'beginner', exercise_type: 'repetitions', equipment: ['none'], primary: [muscleId],
      secondary: [], remarks: 'Reviewed.',
    });
    assert.deepEqual(await decision.json(), { status: 'approved' });
    assert.equal((await (await request('/exercise-requests', 'member')).json())[0].remarks, 'Reviewed.');
    const cancel = () => fetch(base + '/workouts/schedule/' + exerciseId,
      { method: 'DELETE', headers: { Authorization: 'Bearer member' } });
    assert.equal((await cancel()).status, 204);
    assert.equal((await cancel()).status, 409);
    assert.equal((await request('/admin/ai', 'member')).status, 403);
    const model = await (await request('/admin/ai', 'admin')).json();
    assert.equal(model.version, 'arangco-v2');
    assert.equal(model.state, 'active');
    const adminChat = await fetch(base + '/admin/ai/chat', { method: 'POST',
      headers: { Authorization: 'Bearer admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', text: 'How many workouts have I completed this week?' }] }),
    });
    assert.equal(adminChat.status, 200);
    assert.match((await adminChat.json()).reply, /member account/);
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
    assert.match(await response.text(), /<title>GymDayBigDay<\/title>/);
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
        display_name: 'Fictional tester', age_years: 25, gender: 'prefer-not-to-disclose', height_cm: 170, weight_kg: 65,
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

test('local model ranks recommendations, rerolls, and reads only the signed-in user?s history', async () => {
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
    updated_at: '2026-12-14T00:00:00Z',
    user_id: userId, display_name: 'Fixture', age_years: 25, height_cm: 170, weight_kg: 65,
    experience_level: 'beginner', workout_preferences: { objective: 'General Fitness', minutes: 30, frequency: 3, equipment: [] },
  };
  const catalog = ['chest', 'core', 'glutes', 'quadriceps'].map(group => ({
    id: group, name: group, slug: group, equipment: 'none', difficulty: 'beginner',
    exercise_muscle_groups: [{ is_primary: true, muscle_groups: { slug: group, name: group } }],
  }));
  const batches = [];
  let savedDraft;
  let personalReads = 0;
  globalThis.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input);
    if (url.hostname === 'generativelanguage.googleapis.com') {
      assert.doesNotMatch(options.body, /Fictional workout|fictional-project/);
      return Response.json({ candidates: [{ content: { parts: [{ text: 'General fixture answer.' }] } }] });
    }
    if (url.origin !== config.SUPABASE_URL) {
      assert.equal(url.hostname, '127.0.0.1');
      return originalFetch(input, options);
    }
    if (url.pathname === '/auth/v1/user') return Response.json({ id: userId, aud: 'authenticated' });
    if (url.pathname === '/rest/v1/admin_memberships') return Response.json([]);
    if (url.pathname === '/rest/v1/profiles') return Response.json([profile]);
    if (url.pathname === '/rest/v1/exercises') {
      if (url.searchParams.has('id')) return Response.json([{ id: '00000000-0000-4000-8000-000000000009', exercise_type: 'timed' }]);
      const select = url.searchParams.get('select');
      if (select.includes('exercise_type')) return Response.json({ code: '42703' }, { status: 400 });
      assert.match(select, /^\*,exercise_muscle_groups\(/);
      return Response.json(catalog);
    }
    if (['/rest/v1/fitness_goals', '/rest/v1/progress_records'].includes(url.pathname)) return Response.json([]);
    if (url.pathname === '/rest/v1/workout_sessions') {
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fixture');
      if (url.searchParams.get('completed_at') === 'is.null' && savedDraft) {
        return Response.json([savedDraft]);
      }
      if (url.searchParams.getAll('completed_at').some(filter => filter.startsWith('lt.'))) {
        personalReads += 1;
        assert.ok(url.searchParams.getAll('completed_at').some(filter => filter.startsWith('gte.')));
        return Response.json([{ title: 'Fictional workout', workout_entries: [] }]);
      }
      return Response.json([]);
    }
    if (url.pathname === '/rest/v1/workout_schedules') return Response.json([]);
    if (url.pathname === '/rest/v1/rpc/save_workout') {
      const workout = JSON.parse(options.body);
      if (workout.kind === 'schedule') {
        assert.equal(new Headers(options.headers).get('x-gdbd-time-zone'), 'UTC');
        assert.ok(workout.plan_date >= new Date().toISOString().slice(0, 10));
      } else if (workout.session_end === null) {
        savedDraft = { id: workout.record_id, title: workout.title_text, started_at: workout.session_start,
          completed_at: null, draft_items: workout.items };
      } else {
        assert.equal(workout.items[0].duration_seconds, 45);
        assert.ok(workout.session_end);
        if (workout.editing) {
          assert.equal(workout.record_id, savedDraft.id);
          savedDraft = undefined;
        }
      }
      return Response.json(workout.record_id);
    }
    assert.equal(url.pathname, '/rest/v1/ai_recommendations');
    if (options.method === 'POST') {
      const record = JSON.parse(options.body);
      batches.unshift(record);
      return Response.json([record]);
    }
    const id = url.searchParams.get('id');
    return Response.json(id ? batches.filter(record => 'eq.' + record.id === id) :
      url.searchParams.get('limit') === '1' ? batches.slice(0, 1) : batches);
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
    const workoutPath = '/workouts/session/00000000-0000-4000-8000-000000000008';
    const completed = {
      editing: false, title: 'Timed set', started_at: '2026-12-14T10:00:00.000Z', completed_at: '2026-12-14T10:15:00.000Z',
      items: [{ exercise_id: '00000000-0000-4000-8000-000000000009', repetitions: 10 }],
    };
    const incomplete = await submit(workoutPath, 'PUT', { ...completed, incomplete: true });
    assert.equal(incomplete.status, 400);
    const wrongMetric = await submit(workoutPath, 'PUT', completed);
    assert.equal(wrongMetric.status, 400);
    assert.match((await wrongMetric.json()).error, /requires a duration/);
    const valid = await submit(workoutPath, 'PUT', {
      ...completed, items: [{ exercise_id: completed.items[0].exercise_id, duration_seconds: 45 }],
    });
    assert.equal(valid.status, 200);
    const draftPath = '/workouts/session/00000000-0000-4000-8000-000000000018';
    const draft = { ...completed, incomplete: true, completed_at: null };
    const exercise_id = completed.items[0].exercise_id;
    for (const invalid of [
      { ...draft, items: [] },
      { ...draft, items: [{ exercise_id }] },
      draft,
      { ...draft, title: ' ', items: [{ exercise_id, duration_seconds: 45 }] },
      { ...draft, started_at: null, items: [{ exercise_id, duration_seconds: 45 }] },
      { ...draft, incomplete: false, items: [{ exercise_id, duration_seconds: 45 }] },
    ]) assert.equal((await submit(draftPath, 'PUT', invalid)).status, 400);
    draft.items = [{ exercise_id, duration_seconds: 45 }];
    assert.equal((await submit(draftPath, 'PUT', draft)).status, 200);
    const loadFitness = async () => (await fetch(base + '/fitness', { headers: { Authorization: 'Bearer fixture' } })).json();
    assert.equal((await loadFitness()).drafts[0].draft_items[0].duration_seconds, 45);
    assert.equal((await submit(draftPath, 'PUT', { ...completed, editing: true,
      items: [{ exercise_id: completed.items[0].exercise_id, duration_seconds: 45 }],
    })).status, 200);
    assert.deepEqual((await loadFitness()).drafts, []);
    const requestedExercises = new Set();
    let previousBatch = null;
    for (let number = 2; number <= 3; number += 1) {
      const id = '00000000-0000-4000-8000-00000000000' + number;
      const response = await submit('/recommendations/' + id, 'PUT', { previousBatch });
      const body = await response.json();
      assert.equal(response.status, 200, body.error);
      if (number === 2) {
        assert.equal(body.source, 'ai');
        assert.match(body.generator_version, /arangco-v2$/);
        for (const exercise of body.content.options.flatMap(plan => plan.exercises)) {
          assert.ok(!requestedExercises.has(exercise.exercise_id));
          requestedExercises.add(exercise.exercise_id);
        }
        assert.ok(requestedExercises.size);
        previousBatch = id;
      } else {
        assert.equal(body.content.cycle_restarted, true);
        assert.ok(body.content.options.length);
      }
    }
    const ask = async text => {
      const response = await submit('/chat', 'POST', { messages: [{ role: 'user', text }] });
      assert.equal(response.status, 200);
      return response.json();
    };
    const warmup = await ask('What is a good warm-up?');
    assert.match(warmup.reply, /comfortable effort/i);
    assert.ok(warmup.sources[0].url.startsWith('https://'));
    assert.equal(personalReads, 0);
    assert.match((await ask('How many workouts have I completed this week?')).reply, /1 workout this week/);
    assert.equal(personalReads, 1);
    const previous = batches[0];
    profile.updated_at = '2026-12-15T00:00:00Z';
    profile.workout_preferences.objective = 'Endurance Improvement';
    const stale = await submit('/recommendations/' + previous.id, 'PUT', {});
    assert.equal(stale.status, 409);
    const updated = await submit('/recommendations/00000000-0000-4000-8000-000000000006', 'PUT', { previousBatch: previous.id });
    assert.equal(updated.status, 200);
    const next = await updated.json();
    assert.equal(next.content.profile_updated_at, profile.updated_at);
    assert.match(next.content.explanation, /endurance improvement goal/);
    const fill = await submit('/schedule/auto-fill', 'POST', {});
    assert.equal(fill.status, 404);
    const scheduledDay = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const plan = { title: 'Fixture schedule', editing: false, timeZone: 'UTC',
      items: [{ exercise_id: completed.items[0].exercise_id, target_sets: 1, target_reps: 10 }] };
    const path = '/workouts/schedule/00000000-0000-4000-8000-000000000007';
    const past = await submit(path, 'PUT', { ...plan, scheduled_date: scheduledDay(-1) });
    assert.equal(past.status, 400);
    assert.match((await past.json()).error, /You cannot schedule a workout on a past date/);
    assert.equal((await submit(path, 'PUT', { ...plan, editing: true, scheduled_date: scheduledDay(-1) })).status, 400);
    for (const offset of [0, 1]) {
      assert.equal((await submit(path, 'PUT', { ...plan, scheduled_date: scheduledDay(offset) })).status, 200);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(restore)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { recommendOptions, selectWorkoutBatch, trainingSummary, workoutSignature } from '../src/recommendation.js';
import { rankWorkouts, modelVersion } from '../ai/inference/models.js';
import { arangcoAnswer, chatPeriod } from '../src/arangco.js';
import { goal, measurement, profile, workout } from '../src/validation.js';
import { reportingBounds, summarize, trackedGoals } from '../public/analytics.js';
import { exercisePreferences, swapExercise } from '../public/exercise-preferences.js';
import { equipmentMatches, equipmentNames } from '../public/equipment.js';

test('every equipment label and ID supports exact, partial and case-insensitive search', () => {
  for (const [id, label] of equipmentNames) {
    assert.ok(equipmentMatches(id, label), label);
    assert.ok(equipmentMatches(id, id.toUpperCase()), id);
    assert.ok(equipmentMatches(id, label.slice(0, Math.ceil(label.length / 2)).toUpperCase()), label);
  }
  assert.ok(equipmentMatches('assisted-pull-up-dip', 'pull-up/dip'));
  assert.ok(equipmentMatches('none', 'no equipment'));
  assert.equal([...equipmentNames.keys()].some(id => equipmentMatches(id, 'fictional missing equipment')), false);
});

test('workout selection filters duplicate and very similar compositions and names distinct options', () => {
  const plan = ids => ({ title: 'Full-Body Conditioning', exercises: ids.map(id => ({ exercise_id: String(id), name: 'Movement ' + id })) });
  const first = plan(Array.from({ length: 20 }, (_, i) => i));
  const near = plan([...first.exercises.slice(0, 19).map(item => Number(item.exercise_id)), 20]);
  const different = plan([30, 31, 32]);
  const { options } = selectWorkoutBatch([first, first, near, different], new Set(), new Set());
  assert.deepEqual(options.map(workoutSignature), [first, different].map(workoutSignature));
  assert.equal(new Set(options.map(item => item.title)).size, 2);
});

test('a newly published live catalog exercise is available to recommendations and ARANGCO', async () => {
  const approved = exercise('fixture-approved', 'fixture-approved-movement', 'chest');
  approved.name = 'Fixture approved movement';
  approved.instructions = 'Move with control.';
  const plans = recommendOptions({ ...user, training_constraints: '' }, [], [approved], now);
  assert.equal(plans[0].exercises[0].exercise_id, approved.id);
  const answer = await arangcoAnswer([{ role: 'user', text: 'What is a Fixture approved movement?' }],
    { catalog: async () => [approved] }, now);
  assert.match(answer.reply, /Fixture approved movement.*Move with control/);
  assert.equal(answer.source, 'verified');
});

test('new Advanced catalog entries have sources and require relevant completed history', async () => {
  const sql = readFileSync(new URL('../database/18_advanced_exercises_and_request_review.sql', import.meta.url), 'utf8');
  const rows = [...sql.matchAll(/\('([^']+)', '([^']+)',\s*\n\s*'([^']+)',\s*\n\s*'([^']+)', '([^']+)', '([^']+)', array\[[^\]]+\],\s*\n\s*'(https:\/\/www\.acefitness\.org\/[^']+)'\)/g)];
  assert.equal(rows.length, 5);
  assert.equal(new Set(rows.map(row => row[1])).size, 5);
  const original = JSON.parse(readFileSync(new URL('../ai/datasets/exercise.v1.json', import.meta.url), 'utf8'));
  assert.ok(rows.every(row => !original.some(item => item.id === row[1] || item.name.toLowerCase() === row[2].toLowerCase())));
  const catalog = rows.map(([, slug, name, instructions, equipment, exercise_type, muscle, source_url]) =>
    ({ ...exercise(slug, slug, muscle, equipment, 'advanced'), name, instructions, exercise_type, source_url }));
  const starter = exercise('starter', 'fixture-starter', 'chest');
  const all = [starter, ...catalog];
  const advanced = { ...user, experience_level: 'advanced', workout_preferences: {
    ...user.workout_preferences, equipment: ['dumbbell', 'stability-ball', 'suspension-trainer'],
  } };
  const history = [{ completed_at: new Date(now - 86400000).toISOString(),
    workout_entries: catalog.map(item => ({ exercise_id: item.id, repetitions: 3 })) }];
  const IDs = options => new Set(options.flatMap(plan => plan.exercises.map(item => item.exercise_id)));
  assert.deepEqual([...IDs(recommendOptions(advanced, [], all, now))], ['starter']);
  assert.deepEqual([...IDs(recommendOptions({ ...advanced, experience_level: 'intermediate' }, history, all, now))], ['starter']);
  const recommended = IDs(recommendOptions(advanced, history, all, now));
  assert.ok(catalog.every(item => recommended.has(item.id)));
  const result = await arangcoAnswer([{ role: 'user', text: 'What is a stability ball knee tuck?' }],
    { catalog: async () => all }, now);
  assert.match(result.reply, /Stability ball knee tuck/);
  assert.ok(result.sources.some(source => /stability-ball-knee-tucks/.test(source.url)));
});

const user = {
  display_name: 'Alex Example', age_years: 25, height_cm: 170, weight_kg: 67,
  experience_level: 'beginner', workout_preferences: {
    objective: 'General Fitness', minutes: 20, frequency: 3, equipment: [],
  },
};
const ids = Array.from({ length: 5 }, (_, i) => '00000000-0000-4000-8000-00000000000' + (i + 1));
const exercise = (id, slug, muscle, equipment = 'none', difficulty = 'beginner') => ({
  id, slug, name: slug, equipment, difficulty,
  exercise_muscle_groups: [{ is_primary: true, muscle_groups: { slug: muscle, name: muscle } }],
});
const catalog = [
  exercise(ids[0], 'squat', 'quadriceps'),
  exercise(ids[1], 'forearm-plank', 'core'),
  exercise(ids[2], 'dumbbell-row', 'upper-back', 'dumbbell'),
  exercise(ids[3], 'push-up', 'chest', 'none', 'intermediate'),
];
const now = Date.parse('2026-12-05T12:00:00.000Z');
test('physical limitations combine across plans, secondary muscles and ARANGCO', async () => {
  const limited = injuries => profile({ ...user, workout_preferences: {
    ...user.workout_preferences, injuries, injury_note: '  Fixture only  ',
  } });
  assert.throws(() => limited(['unknown']), /limitations/);
  const account = limited(['Knee', 'Shoulder']);
  assert.equal(account.workout_preferences.injury_note, 'Fixture only');
  const secondary = exercise('linked', 'upper-movement', 'core');
  secondary.exercise_muscle_groups.push({ is_primary: false, muscle_groups: { slug: 'shoulders' } });
  const choices = [...catalog, secondary, exercise('wall', 'wall-press', 'chest'),
    exercise('calf', 'standing-calf-raise', 'calves'), exercise('jump', 'jump-rope', 'core')];
  const plans = recommendOptions(account, [], choices, now);
  assert.deepEqual(plans[0].exercises.map(item => item.exercise_id), ['calf']);
  assert.equal(exercisePreferences(limited(['Wrist/Ankle']), choices).eligible.some(item => item.id === 'calf'), false);
  assert.equal(exercisePreferences(limited(['Lower Back']), [exercise('hinge', 'deadlift', 'glutes')]).eligible.length, 0);
  const response = await arangcoAnswer([{ role: 'user', text: 'What exercises should I do for chest day?' }],
    { profile: async () => account, catalog: async () => choices });
  assert.doesNotMatch(response.reply, /wall-press|Fixture only/);
  assert.match(response.reply, /standing-calf-raise/);
});
const sampleSession = {
  title: 'Sample session', completed_at: '2026-12-05T11:00:00.000Z', started_at: '2026-12-05T10:30:00.000Z',
  workout_entries: [
    { exercise_id: ids[0], repetitions: 10, weight_kg: 12 },
    { exercise_id: ids[0], repetitions: 12, weight_kg: 10 },
  ],
};

test('adult profile, record bounds, and workout payload validation', () => {
  assert.throws(() => profile({ ...user, age_years: 17 }), /adult age/);
  assert.deepEqual(profile(user).workout_preferences.equipment, ['none']);
  assert.throws(() => measurement({}), /measurement/);
  assert.throws(() => goal({ title: 'Training', status: 'completed', progress_percent: 50 }), /100%/);

  const body = { title: 'Plan', scheduled_date: '2026-12-06',
    items: [{ exercise_id: ids[0], target_sets: 2, target_reps: 10, rest_seconds: 60 }] };
  assert.equal(workout(body, 'schedule', ids[4], false).items[0].target_sets, 2);
  assert.equal(workout(body, 'schedule', ids[4], false).items[0].rest_seconds, 60);
  assert.throws(() => workout({ ...body, items: [{ ...body.items[0], rest_seconds: -1 }] }, 'schedule', ids[4], false), /rest time/);
  assert.throws(() => workout({ ...body, scheduled_date: '2026-02-30' }, 'schedule', ids[4], false), /valid date/);
  const session = { title: 'Set', started_at: sampleSession.started_at, completed_at: sampleSession.completed_at,
    items: [{ exercise_id: ids[0], duration_seconds: 20, weight_kg: 0 }] };
  assert.equal(workout(session, 'session', ids[4], true).items[0].weight_kg, 0);
  assert.throws(() => workout({ ...session, started_at: sampleSession.completed_at, completed_at: sampleSession.started_at },
    'session', ids[4], true), /Completion/);
});

test('rule-based plan handles new users, short sessions, and unavailable exercises', () => {
  const newcomer = { ...user, workout_preferences: { ...user.workout_preferences, minutes: 5 } };
  const options = recommendOptions(newcomer, [], catalog, now);
  assert.equal(options.length, 3);
  const expandedCatalog = [...catalog, ...['glutes', 'chest', 'biceps', 'calves'].map((muscle, index) =>
    exercise('extra-' + index, 'movement-' + index, muscle))];
  const expanded = recommendOptions(user, [], expandedCatalog, now);
  assert.ok(expanded.length >= 30);
  assert.equal(new Set(expanded.map(option => option.exercises.map(item => item.exercise_id).sort().join(','))).size, expanded.length);
  assert.ok(expanded.every(option => option.estimated_minutes <= user.workout_preferences.minutes));
  assert.equal(new Set(options.map(option => option.exercises.map(item => item.exercise_id).sort().join(','))).size, 3);
  assert.ok(options.every(option => option.estimated_minutes <= 5));
  assert.equal(recommendOptions(newcomer, [], catalog.slice(0, 1), now).length, 1);
  const [plan] = options;
  assert.ok(plan.estimated_minutes <= 5);
  assert.ok(plan.exercises.length > 0);
  assert.ok(plan.exercises.every(item => [ids[0], ids[1]].includes(item.exercise_id)));
  assert.throws(() => recommendOptions(newcomer, [], catalog.slice(2), now), /No catalog exercises/);
  assert.throws(() => recommendOptions(null, [], catalog, now), /Complete your fitness profile/);
});

test('rotation shows ten unique batches before repeating and handles a small pool', () => {
  const extended = [...catalog, ...['glutes', 'chest', 'biceps', 'calves'].map((muscle, index) =>
    exercise('extra-' + index, 'movement-' + index, muscle))];
  const pool = recommendOptions(user, [], extended, now).slice(0, 30);
  let seen = [];
  let displayed = new Set();
  for (let i = 0; i < 10; i += 1) {
    const batch = selectWorkoutBatch(pool, displayed, new Set(seen), () => 0.5);
    assert.equal(batch.options.length, 3);
    for (const plan of batch.options) assert.ok(!seen.includes(workoutSignature(plan)));
    seen = JSON.parse(JSON.stringify(batch.seen));
    displayed = new Set(batch.options.map(workoutSignature));
  }
  assert.equal(seen.length, 30);
  const next = selectWorkoutBatch(pool, displayed, new Set(seen), () => 0.5);
  assert.equal(next.options.length, 3);
  assert.ok(next.options.every(plan => !displayed.has(workoutSignature(plan))));
  assert.equal(selectWorkoutBatch(pool.slice(0, 1), new Set([workoutSignature(pool[0])]), new Set()).options.length, 0);
});

test('equipment aliases normalize and every required item must be available', () => {
  const compound = exercise('press', 'bench-press', 'chest', 'flat-bench+dumbbell');
  const withEquipment = equipment => ({ ...user, workout_preferences: { ...user.workout_preferences, equipment } });
  assert.deepEqual(profile(withEquipment(['dumbbells', 'flat-bench'])).workout_preferences.equipment, ['none', 'dumbbell', 'flat-bench']);
  assert.throws(() => recommendOptions(withEquipment(['dumbbell']), [], [compound], now), /No catalog exercises/);
  assert.equal(recommendOptions(withEquipment(['flat-bench', 'dumbbells']), [], [compound], now)[0].exercises[0].exercise_id, 'press');
});

test('recent weighted sets influence ordering and summary', () => {
  const summary = trainingSummary([sampleSession], catalog, now);
  assert.equal(summary.sessions, 1);
  assert.equal(summary.loadedSets, 2);
  assert.equal(summary.recent.get('quadriceps'), 3);
  assert.equal(recommendOptions(user, [sampleSession], catalog, now)[0].exercises[0].exercise_id, ids[1]);
});

test('two-hour plans scale work and rest while honoring profile constraints', () => {
  const fullCatalog = Array.from({ length: 24 }, (_, index) =>
    exercise('long-' + index, 'movement-' + index, ['chest', 'glutes', 'upper-back', 'core'][index % 4]));
  const longProfile = { ...user, training_constraints: 'movement-0',
    workout_preferences: { ...user.workout_preferences, minutes: 120 } };
  const options = recommendOptions(longProfile, [], fullCatalog, now);
  assert.ok(options.every(plan => plan.estimated_minutes >= 100 && plan.estimated_minutes <= 120));
  assert.ok(options.every(plan => plan.exercises.length > 5 && plan.exercises.every(item => item.exercise_id !== 'long-0')));
  assert.ok(options[0].exercises.some(item => item.sets >= 3 && item.rest_seconds > 60));
  assert.match(options[0].title, /Full-Body Bodyweight Conditioning/);
  assert.throws(() => recommendOptions({ ...longProfile, training_constraints: 'unclassified limitation' },
    [], fullCatalog, now), /Review: unclassified limitation/);
});

test('swap requires a shared primary muscle, matching targets, and eligible equipment', () => {
  const current = exercise('current', 'current-press', 'chest');
  const secondaryOnly = exercise('secondary', 'secondary-movement', 'shoulders');
  secondaryOnly.exercise_muscle_groups.push({ is_primary: false, muscle_groups: { slug: 'chest', name: 'chest' } });
  const excluded = exercise('excluded', 'excluded-press', 'chest');
  const match = exercise('match', 'wall-press', 'chest');
  const candidates = [current, secondaryOnly, excluded, exercise('gear', 'gear-press', 'chest', 'dumbbell'), match];
  const account = { ...user, training_constraints: 'excluded press' };
  assert.equal(swapExercise(candidates, account, current.id)?.id, match.id);
  assert.equal(swapExercise(candidates, account, current.id, [match.id]), null);
  assert.equal(swapExercise(candidates, { ...account, training_constraints: 'unknown' }, current.id), null);
});

test('archived exercises stay in training history while new plans and swaps skip them', () => {
  const archived = { ...catalog[0], archived_at: '2026-12-05T00:00:00Z' };
  const replacement = exercise(ids[4], 'fixture-lunge', 'quadriceps');
  const movements = [archived, replacement, catalog[1]];
  assert.ok(recommendOptions(user, [], movements, now).every(plan =>
    plan.exercises.every(item => item.exercise_id !== archived.id)));
  assert.equal(swapExercise(movements, user, replacement.id), null);
  assert.equal(swapExercise(movements, user, archived.id)?.id, replacement.id);
  assert.equal(trainingSummary([sampleSession], movements, now).recent.get('quadriceps'), 3);
});

test('local ranking preserves mandatory compatibility and supports rule-based fallback', () => {
  const plans = recommendOptions(user, [], catalog, now);
  const ranked = rankWorkouts(plans, user, [], catalog);
  assert.equal(modelVersion, 'arangco-v2');
  assert.equal(rankWorkouts(plans, user, [], catalog, null), plans);
  assert.deepEqual(ranked.map(workoutSignature).sort(), plans.map(workoutSignature).sort());
  assert.ok(ranked.every(plan => plan.estimated_minutes <= 20));
});

test('ARANGCO uses approved help, handles uncertainty, and restricts personalized lookup', async () => {
  const question = text => [{ role: 'user', text }];
  const forbidden = () => { throw new Error('Unexpected private query'); };
  const readers = { sessions: forbidden, profile: forbidden, catalog: forbidden };
  const photo = await arangcoAnswer(question('How do I change my profile picture?'), readers);
  assert.match(photo.reply, /uploads are unavailable/);
  assert.ok(photo.sources.length);
  assert.match((await arangcoAnswer(question('How many should I do?'), readers)).reply, /sets or repetitions/);
  const unexpected = async () => assert.fail('Unrelated questions should make no AI requests');
  assert.match((await arangcoAnswer(question('Explain quantum mechanics'), readers, undefined, unexpected,
    { search: unexpected, generate: unexpected })).reply, /only assist with fitness/);
  assert.equal((await arangcoAnswer(question('Can you write my programming assignment?'), readers)).source, 'out_of_scope');
  assert.match((await arangcoAnswer(question('How many workouts have I completed this week?'))).reply, /member account/);
  const wall = exercise('wall', 'wall-press', 'chest');
  const bench = exercise('bench', 'bench-press', 'chest', 'barbell', 'intermediate');
  const chest = await arangcoAnswer(question('What exercises should I do for chest day?'), {
    profile: async () => user, catalog: async () => [wall, bench],
  });
  assert.match(chest.reply, /wall-press/);
  assert.doesNotMatch(chest.reply, /bench-press/);
  const history = [...question('How many workouts have I completed this week?'),
    { role: 'model', text: 'Prior answer' }, ...question('And last week?')];
  const monday = Date.parse('2026-12-07T02:00:00+08:00');
  const result = await arangcoAnswer(history, { sessions: async (start, end) => {
    assert.equal(start, '2026-11-29T16:00:00.000Z');
    assert.equal(end, '2026-12-06T16:00:00.000Z');
    return [{ title: 'Fictional session' }];
  } }, monday);
  assert.match(result.reply, /1 workout last week/);
  assert.equal(chatPeriod('today', monday).start, Date.parse('2026-12-06T16:00Z'));
});

test('analytics use records from the selected period', () => {
  const data = { catalog, sessions: [sampleSession], progress: [
    { measured_at: '2026-12-05T10:00:00.000Z', weight_kg: 67 },
    { measured_at: '2026-11-01T10:00:00.000Z', weight_kg: 68 },
  ], goals: [{ title: 'Train weekly', progress_percent: 30, status: 'active' }] };
  const bounds = reportingBounds('7', null, null, new Date(now));
  const report = summarize(data, bounds);
  assert.equal(report.minutes, 30);
  assert.equal(report.activeDays, 1);
  assert.equal(report.daily.size, 7);
  assert.equal(report.muscles.get('quadriceps'), 2);
  assert.equal(report.measurements.length, 1);
  assert.equal(report.completedGoals, 0);
  assert.deepEqual([...report.performance.get(ids[0]).values()], [{ load: 12, reps: 12, seconds: undefined }]);
});

test('workout migration keeps atomic writes under RLS and guards duplicate completion', () => {
  const sql = readFileSync(new URL('../database/05_workout_operations.sql', import.meta.url), 'utf8');
  assert.match(sql, /begin;[\s\S]+commit;/i);
  assert.match(sql, /security invoker/i);
  assert.match(sql, /pg_advisory_xact_lock/i);
  assert.match(sql, /create unique index[\s\S]+where schedule_id is not null/i);
  assert.match(sql, /from public, anon, authenticated/i);
  assert.doesNotMatch(sql, /security definer/i);
});

test('automatic goals count only activity recorded after goal creation and preserve manual goals', () => {
  const created_at = '2026-12-05T10:00:00.000Z';
  const automatic = ['workouts', 'training_minutes', 'measurements'].map((tracking_type, index) => ({
    created_at, tracking_type, target_value: [2, 30, 1][index], status: 'active',
  }));
  const manual = { status: 'active', progress_percent: 42 };
  const data = { goals: [...automatic, manual], sessions: [sampleSession, {
    ...sampleSession, completed_at: '2026-12-04T11:00:00.000Z',
  }], progress: [{ measured_at: '2026-12-05T11:30:00.000Z' }, { measured_at: '2026-12-06T11:30:00.000Z' }] };
  const goals = trackedGoals(data, now);
  assert.deepEqual(goals.map(goal => goal.progress_percent), [50, 100, 100, 42]);
  assert.deepEqual(goals.map(goal => goal.status), ['active', 'completed', 'completed', 'active']);
});

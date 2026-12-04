import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import { recommend, trainingSummary } from '../src/recommendation.js';
import { enhance, sanitizeChat, validateEnhancement } from '../src/gemini.js';
import { goal, measurement, profile, workout } from '../src/validation.js';
import { createReport, reportingBounds, summarize } from '../public/analytics.js';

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
    items: [{ exercise_id: ids[0], target_sets: 2, target_reps: 10 }] };
  assert.equal(workout(body, 'schedule', ids[4], false).items[0].target_sets, 2);
  assert.throws(() => workout({ ...body, scheduled_date: '2026-02-30' }, 'schedule', ids[4], false), /valid date/);
  const session = { title: 'Set', started_at: sampleSession.started_at, completed_at: sampleSession.completed_at,
    items: [{ exercise_id: ids[0], duration_seconds: 20, weight_kg: 0 }] };
  assert.equal(workout(session, 'session', ids[4], true).items[0].weight_kg, 0);
  assert.throws(() => workout({ ...session, started_at: sampleSession.completed_at, completed_at: sampleSession.started_at },
    'session', ids[4], true), /Completion/);
});

test('rule-based plan handles new users, short sessions, and unavailable exercises', () => {
  const newcomer = { ...user, workout_preferences: { ...user.workout_preferences, minutes: 5 } };
  const plan = recommend(newcomer, [], catalog, now);
  assert.ok(plan.estimated_minutes <= 5);
  assert.ok(plan.exercises.length > 0);
  assert.ok(plan.exercises.every(item => [ids[0], ids[1]].includes(item.exercise_id)));
  assert.throws(() => recommend(newcomer, [], catalog.slice(2), now), /No catalog exercises/);
  assert.throws(() => recommend(null, [], catalog, now), /Complete your fitness profile/);
});

test('recent weighted sets influence ordering and summary', () => {
  const summary = trainingSummary([sampleSession], catalog, now);
  assert.equal(summary.sessions, 1);
  assert.equal(summary.loadedSets, 2);
  assert.equal(summary.recent.get('quadriceps'), 3);
  assert.equal(recommend(user, [sampleSession], catalog, now).exercises[0].exercise_id, ids[1]);
});

test('Gemini enhancements validate structure and fall back on failures or no consent', async () => {
  const plan = recommend(user, [], catalog, now);
  const valid = { explanation: 'General workout reasoning.', recovery: 'Rest when needed.' };
  assert.equal(validateEnhancement({ ...valid, exercises: [] }), null);
  assert.equal(validateEnhancement({ ...valid, recovery: '<p>HTML</p>' }), null);
  assert.deepEqual(await enhance(plan, true, async prompt => {
    assert.ok(!prompt.includes(user.display_name));
    assert.ok(!prompt.includes(ids[0]));
    return JSON.stringify(valid);
  }), valid);
  assert.equal(await enhance(plan, true, async () => 'malformed'), null);
  assert.equal(await enhance(plan, true, async () => { throw new Error('quota'); }), null);
  assert.equal(await enhance(plan, false, () => assert.fail('Consent was declined')), null);
  assert.equal(sanitizeChat('hello me@example.test eyJtest.test.test'), 'hello [email removed] [token removed]');
});

test('analytics are period-aware and generate a real PDF using supplied records', () => {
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
  const pdf = createReport(jsPDF, user, report, bounds.label, new Date(now)).output();
  assert.ok(pdf.startsWith('%PDF-'));
  assert.match(pdf, /GYMDAYBIGDAY AI fitness report/);
  assert.match(pdf, /Train weekly/);
  assert.doesNotMatch(pdf, /68 kg/);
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

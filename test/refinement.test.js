import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { rankWorkouts } from '../ai/inference/models.js';
import { recommendOptions, selectCyclingWorkoutBatch, selectFreshWorkoutBatch, workoutSignature } from '../src/recommendation.js';
import { equipmentId, requiredEquipment } from '../public/equipment.js';
import { scheduleToday } from '../public/schedule-date.js';
import { arangcoAnswer } from '../src/arangco.js';

const catalog = JSON.parse(readFileSync(new URL('../ai/datasets/exercise.v1.json', import.meta.url)))
  .map(row => ({ ...row, slug: row.id, equipment: row.equipment.join('+'),
    exercise_muscle_groups: [
      ...row.primary.map(slug => ({ is_primary: true, muscle_groups: { slug, name: slug } })),
      ...row.secondary.map(slug => ({ is_primary: false, muscle_groups: { slug, name: slug } })),
    ],
  }));
const profiles = [
  ['General Fitness', 'beginner', [], 30],
  ['Muscle Building', 'intermediate', ['dumbbell', 'flat-bench'], 30],
  ['Endurance Improvement', 'beginner', ['treadmill', 'stationary-bike'], 20],
];
const watched = ['bodyweight-good-morning', 'prone-w-raise', 'standing-wall-slide'];
for (const [objective, experience_level, equipment, minutes] of profiles) {
  test('20 successive rerolls respect eligibility and exercise-ID exhaustion for ' + objective, t => {
    const account = { display_name: 'Fixture', age_years: 25, height_cm: 170, weight_kg: 70, experience_level,
      workout_preferences: { objective, equipment, minutes, frequency: 3 } };
    let shown = [];
    let batches = 0;
    const signatures = new Set();
    let exhausted = 0;
    const items = [];
    for (let i = 0; i <= 20; i++) {
      const batch = selectFreshWorkoutBatch(excluded =>
        rankWorkouts(recommendOptions(account, [], catalog, undefined, excluded), account, [], catalog), shown);
      if (!batch.options.length) {
        exhausted++;
        continue;
      }
      batches++;
      for (const plan of batch.options) {
        const signature = workoutSignature(plan);
        assert.ok(!signatures.has(signature));
        signatures.add(signature);
        assert.ok(plan.estimated_minutes <= minutes);
        for (const exercise of plan.exercises) {
          assert.ok(!items.includes(exercise.exercise_id));
          items.push(exercise.exercise_id);
          assert.ok(requiredEquipment(exercise.equipment).every(id => id === 'none' || equipment.map(equipmentId).includes(id)));
        }
      }
      shown = JSON.parse(JSON.stringify(batch.exerciseSeen));
    }
    assert.ok(batches > 0 && exhausted > 0);
    assert.equal(batches + exhausted, 21);
    t.diagnostic(JSON.stringify({ objective, batches, exhausted, exercises: items.length,
      overlap: 0, repeated: 0, reported: Object.fromEntries(watched.map(id => [id, items.filter(item => item === id).length])) }));
  });
}

test('schedule today rolls across local midnight, month-end and year-end', () => {
  assert.equal(scheduleToday('Asia/Manila', Date.parse('2026-12-31T15:59:59Z')), '2026-12-31');
  assert.equal(scheduleToday('Asia/Manila', Date.parse('2026-12-31T16:00:00Z')), '2027-01-01');
  assert.equal(scheduleToday('Pacific/Honolulu', Date.parse('2026-12-31T16:00:00Z')), '2026-12-31');
  assert.equal(scheduleToday('Asia/Manila', Date.parse('2026-02-28T16:00:00Z')), '2026-03-01');
});

test('recommendation personalization reacts to goal, equipment, experience and history independently', () => {
  const now = Date.parse('2026-12-15T12:00:00+08:00');
  const account = { display_name: 'Fixture', age_years: 25, gender: 'male', height_cm: 145, weight_kg: 60,
    experience_level: 'beginner', workout_preferences: { objective: 'General Fitness',
      equipment: ['treadmill', 'dumbbell', 'flat-bench'], minutes: 30, frequency: 3 } };
  const plans = (changes = {}, history = []) => recommendOptions({ ...account, ...changes }, history, catalog, now);
  const pref = values => ({ workout_preferences: { ...account.workout_preferences, ...values } });
  const baseline = plans();
  for (const demographic of [{ gender: 'female' }, { height_cm: 185 }, { weight_kg: 85 }, { age_years: 60 }]) {
    assert.deepEqual(plans(demographic), baseline);
  }
  assert.throws(() => plans({ age_years: 17 }), /Complete your fitness profile/);
  assert.throws(() => plans({ height_cm: null }), /Complete your fitness profile/);
  assert.ok(baseline.every(plan => plan.exercises.every(item => item.difficulty === 'beginner')));
  assert.ok(plans({ experience_level: 'intermediate' }).some(plan => plan.exercises.some(item => item.difficulty === 'intermediate')));
  const bodyweight = plans(pref({ equipment: [] }));
  assert.ok(bodyweight.every(plan => plan.exercises.every(item => item.equipment === 'none')));
  assert.ok(bodyweight.every(plan => /Uses bodyweight only/.test(plan.explanation)));
  const endurance = plans(pref({ objective: 'Endurance Improvement' }));
  assert.match(endurance[0].explanation, /endurance improvement goal/);
  assert.notDeepEqual(endurance[0].exercises, baseline[0].exercises);
  const short = plans(pref({ minutes: 10 }));
  assert.ok(short.every(plan => plan.estimated_minutes <= 10));
  const exercise = baseline[0].exercises[0];
  const movement = catalog.find(item => item.id === exercise.exercise_id);
  const completed = recommendOptions(account, [{ completed_at: new Date(now - 1800000).toISOString(),
    workout_entries: [{ exercise_id: exercise.exercise_id, repetitions: 8 }] }], [movement], now);
  assert.ok(!baseline.some(plan => /recently logged|recent training/i.test(plan.explanation)));
  assert.ok(completed.some(plan => plan.explanation.includes('Includes movements you recently logged:') &&
    plan.explanation.includes(exercise.name)));
  const limited = plans(pref({ injuries: ['Shoulder'] }));
  assert.ok(limited.every(plan => /saved exercise exclusions/.test(plan.explanation)));
  assert.ok(limited.every(plan => plan.exercises.every(item => !item.muscles.includes('shoulders'))));
});

test('ARANGCO flags a saved recommendation tied to an older profile snapshot', async () => {
  const answer = await arangcoAnswer([{ role: 'user', text: 'Explain my latest recommendations' }], {
    profile: async () => ({ updated_at: '2026-12-15T00:00:00Z' }),
    recommendation: async () => ({
      generated_at: '2026-12-16T00:00:00Z',
      content: { profile_updated_at: '2026-12-14T00:00:00Z', title: 'Old fixture workout' },
    }),
  });
  assert.match(answer.reply, /predate your current profile/);
  assert.doesNotMatch(answer.reply, /Old fixture workout/);
});

test('rerolls start another cycle and avoid the immediate prior workout when possible', () => {
  const plans = ['squat', 'row'].map(id => ({ exercises: [{ exercise_id: id, name: id }] }));
  const build = excluded => plans.filter(plan => !excluded.has(plan.exercises[0].exercise_id));
  let latest = plans.slice(0, 1);
  let seen = new Set(['squat', 'row']);
  for (let reroll = 0; reroll < 20; reroll++) {
    const batch = selectCyclingWorkoutBatch(build, seen, latest);
    assert.equal(batch.restarted, true);
    assert.equal(batch.options.length, 1);
    assert.notEqual(workoutSignature(batch.options[0]), workoutSignature(latest[0]));
    latest = batch.options;
    seen = new Set(batch.exerciseSeen);
  }
  const single = excluded => excluded.has('squat') ? [] : plans.slice(0, 1);
  assert.equal(workoutSignature(selectCyclingWorkoutBatch(single, seen, plans.slice(0, 1)).options[0]), 'squat');
});

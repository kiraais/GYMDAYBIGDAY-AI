import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { rankWorkouts } from '../ai/inference/models.js';
import { recommendOptions, selectCyclingWorkoutBatch, selectFreshWorkoutBatch, workoutSignature } from '../src/recommendation.js';
import { equipmentId, requiredEquipment } from '../public/equipment.js';
import { scheduleToday } from '../public/schedule-date.js';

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

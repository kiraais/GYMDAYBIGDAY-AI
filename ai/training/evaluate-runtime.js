// Evaluate the actual Express candidate generator and ranker on held-out synthetic profiles.
import { readFileSync } from 'node:fs';
import { rankWorkouts, workoutFeatures, modelVersion } from '../inference/models.js';
import { recommendOptions, selectWorkoutBatch, trainingSummary, workoutSignature } from '../../src/recommendation.js';
import { requiredEquipment } from '../../public/equipment.js';
import { levels } from '../../src/validation.js';

const read = name => JSON.parse(readFileSync(new URL('../datasets/' + name + '.v1.json', import.meta.url)));
const catalog = read('exercise').map(exercise => ({
  ...exercise, slug: exercise.id, equipment: exercise.equipment.join('+'),
  exercise_muscle_groups: [...exercise.primary.map(slug => [slug, true]), ...exercise.secondary.map(slug => [slug, false])]
    .map(([slug, is_primary]) => ({ is_primary, muscle_groups: { slug, name: slug } })),
}));
const fixtures = [...new Map(read('workout').filter(row => row.split === 'test').map(row => [row.group, row])).values()];
const now = Date.parse('2026-12-13T12:00:00Z');
const results = { rule: [], forest: [] };
if (!modelVersion) throw new Error('An activated model is required for the runtime comparison.');

function rubric(features, experience) {
  const [ratio, gap, missing, , , overlap, weekly, , sets, cardio, strength, endurance] = features;
  return Number(!missing && gap >= 0 && ratio <= 1 && ratio >= .65 &&
    (overlap <= .6 || weekly < 1) && (!strength || sets >= 2 && cardio <= .2) &&
    (!endurance || sets <= 3) && (experience > 0 || sets <= 3 || weekly === 0));
}

for (const row of fixtures) {
  const account = { display_name: 'Offline fixture', age_years: 25, weight_kg: 65, height_cm: 170,
    experience_level: levels[row.experience], workout_preferences: {
      objective: row.objective, equipment: ['none', ...row.available_equipment], minutes: row.preferred_minutes, frequency: row.frequency,
    } };
  const history = Array.from({ length: row.recent_sessions }, (_, i) => ({
    completed_at: new Date(now - i * 20 * 3600000).toISOString(),
    workout_entries: row.recent_muscles.flatMap(group => {
      const exercise = catalog.find(item => item.primary.includes(group));
      return exercise ? [{ exercise_id: exercise.id }] : [];
    }),
  }));
  const plans = recommendOptions(account, history, catalog, now);
  const summary = trainingSummary(history, catalog, now);
  const labels = new Map(plans.map(plan => [workoutSignature(plan),
    rubric(workoutFeatures(plan, account, summary, catalog), row.experience)]));
  for (const [method, ordered] of [['rule', plans], ['forest', rankWorkouts(plans, account, history, catalog)]]) {
    const { options, seen } = selectWorkoutBatch(ordered, new Set(), new Set());
    const reroll = selectWorkoutBatch(ordered, new Set(options.map(workoutSignature)), new Set(seen)).options;
    const overlaps = options.flatMap((a, i) => options.slice(i + 1).map(b => {
      const left = new Set(a.exercises.map(item => item.exercise_id));
      const right = new Set(b.exercises.map(item => item.exercise_id));
      return 1 - [...left].filter(id => right.has(id)).length / new Set([...left, ...right]).size;
    }));
    const dcg = values => values.reduce((total, value, i) => total + value / Math.log2(i + 2), 0);
    const positive = options.map(plan => labels.get(workoutSignature(plan)));
    const exerciseIds = options.flatMap(plan => plan.exercises.map(exercise => exercise.exercise_id));
    const uniqueExercises = new Set(exerciseIds).size;
    const ideal = [...labels.values()].sort((a, b) => b - a).slice(0, options.length);
    results[method].push({
      duplicateWorkouts: options.length - new Set(options.map(workoutSignature)).size,
      duplicateTitles: options.length - new Set(options.map(plan => plan.title)).size,
      uniqueExercises,
      repetitionRate: 1 - uniqueExercises / exerciseIds.length,
      precisionAt3: positive.reduce((sum, value) => sum + value, 0) / options.length,
      ndcgAt3: dcg(positive) / (dcg(ideal) || 1),
      durationCompliance: options.filter(plan => plan.estimated_minutes <= row.preferred_minutes).length / options.length,
      equipmentCompliance: options.filter(plan => plan.exercises.every(item =>
        requiredEquipment(item.equipment).every(id => account.workout_preferences.equipment.includes(id)))).length / options.length,
      exerciseDiversity: overlaps.reduce((sum, value) => sum + value, 0) / Math.max(1, overlaps.length),
      freshReroll: Number(reroll.every(plan => !options.some(option => workoutSignature(option) === workoutSignature(plan)))),
    });
  }
}
const averages = rows => Object.fromEntries(Object.keys(rows[0]).map(key =>
  [key, rows.reduce((sum, row) => sum + row[key], 0) / rows.length]));
console.log(JSON.stringify({ version: modelVersion, syntheticProfiles: fixtures.length,
  baseline: averages(results.rule), ranked: averages(results.forest) }, null, 2));

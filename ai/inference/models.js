import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { requiredEquipment, cardioEquipment } from '../../public/equipment.js';
import { trainingSummary } from '../../src/recommendation.js';
import { levels } from '../../src/validation.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const parse = path => JSON.parse(read(path));
const hash = value => createHash('sha256').update(value).digest('hex');
const featureNames = ['durationRatio', 'levelGap', 'missingEquipment', 'gearRatio', 'muscleCount',
  'recentOverlap', 'weeklyLoad', 'exerciseCount', 'setsPerExercise', 'cardioRatio', 'strengthGoal', 'enduranceGoal'];

function loadRelease() {
  try {
    const activation = parse('models/active.json');
    if (!['arangco-v1', 'arangco-v2'].includes(activation.version)) return null;
    const revision = activation.version.at(-1);
    const bytes = read('models/arangco.v' + revision + '.json');
    const evaluation = parse('evaluation/arangco.v' + revision + '.json');
    const model = JSON.parse(bytes);
    if (hash(bytes) !== evaluation.model_sha256 || activation.sha256 !== evaluation.model_sha256 ||
        activation.version !== model.version || model.version !== evaluation.version ||
        model.workout.features.join() !== featureNames.join()) return null;
    for (const name of ['fitness.v' + revision + '.json', 'application.v' + revision + '.json',
      'intents.v' + revision + '.json', 'exercise.v1.json', 'workout.v1.json']) {
      if (hash(read('datasets/' + name)) !== evaluation.datasets[name]) return null;
    }
    const knowledge = [...parse('datasets/fitness.v' + revision + '.json'), ...parse('datasets/application.v' + revision + '.json')]
      .filter(item => item.approval === 'approved');
    if (knowledge.map(item => item.id).join() !== model.chat.retrieval.ids.join()) return null;
    return { model, evaluation, knowledge };
  } catch {
    return null;
  }
}

const release = loadRelease();
export const modelVersion = release?.model.version ?? null;
export const modelReport = () => release ? { ...release.evaluation, state: 'active' } : { state: 'unavailable' };
const catalogSource = { title: 'GYMDAYBIGDAY AI exercise catalog', url: '/' };
export const exerciseSource = () => catalogSource;

function vectorize(text, model) {
  const tokens = text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
  const values = new Map();
  function add(term) {
    if (!Object.hasOwn(model.vocab, term)) return;
    const index = model.vocab[term];
    values.set(index, (values.get(index) ?? 0) + model.idf[index]);
  }
  for (const [i, token] of tokens.entries()) {
    add(token);
    if (i) add(tokens[i - 1] + ' ' + token);
  }
  const length = Math.sqrt([...values.values()].reduce((sum, value) => sum + value ** 2, 0)) || 1;
  return new Map([...values].map(([index, value]) => [index, value / length]));
}

export function classify(text) {
  if (!release) return { intent: 'unavailable', confidence: 0 };
  const model = release.model.chat;
  const vector = vectorize(text, model.vector);
  if (!vector.size) return { intent: 'unknown', confidence: 0 };
  const logits = model.weights.map((weights, i) =>
    [...vector].reduce((sum, [index, value]) => sum + value * weights[index], model.intercept[i]));
  const peak = Math.max(...logits);
  const confidence = 1 / logits.reduce((sum, score) => sum + Math.exp(score - peak), 0);
  return { intent: confidence >= model.threshold ? model.classes[logits.indexOf(peak)] : 'unknown', confidence };
}

export function retrieve(text, topic) {
  if (!release) return null;
  const retrieval = release.model.chat.retrieval;
  const query = vectorize(text, retrieval.vector);
  let answer = null;
  let best = 0;
  for (const [index, item] of release.knowledge.entries()) {
    if (item.topic !== topic) continue;
    const similarity = retrieval.documents[index].reduce((sum, [term, weight]) => sum + weight * (query.get(term) ?? 0), 0);
    if (similarity > best) {
      best = similarity;
      answer = item;
    }
  }
  return best >= retrieval.threshold ? answer : null;
}

export function workoutFeatures(plan, account, summary, catalog) {
  const preferences = account.workout_preferences;
  const gear = new Set(preferences.equipment ?? []);
  const needs = new Set(plan.exercises.flatMap(item => requiredEquipment(item.equipment)).filter(id => id !== 'none'));
  const recent = new Set(catalog.flatMap(exercise => (exercise.exercise_muscle_groups ?? [])
    .map(link => link.muscle_groups).filter(group => group && summary.recent.has(group.slug)).map(group => group.name)));
  const count = plan.exercises.length;
  return [
    plan.estimated_minutes / preferences.minutes,
    levels.indexOf(account.experience_level) - levels.indexOf(plan.difficulty),
    [...needs].filter(id => !gear.has(id)).length,
    plan.exercises.filter(item => requiredEquipment(item.equipment).some(id => id !== 'none')).length / count,
    plan.muscles.length,
    plan.muscles.filter(muscle => recent.has(muscle)).length / Math.max(1, plan.muscles.length),
    summary.sessions / preferences.frequency,
    count,
    plan.exercises.reduce((total, item) => total + item.sets, 0) / count,
    plan.exercises.filter(item => requiredEquipment(item.equipment).some(id => cardioEquipment.has(id))).length / count,
    Number(['Strength Improvement', 'Muscle Building'].includes(preferences.objective)),
    Number(['Weight Management', 'Endurance Improvement'].includes(preferences.objective)),
  ];
}

function predict(trees, features) {
  return trees.reduce((sum, tree) => {
    let node = tree[0];
    while (node[0] >= 0) {
      const [feature, cut, left, right] = node;
      node = tree[features[feature] <= cut ? left : right];
    }
    return sum + node[4];
  }, 0) / trees.length;
}

export function rankWorkouts(plans, account, history, catalog, active = release?.model.workout) {
  if (!active?.trees?.length) return plans;
  const summary = trainingSummary(history, catalog);
  return plans.map((plan, index) => ({
    plan, score: predict(active.trees, workoutFeatures(plan, account, summary, catalog)) - index / (plans.length * 20),
  })).sort((a, b) => b.score - a.score).map(item => item.plan);
}

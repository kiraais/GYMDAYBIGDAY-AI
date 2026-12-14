import { cardioEquipment, equipmentLabel, requiredEquipment } from '../public/equipment.js';
import { exercisePreferences, primaryMuscles, timedExercise } from '../public/exercise-preferences.js';

import { InputError, levels, profile } from './validation.js';

const prescriptions = {
  'Weight Management': { sets: 2, reps: 12, seconds: 25, rest: 45 },
  'Muscle Building': { sets: 3, reps: 10, seconds: 30, rest: 75 },
  'Strength Improvement': { sets: 3, reps: 6, seconds: 20, rest: 100 },
  'General Fitness': { sets: 2, reps: 10, seconds: 25, rest: 60 },
  'Endurance Improvement': { sets: 2, reps: 15, seconds: 35, rest: 45 },
};
const groupArea = {
  quadriceps: 'lower', glutes: 'lower', hamstrings: 'lower', calves: 'lower', adductors: 'lower',
  core: 'core', 'lower-back': 'core', chest: 'push', triceps: 'push', shoulders: 'push',
  'upper-back': 'pull', biceps: 'pull',
};
const score = { variety: 5, fresh: 4, recent: 3, strength: 2, endurance: 2 };
export const VERSION = 'rules-v10';
const MAX_OPTIONS = 36;
const MAX_SEARCH_CANDIDATES = 300;

export function groups(exercise) {
  return [...exercise.exercise_muscle_groups]
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
    .map(link => link.muscle_groups).filter(Boolean);
}

export function trainingSummary(history, catalog, now = Date.now()) {
  const exercises = new Map(catalog.map(exercise => [exercise.id, exercise]));
  const recent = new Map();
  const completedExercises = new Set();
  let sessions = 0;
  let loadedSets = 0;
  for (const workout of history) {
    const hours = (now - Date.parse(workout.completed_at)) / 3600000;
    if (!Number.isFinite(hours) || hours < 0 || hours > 168) continue;
    sessions += 1;
    for (const entry of workout.workout_entries) {
      if (entry.repetitions > 0 || entry.duration_seconds > 0) completedExercises.add(entry.exercise_id);
      const loaded = Number(entry.weight_kg) > 0;
      if (loaded) loadedSets += 1;
      if (hours > 48) continue;
      const exercise = exercises.get(entry.exercise_id);
      if (!exercise) continue;
      for (const group of groups(exercise)) {
        recent.set(group.slug, (recent.get(group.slug) ?? 0) + (loaded ? 1.5 : 1));
      }
    }
  }
  return { recent, sessions, loadedSets, completedExercises };
}

export function recommendOptions(rawProfile, history, catalog, now, excludedIds) {
  let current;
  try {
    current = profile(rawProfile ?? {});
  } catch {
    throw new InputError('Complete your fitness profile before generating a workout.', 422);
  }

  const { objective, frequency, minutes, injuries } = current.workout_preferences;
  const { recent, sessions, loadedSets, completedExercises } = trainingSummary(history, catalog, now);
  const { eligible: compatible, unresolved } = exercisePreferences(current, catalog, completedExercises);
  if (unresolved.length) {
    throw new InputError('Use catalog exercise or muscle names for exclusions in your profile. Review: ' + unresolved.join(', '), 422);
  }
  if (!compatible.length) throw new InputError('No catalog exercises match your experience, equipment, and exclusions.', 422);
  const eligible = excludedIds ? compatible.filter(exercise => !excludedIds.has(exercise.id)) : compatible;
  if (!eligible.length) return [];

  const prescription = prescriptions[objective];
  const conservative = current.experience_level === 'beginner' || sessions >= frequency || loadedSets >= 18;
  const longSession = minutes >= 45;
  const baseSets = conservative ? Math.min(2, prescription.sets) : prescription.sets;
  const sets = baseSets + (longSession ? 1 : 0);
  const maxExercises = longSession ? Math.min(20, Math.ceil(minutes / 6)) : 8;
  const muscleMap = new Map(eligible.map(exercise => [exercise.id, groups(exercise)]));
  const recentLoad = new Map(eligible.map(exercise => [exercise.id,
    muscleMap.get(exercise.id).reduce((sum, muscle) => sum + (recent.get(muscle.slug) ?? 0), 0)]));
  const cardioIds = new Set(eligible.filter(exercise =>
    requiredEquipment(exercise.equipment).some(id => cardioEquipment.has(id))).map(exercise => exercise.id));
  function buildPlan(candidates, familiar = new Set()) {
    const selected = [];
    const areas = new Set();
    const remaining = [...candidates];
    let secondsUsed = longSession ? 600 : minutes >= 10 ? 180 : 90;
    while (remaining.length && selected.length < maxExercises) {
      const rank = exercise => {
        const muscles = muscleMap.get(exercise.id);
        const area = groupArea[muscles[0]?.slug];
        const load = recentLoad.get(exercise.id);
        const strength = objective === 'Strength Improvement' || objective === 'Muscle Building';
        const endurance = objective === 'Endurance Improvement' || objective === 'Weight Management';
        return (area && !areas.has(area) ? score.variety : 0) + (load ? 0 : score.fresh) -
          Math.min(12, load * score.recent) + (completedExercises.has(exercise.id) ? 1 : 0) +
          (strength && exercise.equipment !== 'none' ? score.strength : 0) +
          (endurance && exercise.equipment === 'none' ? score.endurance : 0) +
          (objective === 'Endurance Improvement' && cardioIds.has(exercise.id) ? score.endurance : 0) -
          (familiar.has(exercise.id) ? 6 : 0);
      };
      remaining.sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
      const exercise = remaining.shift();
      const cardio = cardioIds.has(exercise.id);
      const timed = timedExercise(exercise);
      const work = cardio ? (longSession ? 180 : 60) : timed ? prescription.seconds : prescription.reps * 3;
      const rest = prescription.rest + (longSession && !cardio ? 45 + Math.max(0, minutes - 90) : 0);
      const transition = longSession ? 60 : 15;
      const budget = minutes * 60 - secondsUsed;
      const possibleSets = Math.min(sets, Math.floor((budget + rest - transition) / (work + rest)));
      if (possibleSets < 1) continue;
      secondsUsed += transition + work * possibleSets + rest * (possibleSets - 1);
      const muscles = muscleMap.get(exercise.id);
      const area = groupArea[muscles[0]?.slug];
      if (area) areas.add(area);
      selected.push({
        exercise_id: exercise.id, name: exercise.name, equipment: exercise.equipment, difficulty: exercise.difficulty,
        muscles: primaryMuscles(exercise).map(muscle => muscle.name), sets: possibleSets,
        reps: timed ? null : prescription.reps, seconds: timed ? work : null, rest_seconds: rest,
      });
    }
    if (!selected.length) return null;

    const primaryCounts = new Map();
    for (const exercise of selected) {
      for (const muscle of exercise.muscles) primaryCounts.set(muscle, (primaryCounts.get(muscle) ?? 0) + 1);
    }
    const muscles = [...primaryCounts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    const equipmentUsed = [...new Set(selected.flatMap(exercise => requiredEquipment(exercise.equipment)))]
      .filter(id => id !== 'none').map(equipmentLabel);
    const gear = equipmentUsed.slice(0, 2).join(' & ') || 'Bodyweight';
    const focus = areas.size >= 4 ? 'Full-Body' : muscles.slice(0, 2).join(' & ') || 'Mixed Movement';
    const style = { 'General Fitness': 'Conditioning', 'Muscle Building': 'Muscle Building',
      'Strength Improvement': 'Strength', 'Weight Management': 'Circuit', 'Endurance Improvement': 'Endurance' }[objective];
    const demonstrated = selected.filter(exercise => completedExercises.has(exercise.exercise_id)).map(exercise => exercise.name);
    const explanation = [
      'Matches your ' + current.experience_level + ' experience and ' + objective.toLowerCase() +
        ' goal within your ' + minutes + '-minute session.',
      equipmentUsed.length ? 'Uses your available equipment: ' + equipmentUsed.join(', ') + '.' : 'Uses bodyweight only.',
      (injuries.length || current.training_constraints) && 'Respects your saved exercise exclusions.',
      demonstrated.length > 0 && 'Includes movements you recently logged: ' + demonstrated.slice(0, 3).join(', ') + '.',
      recent.size > 0 && 'Recent training helped shape the exercise ranking.',
    ].filter(Boolean).join(' ');
    return {
      title: (focus + ' ' + gear + ' ' + style).slice(0, 100).trim(), objective,
      preferred_minutes: minutes,
      difficulty: levels.findLast(level => selected.some(exercise => exercise.difficulty === level)),
      estimated_minutes: Math.ceil(secondsUsed / 60),
      muscles,
      exercises: selected,
      explanation,
      duration_note: secondsUsed < minutes * 50
        ? 'Matching exercises fill ' + Math.ceil(secondsUsed / 60) + ' of your preferred ' + minutes + ' minutes.' : null,
      recovery: recent.size
        ? 'Recently logged groups include ' + [...recent.keys()].join(', ') + '. Choose lighter work or rest if those areas still feel fatigued.'
        : 'Start comfortably, leave time for a gentle warm-up, and adjust your next session based on how you feel.',
    };
  }

  const first = buildPlan(eligible);
  if (!first && excludedIds?.size) return [];
  if (!first) throw new InputError('No suitable workout fits your preferred duration.', 422);
  const plans = [first];
  const signature = workoutSignature;
  const seen = new Set([signature(first)]);
  const familiar = new Set(first.exercises.map(exercise => exercise.exercise_id));
  for (let index = 0; index < 2; index++) {
    const alternative = buildPlan(eligible, familiar);
    if (!alternative || seen.has(signature(alternative))) break;
    plans.push(alternative);
    seen.add(signature(alternative));
    alternative.exercises.forEach(exercise => familiar.add(exercise.exercise_id));
  }
  const queue = [{ excluded: [], plan: first }];
  const searched = new Set();
  for (let index = 0; index < queue.length && searched.size < MAX_SEARCH_CANDIDATES; index += 1) {
    const { excluded, plan } = queue[index];
    for (const exercise of plan.exercises) {
      const nextExcluded = [...excluded, exercise.exercise_id].sort();
      const searchKey = nextExcluded.join(',');
      if (searched.has(searchKey)) continue;
      searched.add(searchKey);
      const alternative = buildPlan(eligible.filter(item => !nextExcluded.includes(item.id)));
      if (alternative) {
        queue.push({ excluded: nextExcluded, plan: alternative });
        const key = signature(alternative);
        if (!seen.has(key)) {
          seen.add(key);
          plans.push(alternative);
          if (plans.length === MAX_OPTIONS) return plans;
        }
      }
      if (searched.size === MAX_SEARCH_CANDIDATES) break;
    }
  }
  return plans;
}

export function workoutSignature(plan) {
  return plan.exercises.map(exercise => exercise.exercise_id).sort().join(',');
}

export function selectFreshWorkoutBatch(buildRankedPlans, previouslyShown) {
  const excluded = new Set(previouslyShown);
  const options = [];
  let ranked = buildRankedPlans(excluded);
  const first = ranked[0];
  const coverage = new Set(ranked.flatMap(plan => plan.exercises.map(exercise => exercise.exercise_id))).size;
  // Reserve enough movements for a different workout when the catalog can support one.
  const target = first ? Math.max(1, Math.min(3, Math.floor(coverage / first.exercises.length) - 1)) : 0;
  for (let position = 0; position < target; position++) {
    const [best] = ranked;
    if (!best) break;
    const title = (best.exercises.slice(0, 2).map(exercise => exercise.name).join(' & ') + ' Workout').slice(0, 100);
    options.push({ ...best, title });
    for (const exercise of best.exercises) excluded.add(exercise.exercise_id);
    if (position + 1 < target) ranked = buildRankedPlans(excluded);
  }
  return { options, exerciseSeen: [...excluded] };
}

export function selectCyclingWorkoutBatch(buildRankedPlans, previouslyShown, previousOptions) {
  const fresh = selectFreshWorkoutBatch(buildRankedPlans, previouslyShown);
  if (fresh.options.length) return fresh;

  const previousIds = new Set(previousOptions.flatMap(plan => plan.exercises.map(exercise => exercise.exercise_id)));
  const aroundPrevious = selectFreshWorkoutBatch(buildRankedPlans, previousIds);
  if (aroundPrevious.options.length) return { ...aroundPrevious, restarted: true };

  const previousSignatures = new Set(previousOptions.map(workoutSignature));
  const restart = selectFreshWorkoutBatch(excluded => {
    const ranked = buildRankedPlans(excluded);
    const different = ranked.filter(plan => !previousSignatures.has(workoutSignature(plan)));
    return different.length ? different : ranked;
  }, new Set());
  return { ...restart, restarted: true };
}

export function selectWorkoutBatch(plans, displayed, seen, diversity = 0.6) {
  const unique = new Map();
  plans.forEach((plan, rank) => {
    const signature = workoutSignature(plan);
    if (!unique.has(signature) && !displayed.has(signature)) {
      unique.set(signature, { plan, rank, signature, ids: new Set(signature.split(',')) });
    }
  });
  const available = [...unique.values()];
  const fresh = available.filter(candidate => !seen.has(candidate.signature));
  const options = [];
  const nextSeen = new Set(seen);
  const previousIds = new Set([...displayed].flatMap(id => id.split(',')));
  const overlap = (left, right) => [...left].filter(id => right.has(id)).length;
  const similarity = (left, right) => {
    const common = overlap(left, right);
    return common / (left.size + right.size - common);
  };
  const weight = Number.isFinite(diversity) ? Math.max(0, Math.min(1, diversity)) : 0.6;
  function take(candidates) {
    while (options.length < 3 && candidates.length) {
      const used = new Set(options.flatMap(option => [...option.ids]));
      const suitable = candidates.filter(candidate => options.every(option => similarity(candidate.ids, option.ids) < 0.9));
      if (!suitable.length) break;
      const score = candidate => candidate.rank / Math.max(1, plans.length) +
        weight * (overlap(candidate.ids, used) + 0.5 * overlap(candidate.ids, previousIds)) / candidate.ids.size;
      const selected = suitable.reduce((best, candidate) => score(candidate) < score(best) ? candidate : best);
      candidates.splice(candidates.indexOf(selected), 1);
      options.push(selected);
      nextSeen.add(selected.signature);
    }
  }
  take(fresh);
  if (options.length < 3 && available.length > options.length) {
    nextSeen.clear();
    for (const option of options) nextSeen.add(option.signature);
    for (const signature of displayed) nextSeen.add(signature);
    take(available.filter(candidate => !nextSeen.has(candidate.signature)));
  }
  const titles = new Set();
  const named = options.map(({ plan, ids }, index) => {
    if (!titles.has(plan.title) && options.filter(option => option.plan.title === plan.title).length === 1) {
      titles.add(plan.title);
      return plan;
    }
    const others = new Set(options.flatMap((option, position) => position === index ? [] : [...option.ids]));
    const ordered = [...plan.exercises].sort((a, b) => Number(others.has(a.exercise_id)) - Number(others.has(b.exercise_id)));
    const title = ordered.map(exercise => (exercise.name + ' Workout').slice(0, 100))
      .find(name => !titles.has(name)) ?? (ordered.slice(0, 2).map(item => item.name).join(' & ') + ' Workout').slice(0, 100);
    titles.add(title);
    return { ...plan, title };
  });
  return { options: named, seen: [...nextSeen] };
}

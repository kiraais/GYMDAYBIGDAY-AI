import { cardioEquipment, requiredEquipment } from '../public/equipment.js';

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
export const VERSION = 'rules-v4';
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
  let sessions = 0;
  let loadedSets = 0;
  for (const workout of history) {
    const hours = (now - Date.parse(workout.completed_at)) / 3600000;
    if (hours < 0 || hours > 168) continue;
    sessions += 1;
    for (const entry of workout.workout_entries) {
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
  return { recent, sessions, loadedSets };
}

export function recommendOptions(rawProfile, history, catalog, now) {
  let current;
  try {
    current = profile(rawProfile ?? {});
  } catch {
    throw new InputError('Complete your fitness profile before generating a workout.', 422);
  }

  const { objective, equipment, frequency, minutes } = current.workout_preferences;
  const { recent, sessions, loadedSets } = trainingSummary(history, catalog, now);
  const eligible = catalog.filter(exercise => {
    const level = levels.indexOf(exercise.difficulty);
    return level >= 0 && level <= levels.indexOf(current.experience_level) &&
      requiredEquipment(exercise.equipment).every(id => equipment.includes(id));
  });
  if (!eligible.length) throw new InputError('No catalog exercises match your experience and equipment.', 422);

  const prescription = prescriptions[objective];
  const conservative = current.experience_level === 'beginner' || sessions >= frequency || loadedSets >= 18;
  const sets = conservative ? Math.min(2, prescription.sets) : prescription.sets;
  const muscleMap = new Map(eligible.map(exercise => [exercise.id, groups(exercise)]));
  const recentLoad = new Map(eligible.map(exercise => [exercise.id,
    muscleMap.get(exercise.id).reduce((sum, muscle) => sum + (recent.get(muscle.slug) ?? 0), 0)]));
  function buildPlan(candidates) {
    const selected = [];
    const areas = new Set();
    const remaining = [...candidates];
    let secondsUsed = minutes >= 10 ? 180 : 90;
    while (remaining.length && selected.length < 5) {
      const rank = exercise => {
        const muscles = muscleMap.get(exercise.id);
        const area = groupArea[muscles[0]?.slug];
        const load = recentLoad.get(exercise.id);
        const strength = objective === 'Strength Improvement' || objective === 'Muscle Building';
        const endurance = objective === 'Endurance Improvement' || objective === 'Weight Management';
        return (area && !areas.has(area) ? score.variety : 0) + (load ? 0 : score.fresh) -
          Math.min(12, load * score.recent) + (strength && exercise.equipment !== 'none' ? score.strength : 0) +
          (endurance && exercise.equipment === 'none' ? score.endurance : 0);
      };
      remaining.sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
      const exercise = remaining.shift();
      const cardio = requiredEquipment(exercise.equipment).some(id => cardioEquipment.has(id));
      const timed = cardio || ['forearm-plank', 'side-plank', 'jump-rope-interval', 'battle-rope-waves', 'foam-roll-calves'].includes(exercise.slug);
      const work = cardio ? 60 : timed ? prescription.seconds : prescription.reps * 3;
      const rest = prescription.rest;
      const budget = minutes * 60 - secondsUsed;
      const possibleSets = Math.min(sets, Math.floor((budget + rest - 15) / (work + rest)));
      if (possibleSets < 1) continue;
      secondsUsed += 15 + work * possibleSets + rest * (possibleSets - 1);
      const muscles = muscleMap.get(exercise.id);
      areas.add(groupArea[muscles[0]?.slug]);
      selected.push({
        exercise_id: exercise.id, name: exercise.name, equipment: exercise.equipment, difficulty: exercise.difficulty,
        muscles: muscles.map(muscle => muscle.name), sets: possibleSets,
        reps: timed ? null : prescription.reps, seconds: timed ? work : null, rest_seconds: rest,
        alternatives: eligible.filter(candidate => candidate.id !== exercise.id &&
          muscleMap.get(candidate.id).some(muscle => muscles.some(other => muscle.slug === other.slug)))
          .slice(0, 2).map(candidate => ({ exercise_id: candidate.id, name: candidate.name })),
      });
    }
    if (!selected.length) return null;

    return {
      title: objective + ' workout', objective,
      difficulty: levels.findLast(level => selected.some(exercise => exercise.difficulty === level)),
      estimated_minutes: Math.ceil(secondsUsed / 60),
      muscles: [...new Set(selected.flatMap(exercise => exercise.muscles))],
      exercises: selected,
      explanation: 'Exercises match your equipment and experience. The plan favors varied movement and muscles with fewer recent sets. ' +
        (sessions ? 'You logged ' + sessions + ' sessions in the past week against a preference of ' + frequency + '.' : 'There are no recent sessions to guide the plan.'),
      recovery: recent.size
        ? 'Recently logged groups include ' + [...recent.keys()].join(', ') + '. Choose lighter work or rest if those areas still feel fatigued.'
        : 'Start comfortably, leave time for a gentle warm-up, and adjust your next session based on how you feel.',
    };
  }

  const first = buildPlan(eligible);
  if (!first) throw new InputError('No suitable workout fits your preferred duration.', 422);
  const plans = [first];
  const signature = workoutSignature;
  const seen = new Set([signature(first)]);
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
          plans.push({ ...alternative, title: objective + ' alternative ' + plans.length });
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

export function selectWorkoutBatch(plans, displayed, seen, random = Math.random) {
  const available = plans.filter(plan => !displayed.has(workoutSignature(plan)));
  const fresh = available.filter(plan => !seen.has(workoutSignature(plan)));
  const options = [];
  const nextSeen = new Set(seen);
  function take(candidates) {
    while (options.length < 3 && candidates.length) {
      const index = Math.floor(random() * Math.min(5, candidates.length));
      const [plan] = candidates.splice(index, 1);
      options.push(plan);
      nextSeen.add(workoutSignature(plan));
    }
  }
  take(fresh);
  if (options.length < 3 && available.length > options.length) {
    nextSeen.clear();
    const chosen = new Set(options.map(workoutSignature));
    for (const signature of chosen) nextSeen.add(signature);
    for (const signature of displayed) nextSeen.add(signature);
    take(available.filter(plan => !nextSeen.has(workoutSignature(plan))));
  }
  return { options, seen: [...nextSeen] };
}

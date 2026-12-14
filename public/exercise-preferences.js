import { cardioEquipment, requiredEquipment } from './equipment.js';

export const primaryMuscles = exercise => (exercise.exercise_muscle_groups ?? [])
  .filter(link => link.is_primary).map(link => link.muscle_groups).filter(Boolean);

export const timedExercise = exercise => exercise.exercise_type ? exercise.exercise_type === 'timed' :
  requiredEquipment(exercise.equipment).some(id => cardioEquipment.has(id)) ||
  ['forearm-plank', 'side-plank', 'jump-rope-interval', 'battle-rope-waves', 'foam-roll-calves'].includes(exercise.slug);

const normalize = value => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const contains = (value, term) => (' ' + value + ' ').includes(' ' + term + ' ');
const levels = ['beginner', 'intermediate', 'advanced'];

// Match catalog names and all muscle links, including secondary loading.
const limitations = {
  Knee: /\b(knees?|quadriceps|quads?|squats?|lunges?|step ups?|stairs?|leg (press|extension|curl)|hamstring curl|bike|cycling|elliptical|rowing|bird dog|kneeling|running|sprint)\b/,
  'Lower Back': /\b(lower back|lumbar|spinal|erector|deadlift|hinge|good morning|bent over|row|rowing|squat|swing|back extension|crunch|sit up|twist|hip thrust|bridge|leg press|overhead|plank|superman)\b/,
  Shoulder: /\b(shoulders?|deltoids?|delts?|rotator cuff|chest|upper back|lats?|push ups?|pull ups?|chin ups?|plank|press|fly|row|rowing|pulldown|dip|overhead|lateral raise|front raise|bird dog|air bike|battle rope|burpee|crawl)\b/,
  'Wrist/Ankle': /\b(wrists?|ankles?|forearms?|calves|calf|push ups?|pull ups?|chin ups?|plank|press|row|rowing|dip|crawl|bird dog|burpee|grip|curl|squat|lunge|step|stair|walk|running|sprint|bike|elliptical|dumbbell|barbell|kettlebell|rope|deadlift)\b/,
};
export const injuryTags = Object.keys(limitations);

export function exercisePreferences(account, catalog, completedAdvanced) {
  const terms = (account?.training_constraints ?? '').split(/[,;\n]+/).map(normalize).filter(Boolean);
  const tags = exercise => [exercise.name, exercise.slug, ...(exercise.exercise_muscle_groups ?? [])
    .flatMap(({ muscle_groups: group }) => group ? [group.name, group.slug] : [])]
    .filter(Boolean).map(normalize);
  const catalogTags = catalog.flatMap(tags);
  const unresolved = terms.filter(term => !catalogTags.some(tag => contains(tag, term)));
  const equipment = new Set(['none', ...(account?.workout_preferences?.equipment ?? [])]);
  const injuries = account?.workout_preferences?.injuries ?? [];
  const eligible = unresolved.length ? [] : catalog.filter(exercise => {
    if (injuries.length) {
      const movement = tags(exercise).join(' ');
      if (/\b(jump\w*|plyometric\w*|burpees?|sprints?|hops?|bounding|box jumps?)\b/.test(movement) ||
          injuries.some(area => !injuryTags.includes(area) || limitations[area].test(movement))) return false;
    }
    const level = levels.indexOf(exercise.difficulty);
    if (exercise.difficulty === 'advanced' && completedAdvanced &&
        (!(account?.age_years >= 18) || !completedAdvanced.has(exercise.id))) return false;
    return !exercise.archived_at && level >= 0 && level <= levels.indexOf(account?.experience_level) &&
      requiredEquipment(exercise.equipment).every(id => equipment.has(id)) &&
      !terms.some(term => tags(exercise).some(tag => contains(tag, term)));
  });
  return { eligible, unresolved };
}

export function swapExercise(catalog, account, exerciseId, used = []) {
  const exercise = catalog.find(item => item.id === exerciseId);
  if (!exercise) return null;
  const primary = new Set(primaryMuscles(exercise).map(group => group.slug));
  return exercisePreferences(account, catalog, new Set()).eligible.find(candidate =>
    candidate.id !== exerciseId && !used.includes(candidate.id) &&
    timedExercise(candidate) === timedExercise(exercise) &&
    primaryMuscles(candidate).some(group => primary.has(group.slug))) ?? null;
}

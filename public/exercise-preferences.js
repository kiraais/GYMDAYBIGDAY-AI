import { cardioEquipment, requiredEquipment } from './equipment.js';

export const primaryMuscles = exercise => (exercise.exercise_muscle_groups ?? [])
  .filter(link => link.is_primary).map(link => link.muscle_groups).filter(Boolean);

export const timedExercise = exercise => exercise.exercise_type ? exercise.exercise_type === 'timed' :
  requiredEquipment(exercise.equipment).some(id => cardioEquipment.has(id)) ||
  ['forearm-plank', 'side-plank', 'jump-rope-interval', 'battle-rope-waves', 'foam-roll-calves'].includes(exercise.slug);

const normalize = value => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const contains = (value, term) => (' ' + value + ' ').includes(' ' + term + ' ');
const levels = ['beginner', 'intermediate', 'advanced'];

export function exercisePreferences(account, catalog) {
  const terms = (account?.training_constraints ?? '').split(/[,;\n]+/).map(normalize).filter(Boolean);
  const tags = exercise => [exercise.name, exercise.slug, ...(exercise.exercise_muscle_groups ?? [])
    .flatMap(({ muscle_groups: group }) => group ? [group.name, group.slug] : [])]
    .filter(Boolean).map(normalize);
  const catalogTags = catalog.flatMap(tags);
  const unresolved = terms.filter(term => !catalogTags.some(tag => contains(tag, term)));
  const equipment = new Set(['none', ...(account?.workout_preferences?.equipment ?? [])]);
  const eligible = unresolved.length ? [] : catalog.filter(exercise => {
    const level = levels.indexOf(exercise.difficulty);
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
  return exercisePreferences(account, catalog).eligible.find(candidate =>
    candidate.id !== exerciseId && !used.includes(candidate.id) &&
    timedExercise(candidate) === timedExercise(exercise) &&
    primaryMuscles(candidate).some(group => primary.has(group.slug))) ?? null;
}

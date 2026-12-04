insert into public.muscle_groups (slug, name) values
  ('quadriceps', 'Quadriceps'), ('glutes', 'Glutes'),
  ('hamstrings', 'Hamstrings'), ('chest', 'Chest'),
  ('triceps', 'Triceps'), ('shoulders', 'Shoulders'),
  ('core', 'Core'), ('upper-back', 'Upper back'), ('biceps', 'Biceps')
on conflict (slug) do nothing;

insert into public.exercises (slug, name, instructions, equipment, difficulty) values
  ('bodyweight-squat', 'Bodyweight squat', 'Bend the hips and knees, then stand up with control.', 'none', 'beginner'),
  ('push-up', 'Push-up', 'Lower your chest toward the floor, then press back up.', 'none', 'intermediate'),
  ('glute-bridge', 'Glute bridge', 'Lie with knees bent and raise your hips, then lower slowly.', 'none', 'beginner'),
  ('forearm-plank', 'Forearm plank', 'Support yourself on forearms and toes and hold your torso steady.', 'none', 'beginner'),
  ('dumbbell-row', 'Dumbbell row', 'Hinge at the hips and draw the dumbbell toward your ribs.', 'dumbbell', 'beginner'),
  ('dumbbell-shoulder-press', 'Dumbbell shoulder press', 'Press the weights overhead and return them to shoulder height.', 'dumbbells', 'intermediate')
on conflict (slug) do nothing;

insert into public.exercise_muscle_groups (exercise_id, muscle_group_id, is_primary)
select e.id, m.id, mapping.is_primary
from (values
  ('bodyweight-squat', 'quadriceps', true), ('bodyweight-squat', 'glutes', false),
  ('push-up', 'chest', true), ('push-up', 'triceps', false), ('push-up', 'shoulders', false),
  ('glute-bridge', 'glutes', true), ('glute-bridge', 'hamstrings', false),
  ('forearm-plank', 'core', true), ('dumbbell-row', 'upper-back', true),
  ('dumbbell-row', 'biceps', false),
  ('dumbbell-shoulder-press', 'shoulders', true), ('dumbbell-shoulder-press', 'triceps', false)
) as mapping(exercise_slug, muscle_slug, is_primary)
join public.exercises e on e.slug = mapping.exercise_slug
join public.muscle_groups m on m.slug = mapping.muscle_slug
on conflict (exercise_id, muscle_group_id) do nothing;

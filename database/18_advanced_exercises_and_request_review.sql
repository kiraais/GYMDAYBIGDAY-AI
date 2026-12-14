begin;

alter table public.exercise_requests
  add column reviewed_by uuid references auth.users(id) on delete set null,
  add column reviewed_at timestamptz;

create function public.gdbd_stamp_exercise_review()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if old.status = 'pending' and new.status in ('approved', 'rejected') then
    if new.status = 'rejected' and coalesce(btrim(new.remarks), '') = '' then
      raise exception 'Enter a reason for rejection' using errcode = '22023';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := statement_timestamp();
  end if;
  return new;
end;
$$;

create trigger gdbd_stamp_exercise_review
before update of status on public.exercise_requests
for each row execute function public.gdbd_stamp_exercise_review();

alter table public.exercises add column source_url text
  check (source_url is null or source_url like 'https://%');

with seed(slug, name, instructions, equipment, movement, primary_muscle, secondary_muscles, source_url) as (
  values
    ('single-arm-single-leg-plank', 'Single-arm single-leg plank',
      'From a stable plank, slowly lift one arm and the opposite leg. Hold briefly with your hips level, then lower and switch sides. Return to a regular plank if you cannot keep control.',
      'none', 'timed', 'core', array['shoulders','glutes'],
      'https://www.acefitness.org/resources/everyone/exercise-library/325/single-arm-single-leg-plank/'),
    ('suspension-single-arm-chest-press', 'Suspension single-arm chest press',
      'Check the suspension anchor. Face away in a staggered stance and lower toward the handle with a neutral wrist. Press back without twisting or letting your lower back sag. Keep the angle shallow until stable.',
      'suspension-trainer', 'repetitions', 'chest', array['core','triceps'],
      'https://www.acefitness.org/resources/everyone/exercise-library/91/trx-reg-single-arm-chest-press/'),
    ('dumbbell-single-arm-single-leg-romanian-deadlift', 'Single-arm single-leg dumbbell Romanian deadlift',
      'Hold a light dumbbell opposite the standing leg and hinge through that hip with a soft knee. Let the free leg extend behind you, return smoothly, and reset your balance before repeating. Limit depth to a controlled range.',
      'dumbbell', 'repetitions', 'hamstrings', array['glutes','lower-back'],
      'https://www.acefitness.org/resources/everyone/exercise-library/127/single-arm-single-leg-romanian-dead-lift/'),
    ('stability-ball-single-leg-hamstring-curl', 'Stability ball single-leg hamstring curl',
      'Lie on your back with one heel on a stable ball. Lift your hips and roll the ball toward you with that heel, then extend the leg slowly. Use the two-leg version if your hips drop or the ball slips.',
      'stability-ball', 'repetitions', 'hamstrings', array['glutes','core'],
      'https://www.acefitness.org/resources/everyone/exercise-library/301/single-leg-hamstring-curl/'),
    ('stability-ball-knee-tuck', 'Stability ball knee tuck',
      'Start in a controlled plank with the ball supporting your lower legs and palms under your shoulders. Draw your knees under your hips, then extend slowly. Keep your torso steady and end the set if you lose balance.',
      'stability-ball', 'repetitions', 'core', array['shoulders','calves'],
      'https://www.acefitness.org/resources/everyone/exercise-library/60/stability-ball-knee-tucks/')
), inserted as (
  insert into public.exercises(slug, name, instructions, equipment, difficulty, exercise_type, source_url)
  select seed.slug, seed.name, seed.instructions, seed.equipment, 'advanced', seed.movement, seed.source_url
  from seed
  where not exists (
    select 1 from public.exercises e where e.slug = seed.slug or lower(e.name) = lower(seed.name)
  )
  on conflict do nothing
  returning id, slug
)
insert into public.exercise_muscle_groups(exercise_id, muscle_group_id, is_primary)
select inserted.id, groups.id, groups.slug = seed.primary_muscle
from inserted join seed on seed.slug = inserted.slug
join public.muscle_groups groups on groups.slug = seed.primary_muscle or groups.slug = any(seed.secondary_muscles);

commit;

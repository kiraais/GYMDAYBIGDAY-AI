begin;

alter table public.profiles add column if not exists training_constraints text
  check (char_length(training_constraints) <= 1000);
alter table public.exercises add column if not exists exercise_type text not null default 'repetitions'
  check (exercise_type in ('repetitions', 'timed'));

update public.exercises set exercise_type = 'timed'
where slug in ('forearm-plank', 'side-plank', 'jump-rope-interval', 'battle-rope-waves', 'foam-roll-calves')
   or equipment in ('treadmill', 'stationary-bike', 'elliptical', 'rowing-machine', 'stair-climber', 'air-bike');

with seed(slug, name, instructions, exercise_type, primary_muscle, secondary_muscle) as (values
  ('bodyweight-good-morning', 'Bodyweight good morning', 'Soften your knees, hinge your hips backward, and stand tall again.', 'repetitions', 'hamstrings', 'glutes'),
  ('side-lying-leg-raise', 'Side-lying leg raise', 'Lie on your side, lift the top leg without rolling your hips, and lower slowly.', 'repetitions', 'glutes', 'core'),
  ('prone-w-raise', 'Prone W raise', 'Lie face down with elbows bent. Lift your hands slightly and draw your shoulder blades together.', 'repetitions', 'upper-back', 'shoulders'),
  ('standing-wall-slide', 'Standing wall slide', 'Rest your forearms on a wall and slide them upward as comfortably as possible.', 'repetitions', 'shoulders', 'upper-back'),
  ('dead-bug-heel-tap', 'Dead bug heel tap', 'Lie on your back with knees raised. Alternate tapping one heel down while keeping your torso steady.', 'repetitions', 'core', 'quadriceps'),
  ('wall-triceps-press', 'Wall triceps press', 'Place hands on a wall. Bend your elbows to bring your forehead closer, then straighten your arms.', 'repetitions', 'triceps', 'shoulders'),
  ('bodyweight-march', 'Standing march', 'March in place at an easy, steady pace while keeping your posture upright.', 'timed', 'quadriceps', 'glutes'),
  ('standing-tibialis-raise', 'Standing tibialis raise', 'Lean against a wall with heels planted and lift and lower the fronts of your feet.', 'repetitions', 'calves', 'quadriceps')
), inserted as (
  insert into public.exercises (slug, name, instructions, equipment, difficulty, exercise_type)
  select slug, name, instructions, 'none', 'beginner', exercise_type from seed
  on conflict (slug) do nothing returning id, slug
)
insert into public.exercise_muscle_groups (exercise_id, muscle_group_id, is_primary)
select exercise.id, muscle.id, muscle.slug = seed.primary_muscle
from inserted exercise join seed using (slug)
join public.muscle_groups muscle on muscle.slug in (seed.primary_muscle, seed.secondary_muscle);

create or replace function public.fill_workout_week(local_today date, plans jsonb)
returns integer language plpgsql security invoker set search_path = pg_catalog as $$
declare
  owner_id uuid := auth.uid();
  week_start date := local_today - (extract(isodow from local_today)::integer - 1);
  target integer;
  planned integer;
  added integer := 0;
  next_date date;
  plan jsonb;
begin
  if owner_id is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if local_today is null or abs(local_today - (now() at time zone 'UTC')::date) > 1
     or jsonb_typeof(plans) is distinct from 'array' then
    raise exception 'Invalid week' using errcode = '22023';
  end if;
  if jsonb_array_length(plans) not between 1 and 7 then
    raise exception 'Invalid workout count' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(owner_id::text || ':week:' || week_start::text, 0));
  select (workout_preferences->>'frequency')::integer into target
  from public.profiles where user_id = owner_id;
  if target is null or target not between 1 and 7 then
    raise exception 'Invalid workout frequency' using errcode = '22023';
  end if;
  select count(*) into planned from public.workout_schedules
  where user_id = owner_id and scheduled_date between week_start and week_start + 6;

  while planned + added < target loop
    select local_today + days.offset_days into next_date
    from generate_series(0, week_start + 6 - local_today) as days(offset_days)
    where not exists (select 1 from public.workout_schedules existing
      where existing.user_id = owner_id and existing.scheduled_date = local_today + days.offset_days)
    order by abs(days.offset_days - case when target - planned = 1 then 0 else
      round(added * (week_start + 6 - local_today)::numeric / (target - planned - 1)) end), days.offset_days
    limit 1;
    exit when next_date is null;
    plan := plans -> (added % jsonb_array_length(plans));
    perform public.save_workout('schedule', gen_random_uuid(), false, plan->>'title',
      next_date, null, null, null, null, plan->'items');
    added := added + 1;
  end loop;
  return added;
end;
$$;

revoke all on function public.fill_workout_week(date, jsonb) from public, anon, authenticated;
grant execute on function public.fill_workout_week(date, jsonb) to authenticated;

commit;

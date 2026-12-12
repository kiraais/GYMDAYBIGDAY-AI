-- Apply after both migration 08 scripts. Run as the migration owner in Supabase.
begin;

create table public.admin_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admin_memberships enable row level security;
revoke all on public.admin_memberships from public, anon, authenticated;
grant select on public.admin_memberships to authenticated;
create policy own_admin_membership on public.admin_memberships
  for select to authenticated using (user_id = (select auth.uid()));

alter table public.exercises add column archived_at timestamptz;
create index workout_sessions_admin_period_idx on public.workout_sessions (completed_at);

create function public.admin_activity(period_days integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
  report_end timestamptz := statement_timestamp();
  end_day date := (report_end at time zone 'Asia/Manila')::date;
  start_day date;
begin
  if not exists (select 1 from public.admin_memberships where user_id = auth.uid()) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if period_days is null or period_days not in (7, 30, 90) then
    raise exception 'Invalid reporting period' using errcode = '22023';
  end if;
  start_day := end_day - (period_days - 1);

  return (
    with sessions as (
      select session.id, session.user_id from public.workout_sessions session
      where session.completed_at >= (start_day::timestamp at time zone 'Asia/Manila')
        and session.completed_at <= report_end
        and not exists (select 1 from public.admin_memberships admin where admin.user_id = session.user_id)
    ), exercise_counts as (
      select exercise.id, exercise.name, exercise.archived_at is not null as archived, count(*) as sets
      from sessions join public.workout_entries entry
        on entry.session_id = sessions.id and entry.user_id = sessions.user_id
      join public.exercises exercise on exercise.id = entry.exercise_id
      group by exercise.id
    ), muscle_counts as (
      select muscle.id, muscle.name, sum(exercise.sets) as sets,
        jsonb_agg(jsonb_build_object('id', exercise.id, 'name', exercise.name,
          'archived', exercise.archived, 'sets', exercise.sets)
          order by exercise.sets desc, exercise.name, exercise.id) as exercises
      from exercise_counts exercise
      join public.exercise_muscle_groups mapping on mapping.exercise_id = exercise.id and mapping.is_primary
      join public.muscle_groups muscle on muscle.id = mapping.muscle_group_id
      group by muscle.id
    )
    select jsonb_build_object(
      'startDate', start_day, 'endDate', end_day, 'asOf', report_end,
      'activeMembers', (select count(distinct user_id) from sessions),
      'completedWorkouts', (select count(*) from sessions),
      'loggedSets', (select coalesce(sum(sets), 0) from exercise_counts),
      'exercises', (select coalesce(jsonb_agg(exercise order by sets desc, name, id), '[]'::jsonb) from exercise_counts exercise),
      'muscles', (select coalesce(jsonb_agg(muscle order by sets desc, name, id), '[]'::jsonb) from muscle_counts muscle)
    )
  );
end;
$$;

create function public.admin_save_exercise(
  exercise_key uuid, editing boolean, exercise_name text, exercise_instructions text,
  equipment_ids text[], exercise_difficulty text, movement_type text, primary_ids uuid[], secondary_ids uuid[]
) returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
  all_muscles uuid[] := primary_ids || secondary_ids;
  valid_equipment constant text[] := array[
      'none', 'dumbbell', 'barbell', 'weight-plates', 'kettlebell', 'ez-curl-bar',
      'trap-bar', 'flat-bench', 'adjustable-bench', 'incline-bench', 'decline-bench', 'squat-rack',
      'power-rack', 'smith-machine', 'preacher-curl-bench', 'cable-crossover', 'functional-trainer', 'lat-pulldown',
      'seated-cable-row', 'cable-pulley', 'chest-press', 'incline-chest-press', 'pec-deck', 'reverse-pec-deck',
      'shoulder-press', 'lateral-raise', 'leg-press', 'leg-extension', 'seated-leg-curl', 'lying-leg-curl',
      'hack-squat', 'standing-calf-raise', 'seated-calf-raise', 'hip-abductor', 'hip-adductor', 'assisted-pull-up-dip',
      'glute-drive', 'abdominal-crunch', 'back-extension', 't-bar-row', 'bicep-curl', 'triceps-extension',
      'treadmill', 'stationary-bike', 'elliptical', 'rowing-machine', 'stair-climber', 'air-bike',
      'resistance-band', 'pull-up-bar', 'dip-station', 'medicine-ball', 'stability-ball', 'suspension-trainer',
      'plyometric-box', 'battle-ropes', 'jump-rope', 'exercise-mat', 'foam-roller'
  ];
begin
  if not exists (select 1 from public.admin_memberships where user_id = auth.uid()) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  exercise_name := btrim(exercise_name);
  exercise_instructions := btrim(exercise_instructions);
  if exercise_key is null or editing is null
     or coalesce(char_length(exercise_name), 0) not between 1 and 100
     or coalesce(char_length(exercise_instructions), 0) not between 1 and 2000
     or exercise_difficulty is null or exercise_difficulty not in ('beginner', 'intermediate', 'advanced')
     or movement_type is null or movement_type not in ('repetitions', 'timed')
     or coalesce(cardinality(equipment_ids), 0) not between 1 and cardinality(valid_equipment)
     or not (equipment_ids <@ valid_equipment)
     or cardinality(equipment_ids) <> (select count(distinct id) from unnest(equipment_ids) as ids(id))
     or ('none' = any(equipment_ids) and cardinality(equipment_ids) > 1)
     or coalesce(cardinality(primary_ids), 0) < 1 or secondary_ids is null
     or cardinality(all_muscles) > 50
     or cardinality(all_muscles) <> (select count(*) from public.muscle_groups where id = any(all_muscles)) then
    raise exception 'Invalid exercise or muscle mappings' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('catalog-name:' || lower(exercise_name), 0));
  if exists (select 1 from public.exercises where lower(name) = lower(exercise_name) and id <> exercise_key) then
    raise exception 'An exercise with this name already exists' using errcode = '23505';
  end if;

  if editing then
    update public.exercises set name = exercise_name, instructions = exercise_instructions,
      equipment = array_to_string(equipment_ids, '+'), difficulty = exercise_difficulty,
      exercise_type = movement_type where id = exercise_key;
    if not found then raise exception 'Exercise not found' using errcode = 'P0002'; end if;
  else
    insert into public.exercises (id, slug, name, instructions, equipment, difficulty, exercise_type)
    values (exercise_key, 'exercise-' || exercise_key::text, exercise_name, exercise_instructions,
      array_to_string(equipment_ids, '+'), exercise_difficulty, movement_type);
  end if;

  delete from public.exercise_muscle_groups where exercise_id = exercise_key;
  insert into public.exercise_muscle_groups (exercise_id, muscle_group_id, is_primary)
  select exercise_key, id, id = any(primary_ids) from unnest(all_muscles) as muscles(id);
  return exercise_key;
end;
$$;

create function public.admin_archive_exercise(exercise_key uuid, archive boolean)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from public.admin_memberships where user_id = auth.uid()) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if exercise_key is null or archive is null then
    raise exception 'Invalid archive request' using errcode = '22023';
  end if;
  update public.exercises set archived_at = case when archive then coalesce(archived_at, now()) end
  where id = exercise_key;
  if not found then raise exception 'Exercise not found' using errcode = 'P0002'; end if;
  return exercise_key;
end;
$$;

revoke all on function public.admin_activity(integer),
  public.admin_save_exercise(uuid, boolean, text, text, text[], text, text, uuid[], uuid[]),
  public.admin_archive_exercise(uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_activity(integer),
  public.admin_save_exercise(uuid, boolean, text, text, text[], text, text, uuid[], uuid[]),
  public.admin_archive_exercise(uuid, boolean) to authenticated;

-- Grant access only if the designated account already exists and is confirmed.
with matching_account as (
  select id, email_confirmed_at, count(*) over () as matches
  from auth.users
  where lower(email) = 'pranciscxz@gmail.com'
)
insert into public.admin_memberships (user_id)
select id from matching_account
where matches = 1 and email_confirmed_at is not null
on conflict (user_id) do nothing;

commit;

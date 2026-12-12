-- Apply after migration 09. Retains the existing function ownership and grants.
begin;

create or replace function public.admin_activity(period_days integer)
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
      'memberAccounts', (select count(*) from auth.users account
        where not exists (select 1 from public.admin_memberships admin where admin.user_id = account.id)),
      'activeMembers', (select count(distinct user_id) from sessions),
      'completedWorkouts', (select count(*) from sessions),
      'loggedSets', (select coalesce(sum(sets), 0) from exercise_counts),
      'exercises', (select coalesce(jsonb_agg(exercise order by sets desc, name, id), '[]'::jsonb) from exercise_counts exercise),
      'muscles', (select coalesce(jsonb_agg(muscle order by sets desc, name, id), '[]'::jsonb) from muscle_counts muscle)
    )
  );
end;
$$;

commit;

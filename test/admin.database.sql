-- Run on an isolated fixture database after migrations 05, 06, both 08 scripts, 09, 10, and 11.
begin;

insert into auth.users (id) values
  ('a0000000-0000-4000-8000-000000000001'),
  ('a0000000-0000-4000-8000-000000000002'),
  ('a0000000-0000-4000-8000-000000000003');
insert into public.admin_memberships values ('a0000000-0000-4000-8000-000000000001');
insert into public.profiles (user_id, display_name)
values ('a0000000-0000-4000-8000-000000000002', 'Fictional member');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', true);
do $$
begin
  if exists (select 1 from public.admin_memberships) then raise exception 'Membership leak'; end if;
  begin
    insert into public.admin_memberships values (auth.uid());
    raise exception 'Member promoted themselves';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_activity(7);
    raise exception 'Member accessed aggregate report';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_save_exercise(null, false, null, null, null, null, null, null, null);
    raise exception 'Member accessed catalog writer';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_archive_exercise(null, true);
    raise exception 'Member accessed archive writer';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.exercises set name = 'Unauthorized rename' where slug = 'bodyweight-squat';
    raise exception 'Member wrote directly to catalog';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
do $$
declare
  exercise uuid := 'e0000000-0000-4000-8000-000000000001';
  primary_groups uuid[] := array(select id from public.muscle_groups where slug in ('chest', 'shoulders'));
  secondary_groups uuid[] := array(select id from public.muscle_groups where slug = 'biceps');
  no_groups uuid[] := '{}';
begin
  if (select count(*) from public.admin_memberships) <> 1 then raise exception 'Missing admin membership'; end if;
  if has_function_privilege('anon', 'public.admin_activity(integer)', 'EXECUTE') then
    raise exception 'Anonymous users have activity access';
  end if;
  if public.admin_activity(7)->>'completedWorkouts' <> '0' then raise exception 'Fixture database must be empty'; end if;
  if (public.admin_activity(7)->>'memberAccounts')::int is distinct from 2
     or (public.admin_activity(7)->>'activeMembers')::int is distinct from 0 then
    raise exception 'Expected two member accounts and zero members who trained';
  end if;
  perform public.admin_save_exercise(exercise, false, 'Fictional multi-muscle exercise', 'Fixture instructions',
    array['dumbbell', 'flat-bench'], 'beginner', 'repetitions', primary_groups, secondary_groups);
  perform public.admin_save_exercise(exercise, true, 'Fictional multi-muscle exercise', 'Edited instructions',
    array['none'], 'beginner', 'repetitions', primary_groups, secondary_groups);
  begin
    perform public.admin_save_exercise(exercise, true, 'Invalid edit', 'Fixture instructions',
      array['none'], 'beginner', 'repetitions', array['e0000000-0000-4000-8000-000000000099'::uuid], no_groups);
    raise exception 'Invalid muscle mapping saved';
  exception when invalid_parameter_value then null;
  end;
  if (select instructions from public.exercises where id = exercise) <> 'Edited instructions'
     or (select count(*) from public.exercise_muscle_groups where exercise_id = exercise and is_primary) <> 2 then
    raise exception 'Catalog edit or atomic mapping validation failed';
  end if;
  perform public.admin_archive_exercise(exercise, true);
  perform public.admin_archive_exercise(exercise, false);
  if (select archived_at from public.exercises where id = exercise) is not null then
    raise exception 'Restore failed';
  end if;
  perform public.admin_archive_exercise(exercise, true);
end;
$$;
reset role;

insert into public.workout_sessions (id, user_id, title, started_at, completed_at)
select 'b0000000-0000-4000-8000-000000000001',
  'a0000000-0000-4000-8000-000000000002', 'Fictional session', completed.time - interval '30 minutes', null
from (select (((now() at time zone 'Asia/Manila')::date - 6)::timestamp at time zone 'Asia/Manila') as time) completed;
insert into public.workout_entries (session_id, user_id, exercise_id, position, repetitions)
select id, user_id, 'e0000000-0000-4000-8000-000000000001', 1, 10 from public.workout_sessions;
update public.workout_sessions set completed_at = started_at + interval '30 minutes';

set local role authenticated;
do $$
begin
  if (public.admin_activity(7)->>'memberAccounts')::int is distinct from 2
     or (public.admin_activity(7)->>'activeMembers')::int is distinct from 1
     or (public.admin_activity(30)->>'memberAccounts')::int is distinct from 2
     or (public.admin_activity(90)->>'memberAccounts')::int is distinct from 2 then
    raise exception 'Account totals must stay constant after the first workout and across periods';
  end if;
end;
$$;
reset role;

insert into public.workout_sessions (id, user_id, title, started_at, completed_at)
select ('b0000000-0000-4000-8000-00000000000' || fixture.session_id)::uuid,
  ('a0000000-0000-4000-8000-00000000000' || fixture.owner_id)::uuid, 'Fictional session',
  completed.time - interval '30 minutes', null
from (values (2, 2, 5), (3, 3, 5), (4, 3, 7), (5, 1, 5), (6, 3, 29), (7, 3, 89), (8, 3, 90)) fixture(session_id, owner_id, days_ago)
cross join lateral (select (((now() at time zone 'Asia/Manila')::date - fixture.days_ago)::timestamp
  at time zone 'Asia/Manila') as time) completed;
insert into public.workout_entries (session_id, user_id, exercise_id, position, repetitions)
select id, user_id, 'e0000000-0000-4000-8000-000000000001', 1, 10 from public.workout_sessions where completed_at is null;
update public.workout_sessions set completed_at = started_at + interval '30 minutes' where completed_at is null;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
do $$
declare
  report jsonb := public.admin_activity(7);
begin
  if (report->>'activeMembers')::int is distinct from 2
     or (report->>'completedWorkouts')::int is distinct from 3
     or (report->>'loggedSets')::int is distinct from 3 then
    raise exception 'Incorrect 7-day member, workout, or set totals: %', report;
  end if;
  if (public.admin_activity(30)->>'completedWorkouts')::int is distinct from 5
     or (public.admin_activity(90)->>'completedWorkouts')::int is distinct from 6 then
    raise exception 'Wrong 30- or 90-day boundaries';
  end if;
  if (report->'exercises'->0->>'archived')::boolean is distinct from true
     or jsonb_array_length(report->'muscles') <> 2
     or (select sum((item->>'sets')::int) from jsonb_array_elements(report->'muscles') item) <> 6
     or exists (select 1 from jsonb_array_elements(report->'muscles') item
       where (item->'exercises'->0->>'sets')::int is distinct from 3) then
    raise exception 'Incorrect exercise history, muscle ranking, or drill-down: %', report;
  end if;
  if report::text like '%Fictional session%' or report::text like '%Fictional member%' or report::text like '%a0000000-%'
     or exists (select 1 from public.profiles)
     or (select count(*) from public.workout_sessions) <> 1
     or (select count(*) from public.workout_entries) <> 1 then
    raise exception 'Admin can see private member workout records';
  end if;
end;
$$;

reset role;
delete from public.admin_memberships where user_id = 'a0000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
begin
  begin
    perform public.admin_activity(7);
    raise exception 'Revoked admin still accessed the report';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;

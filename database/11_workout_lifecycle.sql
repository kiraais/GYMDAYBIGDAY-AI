-- Apply after both migration 08 files and migrations 09 and 10.
begin;

alter table public.workout_schedules add column cancelled_at timestamptz;
alter table public.workout_sessions alter column completed_at drop default,
  alter column completed_at drop not null,
  add column draft_items jsonb check (draft_items is null or jsonb_typeof(draft_items) = 'array');

create function public.check_workout_plan_open(plan_id uuid, account_id uuid)
returns void language plpgsql security invoker set search_path = pg_catalog as $$
declare
  cancelled timestamptz;
begin
  select cancelled_at into cancelled from public.workout_schedules
  where id = plan_id and user_id = account_id for update;
  if not found or cancelled is not null or exists (
    select 1 from public.workout_sessions where schedule_id = plan_id
    and user_id = account_id and completed_at is not null
  ) then raise exception 'Plan is unavailable or closed' using errcode = '55000'; end if;
end;
$$;

create function public.guard_workout_history()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
declare
  finished timestamptz;
begin
  if tg_table_name = 'workout_schedules' then
    if tg_op = 'INSERT' then
      if new.cancelled_at is not null then raise exception 'New plans must be open' using errcode = '55000'; end if;
      return new;
    end if;
    if tg_op = 'DELETE' or old.cancelled_at is not null or exists (
      select 1 from public.workout_sessions where schedule_id = old.id
      and user_id = old.user_id and completed_at is not null
    ) then raise exception 'Plan history is read-only' using errcode = '55000'; end if;
    if new.cancelled_at is not null and
       (to_jsonb(new) - array['cancelled_at','updated_at']) is distinct from
       (to_jsonb(old) - array['cancelled_at','updated_at']) then
      raise exception 'Cancel without editing the plan' using errcode = '55000';
    end if;
  elsif tg_table_name = 'workout_schedule_items' then
    if tg_op <> 'INSERT' then perform public.check_workout_plan_open(old.schedule_id, old.user_id); end if;
    if tg_op <> 'DELETE' then perform public.check_workout_plan_open(new.schedule_id, new.user_id); end if;
  elsif tg_table_name = 'workout_sessions' then
    if tg_op <> 'INSERT' and old.completed_at is not null then
      raise exception 'Completed workouts are read-only' using errcode = '55000';
    end if;
    if tg_op = 'INSERT' then
      if new.completed_at is not null then raise exception 'Save sets before completing a workout' using errcode = '55000'; end if;
      if new.schedule_id is not null then perform public.check_workout_plan_open(new.schedule_id, new.user_id); end if;
    elsif tg_op = 'UPDATE' then
      if new.schedule_id is distinct from old.schedule_id then raise exception 'The linked plan cannot be changed' using errcode = '55000'; end if;
      if new.completed_at is not null then
        if new.schedule_id is not null then perform public.check_workout_plan_open(new.schedule_id, new.user_id); end if;
        if not exists (select 1 from public.workout_entries where session_id = new.id and user_id = new.user_id) then
          raise exception 'Save sets before completing a workout' using errcode = '55000';
        end if;
      end if;
    end if;
  else
    if tg_op <> 'INSERT' then
      select completed_at into finished from public.workout_sessions
      where id = old.session_id and user_id = old.user_id for update;
      if finished is not null then raise exception 'Completed workout sets are read-only' using errcode = '55000'; end if;
    end if;
    if tg_op <> 'DELETE' then
      select completed_at into finished from public.workout_sessions
      where id = new.session_id and user_id = new.user_id for update;
      if finished is not null then raise exception 'Completed workout sets are read-only' using errcode = '55000'; end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger protect_schedule_history before insert or update or delete on public.workout_schedules
  for each row execute function public.guard_workout_history();
create trigger protect_schedule_items before insert or update or delete on public.workout_schedule_items
  for each row execute function public.guard_workout_history();
create trigger protect_session_history before insert or update or delete on public.workout_sessions
  for each row execute function public.guard_workout_history();
create trigger protect_session_entries before insert or update or delete on public.workout_entries
  for each row execute function public.guard_workout_history();

revoke all on function public.check_workout_plan_open(uuid, uuid), public.guard_workout_history()
  from public, anon, authenticated;
grant execute on function public.check_workout_plan_open(uuid, uuid) to authenticated;

create or replace function public.save_workout(
  kind text, record_id uuid, editing boolean, title_text text,
  plan_date date, linked_schedule uuid, session_start timestamptz,
  session_end timestamptz, note_text text, items jsonb
) returns uuid
language plpgsql security invoker set search_path = pg_catalog as $$
declare
  owner_id uuid := auth.uid();
  item jsonb;
  item_position integer := 0;
begin
  if owner_id is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  if kind is null or kind not in ('schedule', 'session')
     or record_id is null or editing is null
     or jsonb_typeof(items) is distinct from 'array' then
    raise exception 'Invalid workout' using errcode = '22023';
  end if;
  if jsonb_array_length(items) > 80 or
     (jsonb_array_length(items) = 0 and (kind = 'schedule' or session_end is not null)) then
    raise exception 'Expected 1 to 80 exercises or sets' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(owner_id::text || ':' || record_id::text, 0));
  if kind = 'schedule' then
    if editing then
      update public.workout_schedules set title = title_text,
        scheduled_date = plan_date, notes = note_text
      where id = record_id and user_id = owner_id;
      if not found then raise exception 'Workout not found' using errcode = 'P0002'; end if;
      delete from public.workout_schedule_items where schedule_id = record_id and user_id = owner_id;
    else
      if exists (select 1 from public.workout_schedules where id = record_id and user_id = owner_id) then
        return record_id;
      end if;
      insert into public.workout_schedules(id, user_id, title, scheduled_date, notes)
      values (record_id, owner_id, title_text, plan_date, note_text);
    end if;
  else
    if editing then
      update public.workout_sessions set title = title_text, started_at = session_start,
        notes = note_text, draft_items = items
      where id = record_id and user_id = owner_id and completed_at is null
        and schedule_id is not distinct from linked_schedule;
      if not found then raise exception 'Workout is already complete or unavailable' using errcode = '55000'; end if;
    else
      if exists (select 1 from public.workout_sessions where id = record_id and user_id = owner_id) then
        return record_id;
      end if;
      insert into public.workout_sessions(id, user_id, title, schedule_id, started_at, completed_at, notes, draft_items)
      values (record_id, owner_id, title_text, linked_schedule, session_start, null, note_text, items);
    end if;
    if session_end is null then return record_id; end if;
    delete from public.workout_entries where session_id = record_id and user_id = owner_id;
  end if;

  for item in select value from jsonb_array_elements(items)
  loop
    item_position := item_position + 1;
    if kind = 'schedule' then
      insert into public.workout_schedule_items
        (user_id, schedule_id, exercise_id, position, target_sets, target_reps, target_seconds, rest_seconds)
      values (owner_id, record_id, (item->>'exercise_id')::uuid, item_position,
        (item->>'target_sets')::smallint, (item->>'target_reps')::smallint,
        (item->>'target_seconds')::integer, (item->>'rest_seconds')::integer);
    else
      insert into public.workout_entries
        (user_id, session_id, exercise_id, position, repetitions, weight_kg, duration_seconds, notes, rest_seconds)
      values (owner_id, record_id, (item->>'exercise_id')::uuid, item_position,
        (item->>'repetitions')::smallint, (item->>'weight_kg')::numeric,
        (item->>'duration_seconds')::integer, item->>'notes', (item->>'rest_seconds')::integer);
    end if;
  end loop;
  if kind = 'session' then
    update public.workout_sessions set completed_at = session_end, draft_items = null
    where id = record_id and user_id = owner_id;
  end if;
  return record_id;
end;
$$;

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
  where user_id = owner_id and cancelled_at is null and scheduled_date between week_start and week_start + 6;

  while planned + added < target loop
    select local_today + days.offset_days into next_date
    from generate_series(0, week_start + 6 - local_today) as days(offset_days)
    where not exists (select 1 from public.workout_schedules existing
      where existing.user_id = owner_id and existing.cancelled_at is null and existing.scheduled_date = local_today + days.offset_days)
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

commit;

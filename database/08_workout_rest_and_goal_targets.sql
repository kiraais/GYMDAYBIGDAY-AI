-- Apply after migration 06. Migration 07 for profile photos is optional.
begin;

alter table public.workout_schedule_items add column rest_seconds integer check (rest_seconds between 0 and 3600);
alter table public.workout_entries add column rest_seconds integer check (rest_seconds between 0 and 3600);
alter table public.fitness_goals
  add column tracking_type text not null default 'manual'
    check (tracking_type in ('manual','workouts','training_minutes','measurements')),
  add column target_value integer,
  add constraint fitness_goals_tracking_target_check check (
    (tracking_type = 'manual' and target_value is null) or
    (tracking_type <> 'manual' and target_value is not null and target_value between 1 and 100000
      and status in ('active','cancelled') and progress_percent = 0)
  );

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
  if jsonb_array_length(items) not between 1 and 80 then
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
      update public.workout_sessions set title = title_text,
        started_at = session_start, completed_at = session_end, notes = note_text
      where id = record_id and user_id = owner_id;
      if not found then raise exception 'Workout not found' using errcode = 'P0002'; end if;
      delete from public.workout_entries where session_id = record_id and user_id = owner_id;
    else
      if exists (select 1 from public.workout_sessions where id = record_id and user_id = owner_id) then
        return record_id;
      end if;
      if linked_schedule is not null then
        perform 1 from public.workout_schedules where id = linked_schedule
          and user_id = owner_id for update;
        if not found then raise exception 'Plan not found' using errcode = 'P0002'; end if;
        if exists (select 1 from public.workout_sessions
          where schedule_id = linked_schedule and user_id = owner_id) then
          raise exception 'Schedule already completed' using errcode = '23505';
        end if;
      end if;
      insert into public.workout_sessions(id, user_id, title, schedule_id, started_at, completed_at, notes)
      values (record_id, owner_id, title_text, linked_schedule, session_start, session_end, note_text);
    end if;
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
  return record_id;
end;
$$;

commit;

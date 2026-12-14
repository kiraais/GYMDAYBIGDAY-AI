-- Run on a disposable Supabase fixture after migration 17 and seed data.
begin;
insert into auth.users(id) values ('b2000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'b2000000-0000-4000-8000-000000000001', true);
select set_config('request.headers', '{"x-gdbd-time-zone":"Asia/Manila"}', true);

do $$
declare
  local_day date := (statement_timestamp() at time zone 'Asia/Manila')::date;
  old_plan uuid := 'b2000000-0000-4000-8000-000000000010';
  next_plan uuid := 'b2000000-0000-4000-8000-000000000011';
  replacement uuid := 'b2000000-0000-4000-8000-000000000012';
  exercise uuid := (select id from public.exercises where slug = 'bodyweight-squat');
  items jsonb := jsonb_build_array(jsonb_build_object('exercise_id', exercise, 'target_sets', 1, 'target_reps', 10));
begin
  begin
    perform public.save_workout('schedule', old_plan, false, 'Past plan', local_day - 1, null, null, null, null, items);
    raise exception 'Past date accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.save_workout('schedule', old_plan, false, 'Today', local_day, null, null, null, null, items);
  perform public.save_workout('schedule', next_plan, false, 'Tomorrow', local_day + 1, null, null, null, null, items);
  begin
    update public.workout_schedules set scheduled_date = local_day - 1 where id = next_plan;
    raise exception 'Past reschedule accepted';
  exception when invalid_parameter_value then null;
  end;
  update public.workout_schedules set cancelled_at = now() where id = old_plan;
  perform public.save_workout('schedule', replacement, false, 'Replacement', local_day, null, null, null, null, items);
  if not exists (select 1 from public.workout_schedules where id = old_plan and cancelled_at is not null) then
    raise exception 'Cancellation history missing';
  end if;
  if has_function_privilege(current_user, 'public.fill_workout_week(date,jsonb)', 'EXECUTE') then
    raise exception 'Retired weekly fill is executable';
  end if;
end $$;
rollback;

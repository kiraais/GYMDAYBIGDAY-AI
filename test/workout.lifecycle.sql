-- Run only on a disposable fixture database after migration 11.
begin;
insert into auth.users(id) values ('b0000000-0000-4000-8000-000000000001'), ('b0000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000001', true);

do $$
declare
  planned uuid := 'b0000000-0000-4000-8000-000000000010';
  cancelled uuid := 'b0000000-0000-4000-8000-000000000011';
  log_id uuid := 'b0000000-0000-4000-8000-000000000020';
  deleted uuid := 'b0000000-0000-4000-8000-000000000021';
  exercise uuid := (select id from public.exercises where slug = 'bodyweight-squat');
  items jsonb := jsonb_build_array(jsonb_build_object('exercise_id', exercise, 'target_sets', 1, 'target_reps', 10, 'repetitions', 10));
begin
  perform public.save_workout('schedule', planned, false, 'Open plan', current_date, null, null, null, null, items);
  perform public.save_workout('schedule', cancelled, false, 'Later cancelled', current_date, null, null, null, null, items);
  update public.workout_schedules set cancelled_at = now() where id = cancelled;
  perform public.save_workout('schedule', 'b0000000-0000-4000-8000-000000000012', false,
    'Replacement plan', current_date, null, null, null, null, items);
  if not exists (select 1 from public.workout_schedules
    where title = 'Replacement plan' and scheduled_date = current_date and cancelled_at is null) then
    raise exception 'Same-day replacement plan was not saved';
  end if;
  begin
    update public.workout_schedules set title = 'Changed history' where id = cancelled;
    raise exception 'Cancelled plan allowed edit';
  exception when object_not_in_prerequisite_state then null;
  end;
  begin
    perform public.save_workout('session', deleted, false, 'Blocked', null, cancelled, now(), now(), null, items);
    raise exception 'Cancelled plan allowed a workout';
  exception when object_not_in_prerequisite_state then null;
  end;
  perform public.save_workout('session', deleted, false, 'Disposable draft', null, null, now(), null, null, '[]');
  delete from public.workout_sessions where id = deleted;
  if found is false then raise exception 'Draft deletion failed'; end if;
  perform public.save_workout('session', log_id, false, 'Draft', null, planned, now(), null, null, items);
  if not exists (select 1 from public.workout_sessions where id = log_id and completed_at is null) then
    raise exception 'Draft was completed automatically';
  end if;
  begin
    perform public.save_workout('session', log_id, true, 'Invalid completion', null, planned,
      now(), now(), null, '[{"exercise_id":"b0000000-0000-4000-8000-000000000099","repetitions":10}]');
    raise exception 'Invalid set allowed completion';
  exception when foreign_key_violation then null;
  end;
  if not exists (select 1 from public.workout_sessions where id = log_id and completed_at is null and title = 'Draft') then
    raise exception 'Failed completion modified the draft';
  end if;
  perform public.save_workout('session', log_id, true, 'Completed', null, planned, now(), now(), null, items);
  begin
    update public.workout_entries set repetitions = 99 where session_id = log_id;
    raise exception 'Completed sets allowed edit';
  exception when object_not_in_prerequisite_state then null;
  end;
  begin
    delete from public.workout_sessions where id = log_id;
    raise exception 'Completed workout allowed deletion';
  exception when object_not_in_prerequisite_state then null;
  end;
  begin
    update public.workout_schedules set cancelled_at = now() where id = planned;
    raise exception 'Completed plan allowed cancellation';
  exception when object_not_in_prerequisite_state then null;
  end;
  begin
    perform public.save_workout('session', deleted, false, 'Duplicate', null, planned, now(), now(), null, items);
    raise exception 'Completed plan allowed duplicate';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000002', true);
do $$
begin
  if exists (select 1 from public.workout_sessions) or exists (select 1 from public.workout_schedules) then
    raise exception 'Another account could read workout records';
  end if;
end;
$$;
rollback;

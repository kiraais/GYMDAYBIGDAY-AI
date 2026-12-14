begin;

revoke execute on function public.fill_workout_week(date, jsonb) from public, anon, authenticated;

create function public.gdbd_guard_schedule_date()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  zone text := nullif(current_setting('request.headers', true), '')::jsonb->>'x-gdbd-time-zone';
begin
  if tg_op = 'UPDATE' and new.scheduled_date is not distinct from old.scheduled_date then
    return new;
  end if;
  if zone is null or length(zone) > 100 or
    not exists (select 1 from pg_timezone_names where name = zone) then
    zone := 'Asia/Manila';
  end if;
  if new.scheduled_date < (statement_timestamp() at time zone zone)::date then
    raise exception 'You cannot schedule a workout on a past date. Please select today or a future date.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger gdbd_guard_schedule_date
before insert or update of scheduled_date on public.workout_schedules
for each row execute function public.gdbd_guard_schedule_date();

commit;

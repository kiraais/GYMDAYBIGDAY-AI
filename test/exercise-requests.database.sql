-- Run in a disposable Supabase fixture after migration 18 and seed data.
begin;
insert into auth.users(id) values
  ('b1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000002'),
  ('b1000000-0000-4000-8000-000000000003');
insert into public.admin_memberships(user_id) values ('b1000000-0000-4000-8000-000000000003');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000001', true);

do $$
declare
  approved_request uuid;
  rejected_request uuid;
  primary_muscle uuid := (select id from public.muscle_groups order by id limit 1);
begin
  approved_request := public.submit_exercise_request('Fixture request movement', 'Description', 'Reason', null, null);
  rejected_request := public.submit_exercise_request('Fixture rejected movement', 'Description', 'Reason', null, null);
  if exists (select 1 from public.exercises where name in ('Fixture request movement', 'Fixture rejected movement')) then
    raise exception 'Pending exercise was published';
  end if;
  begin
    perform public.submit_exercise_request(' fixture  request movement ', 'Duplicate', 'Reason', null, null);
    raise exception 'Duplicate request succeeded';
  exception when unique_violation then null;
  end;
  begin
    perform public.review_exercise_request(approved_request, 'rejected', 'Unauthorized',
      null, null, null, null, null, null, null);
    raise exception 'Member reviewed a request';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000002', true);
  if exists (select 1 from public.exercise_requests where id = approved_request) then
    raise exception 'Another member can read the request';
  end if;
  perform set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000003', true);
  perform public.review_exercise_request(approved_request, 'approved', 'Reviewed',
    'Corrected fixture movement', 'Controlled movement instructions.', array['none'],
    'beginner', 'repetitions', array[primary_muscle], array[]::uuid[]);
  perform public.review_exercise_request(rejected_request, 'rejected', 'Declined',
    null, null, null, null, null, null, null);
  begin
    perform public.review_exercise_request(approved_request, 'approved', 'Duplicate',
      'Duplicate fixture movement', 'Controlled movement instructions.', array['none'],
      'beginner', 'repetitions', array[primary_muscle], array[]::uuid[]);
    raise exception 'Repeat approval succeeded';
  exception when object_not_in_prerequisite_state then null;
  end;

  perform set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000001', true);
  if not exists (select 1 from public.exercise_requests r join public.exercises e on e.id = r.exercise_id
    where r.id = approved_request and r.status = 'approved' and e.name = 'Corrected fixture movement'
      and r.reviewed_by = 'b1000000-0000-4000-8000-000000000003' and r.reviewed_at is not null) then
    raise exception 'Approved exercise or request status is unavailable';
  end if;
  if not exists (select 1 from public.exercise_requests where id = rejected_request and status = 'rejected'
    and exercise_id is null and remarks = 'Declined' and reviewed_at is not null) then
    raise exception 'Rejected request was published or not updated';
  end if;
end $$;
rollback;

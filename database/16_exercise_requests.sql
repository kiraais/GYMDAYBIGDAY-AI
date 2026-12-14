  begin;

  create table public.exercise_requests (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    requester_name text not null,
    requested_at timestamptz not null default now(),
    name text not null check (char_length(btrim(name)) between 1 and 100),
    description text not null check (char_length(btrim(description)) between 1 and 2000),
    reason text not null check (char_length(btrim(reason)) between 1 and 1000),
    equipment text check (char_length(equipment) <= 200),
    reference text check (char_length(reference) <= 350),
    status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
    remarks text check (char_length(remarks) <= 1000),
    exercise_id uuid references public.exercises(id) on delete restrict
  );
  create unique index exercise_request_owner_name on public.exercise_requests
    (user_id, lower(regexp_replace(btrim(name), '\s+', ' ', 'g')));
  alter table public.exercise_requests enable row level security;
  revoke all on public.exercise_requests from public, anon, authenticated;
  grant select on public.exercise_requests to authenticated;
  create policy exercise_request_read on public.exercise_requests for select to authenticated using (
    user_id = (select auth.uid()) or exists (
      select 1 from public.admin_memberships where user_id = (select auth.uid())
    )
  );

  create function public.submit_exercise_request(
    exercise_name text, exercise_description text, request_reason text, requested_equipment text, source_reference text
  ) returns uuid language plpgsql security definer set search_path = pg_catalog as $$
  declare
    owner_id uuid := auth.uid();
    new_id uuid;
  begin
    if owner_id is null then
      raise exception 'Sign in required' using errcode = '42501';
    end if;
    exercise_name := regexp_replace(btrim(exercise_name), '\s+', ' ', 'g');
    perform pg_advisory_xact_lock(hashtextextended('catalog-name:' || lower(exercise_name), 0));
    if exists (select 1 from public.exercises where lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) = lower(exercise_name)) then
      raise exception 'Exercise already exists' using errcode = '23505';
    end if;
    insert into public.exercise_requests(user_id, requester_name, name, description, reason, equipment, reference)
    values (owner_id, coalesce((select display_name from public.profiles where user_id = owner_id), 'Member'),
      exercise_name, btrim(exercise_description), btrim(request_reason), requested_equipment, source_reference)
    returning id into new_id;
    return new_id;
  end;
  $$;

  create function public.review_exercise_request(
    request_key uuid, decision text, reviewer_remarks text, exercise_name text, exercise_instructions text,
    equipment_ids text[], exercise_difficulty text, movement_type text, primary_ids uuid[], secondary_ids uuid[]
  ) returns text language plpgsql security definer set search_path = pg_catalog as $$
  declare
    current_status text;
    published_id uuid;
  begin
    if not exists (select 1 from public.admin_memberships where user_id = auth.uid()) then
      raise exception 'Admin access required' using errcode = '42501';
    end if;
    if decision is null or decision not in ('approved', 'rejected') then
      raise exception 'Invalid review decision' using errcode = '22023';
    end if;
    select status into current_status from public.exercise_requests where id = request_key for update;
    if not found then raise exception 'Exercise request not found' using errcode = 'P0002'; end if;
    if current_status <> 'pending' then
      raise exception 'Exercise request already reviewed' using errcode = '55000';
    end if;
    if decision = 'approved' then
      exercise_name := regexp_replace(btrim(exercise_name), '\s+', ' ', 'g');
      perform pg_advisory_xact_lock(hashtextextended('catalog-name:' || lower(exercise_name), 0));
      if exists (select 1 from public.exercises where
        lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) = lower(exercise_name)) then
        raise exception 'Exercise already exists' using errcode = '23505';
      end if;
      published_id := public.admin_save_exercise(gen_random_uuid(), false,
        exercise_name, exercise_instructions, equipment_ids,
        exercise_difficulty, movement_type, primary_ids, secondary_ids);
    end if;
    update public.exercise_requests set status = decision, remarks = reviewer_remarks, exercise_id = published_id
      where id = request_key;
    return decision;
  end;
  $$;

  revoke all on function public.submit_exercise_request(text,text,text,text,text) from public, anon, authenticated;
  revoke all on function public.review_exercise_request(uuid,text,text,text,text,text[],text,text,uuid[],uuid[]) from public, anon, authenticated;
  grant execute on function public.submit_exercise_request(text,text,text,text,text) to authenticated;
  grant execute on function public.review_exercise_request(uuid,text,text,text,text,text[],text,text,uuid[],uuid[]) to authenticated;

  commit;

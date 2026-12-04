-- Run after setup. This checks deployed metadata without changing any data.
begin read only;
do $$
declare
  table_name text;
  relation regclass;
  catalog boolean;
  expected_commands text[];
  actual_commands text[];
  privilege text;
begin
  foreach table_name in array array['profiles', 'fitness_goals', 'muscle_groups', 'exercises', 'exercise_muscle_groups', 'workout_schedules', 'workout_schedule_items', 'workout_sessions', 'workout_entries', 'progress_records', 'ai_recommendations']
  loop
    relation := to_regclass(format('public.%I', table_name));
    if relation is null or not exists (
      select 1 from pg_class where oid = relation and relrowsecurity
    ) then
      raise exception 'Missing table or RLS on %', table_name;
    end if;
    catalog := table_name in ('muscle_groups', 'exercises', 'exercise_muscle_groups');
    expected_commands := case when catalog then array['SELECT']
      else array['DELETE', 'INSERT', 'SELECT', 'UPDATE'] end;
    select array_agg(p.cmd::text order by p.cmd::text collate "C") into actual_commands
    from pg_policies p where p.schemaname = 'public' and p.tablename = table_name
      and p.roles = array['authenticated'::name];
    if actual_commands is distinct from expected_commands or
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = table_name)
         <> cardinality(expected_commands) then
      raise exception 'Unexpected policies on %', table_name;
    end if;
    foreach privilege in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
    loop
      if has_table_privilege('anon', relation, privilege) or
         has_table_privilege('authenticated', relation, privilege) is distinct from
           (privilege = any(expected_commands)) then
        raise exception 'Unexpected % grant on %', privilege, table_name;
      end if;
    end loop;
  end loop;

  if (select count(*) from public.exercises) < 6 or
     (select count(*) from public.muscle_groups) < 9 or
     (select count(*) from public.exercise_muscle_groups) < 12 then
    raise exception 'Catalog seed data is incomplete';
  end if;
end;
$$;
select 'Database metadata and catalog counts passed' as result;
commit;

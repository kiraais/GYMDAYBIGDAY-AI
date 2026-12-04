begin;

-- 01_schema.sql
-- Initial migration for Supabase on PostgreSQL 15 or later.
create function public.gdbd_record_timestamps()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.gdbd_record_timestamps() from public, anon, authenticated;

create table public.profiles (
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null check (btrim(display_name) <> ''),
  age_years smallint check (age_years between 13 and 120),
  height_cm numeric(5,2) check (height_cm between 30 and 300),
  weight_kg numeric(6,2) check (weight_kg between 2 and 750),
  experience_level text not null default 'beginner' check (experience_level in ('beginner','intermediate','advanced')),
  workout_preferences jsonb not null default '{}' check (jsonb_typeof(workout_preferences) = 'object')
);
alter table public.profiles enable row level security;
create trigger record_timestamps before insert or update on public.profiles
  for each row execute function public.gdbd_record_timestamps();

create table public.fitness_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  title text not null check (btrim(title) <> ''),
  description text,
  progress_percent numeric(5,2) not null default 0 check (progress_percent between 0 and 100),
  status text not null default 'active' check (status in ('active','completed','cancelled')),
  target_date date,
  check (status <> 'completed' or progress_percent = 100)
);
alter table public.fitness_goals enable row level security;
create trigger record_timestamps before insert or update on public.fitness_goals
  for each row execute function public.gdbd_record_timestamps();

create table public.muscle_groups (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  slug text not null unique, name text not null unique
);
alter table public.muscle_groups enable row level security;
create trigger record_timestamps before insert or update on public.muscle_groups
  for each row execute function public.gdbd_record_timestamps();

create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  slug text not null unique, name text not null unique,
  instructions text not null check (btrim(instructions) <> ''),
  equipment text not null default 'none',
  difficulty text not null check (difficulty in ('beginner','intermediate','advanced'))
);
alter table public.exercises enable row level security;
create trigger record_timestamps before insert or update on public.exercises
  for each row execute function public.gdbd_record_timestamps();

create table public.exercise_muscle_groups (
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  muscle_group_id uuid not null references public.muscle_groups(id),
  is_primary boolean not null default false,
  primary key (exercise_id, muscle_group_id)
);
alter table public.exercise_muscle_groups enable row level security;
create trigger record_timestamps before insert or update on public.exercise_muscle_groups
  for each row execute function public.gdbd_record_timestamps();

create table public.workout_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  title text not null check (btrim(title) <> ''),
  scheduled_date date not null, notes text, unique (id, user_id)
);
alter table public.workout_schedules enable row level security;
create trigger record_timestamps before insert or update on public.workout_schedules
  for each row execute function public.gdbd_record_timestamps();

create table public.workout_schedule_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  schedule_id uuid not null,
  exercise_id uuid not null references public.exercises(id),
  position smallint not null check (position > 0),
  target_sets smallint not null default 1 check (target_sets > 0),
  target_reps smallint check (target_reps > 0),
  target_seconds integer check (target_seconds > 0),
  check (target_reps is not null or target_seconds is not null),
  unique (schedule_id, position),
  foreign key (schedule_id, user_id) references public.workout_schedules(id, user_id) on delete cascade
);
alter table public.workout_schedule_items enable row level security;
create trigger record_timestamps before insert or update on public.workout_schedule_items
  for each row execute function public.gdbd_record_timestamps();

create table public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  schedule_id uuid,
  title text not null check (btrim(title) <> ''),
  started_at timestamptz not null,
  completed_at timestamptz not null default now(),
  check (completed_at >= started_at),
  unique (id, user_id),
  foreign key (schedule_id, user_id) references public.workout_schedules(id, user_id) on delete set null (schedule_id)
);
alter table public.workout_sessions enable row level security;
create trigger record_timestamps before insert or update on public.workout_sessions
  for each row execute function public.gdbd_record_timestamps();

create table public.workout_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  session_id uuid not null,
  exercise_id uuid not null references public.exercises(id),
  position smallint not null check (position > 0),
  repetitions smallint check (repetitions > 0),
  weight_kg numeric check (weight_kg between 0 and 750 and weight_kg = round(weight_kg, 2)),
  duration_seconds integer check (duration_seconds > 0),
  check (repetitions is not null or duration_seconds is not null),
  unique (session_id, position),
  foreign key (session_id, user_id) references public.workout_sessions(id, user_id) on delete cascade
);
alter table public.workout_entries enable row level security;
create trigger record_timestamps before insert or update on public.workout_entries
  for each row execute function public.gdbd_record_timestamps();

create table public.progress_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  measured_at timestamptz not null default now(),
  weight_kg numeric(6,2) check (weight_kg between 2 and 750),
  waist_cm numeric(5,2) check (waist_cm between 20 and 350),
  body_fat_percent numeric(4,2) check (body_fat_percent > 0 and body_fat_percent <= 75),
  check (num_nonnulls(weight_kg, waist_cm, body_fat_percent) > 0)
);
alter table public.progress_records enable row level security;
create trigger record_timestamps before insert or update on public.progress_records
  for each row execute function public.gdbd_record_timestamps();

create table public.ai_recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  source text not null check (source in ('ai','rule_based')),
  generator_version text not null check (btrim(generator_version) <> ''),
  content jsonb not null check (jsonb_typeof(content) = 'object' and content <> '{}'::jsonb),
  generated_at timestamptz not null default now()
);
alter table public.ai_recommendations enable row level security;
create trigger record_timestamps before insert or update on public.ai_recommendations
  for each row execute function public.gdbd_record_timestamps();

create index fitness_goals_user_id_idx on public.fitness_goals (user_id, status);
create index exercise_muscle_groups_muscle_group_id_idx on public.exercise_muscle_groups (muscle_group_id);
create index workout_schedules_user_id_idx on public.workout_schedules (user_id, scheduled_date);
create index workout_schedule_items_user_id_idx on public.workout_schedule_items (user_id);
create index workout_schedule_items_exercise_id_idx on public.workout_schedule_items (exercise_id);
create index workout_sessions_user_id_idx on public.workout_sessions (user_id, completed_at desc);
create index workout_sessions_schedule_id_idx on public.workout_sessions (schedule_id, user_id);
create index workout_entries_user_id_idx on public.workout_entries (user_id);
create index workout_entries_exercise_id_idx on public.workout_entries (exercise_id);
create index progress_records_user_id_idx on public.progress_records (user_id, measured_at desc);
create index ai_recommendations_user_id_idx on public.ai_recommendations (user_id, generated_at desc);

-- 02_security_policies.sql
revoke all on table public.profiles from public, anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
create policy owner_read on public.profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.profiles for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy owner_delete on public.profiles for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.fitness_goals from public, anon, authenticated;
grant select, insert, update, delete on public.fitness_goals to authenticated;
create policy owner_read on public.fitness_goals for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.fitness_goals for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.fitness_goals for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy owner_delete on public.fitness_goals for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.muscle_groups from public, anon, authenticated;
grant select on public.muscle_groups to authenticated;
create policy catalog_read on public.muscle_groups for select to authenticated using (true);

revoke all on table public.exercises from public, anon, authenticated;
grant select on public.exercises to authenticated;
create policy catalog_read on public.exercises for select to authenticated using (true);

revoke all on table public.exercise_muscle_groups from public, anon, authenticated;
grant select on public.exercise_muscle_groups to authenticated;
create policy catalog_read on public.exercise_muscle_groups for select to authenticated using (true);

revoke all on table public.workout_schedules from public, anon, authenticated;
grant select, insert, update, delete on public.workout_schedules to authenticated;
create policy owner_read on public.workout_schedules for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.workout_schedules for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.workout_schedules for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy owner_delete on public.workout_schedules for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.workout_schedule_items from public, anon, authenticated;
grant select, insert, update, delete on public.workout_schedule_items to authenticated;
create policy owner_read on public.workout_schedule_items for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.workout_schedule_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.workout_schedule_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy owner_delete on public.workout_schedule_items for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.workout_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.workout_sessions to authenticated;
create policy owner_read on public.workout_sessions for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.workout_sessions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.workout_sessions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy owner_delete on public.workout_sessions for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.workout_entries from public, anon, authenticated;
grant select, insert, update, delete on public.workout_entries to authenticated;
create policy owner_read on public.workout_entries for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.workout_entries for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.workout_entries for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy owner_delete on public.workout_entries for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.progress_records from public, anon, authenticated;
grant select, insert, update, delete on public.progress_records to authenticated;
create policy owner_read on public.progress_records for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.progress_records for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.progress_records for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy owner_delete on public.progress_records for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.ai_recommendations from public, anon, authenticated;
grant select, insert, update, delete on public.ai_recommendations to authenticated;
create policy owner_read on public.ai_recommendations for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_insert on public.ai_recommendations for insert to authenticated with check ((select auth.uid()) = user_id);
create policy owner_update on public.ai_recommendations for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy owner_delete on public.ai_recommendations for delete to authenticated using ((select auth.uid()) = user_id);

-- 03_seed_data.sql
insert into public.muscle_groups (slug, name) values
  ('quadriceps', 'Quadriceps'), ('glutes', 'Glutes'),
  ('hamstrings', 'Hamstrings'), ('chest', 'Chest'),
  ('triceps', 'Triceps'), ('shoulders', 'Shoulders'),
  ('core', 'Core'), ('upper-back', 'Upper back'), ('biceps', 'Biceps')
on conflict (slug) do nothing;

insert into public.exercises (slug, name, instructions, equipment, difficulty) values
  ('bodyweight-squat', 'Bodyweight squat', 'Bend the hips and knees, then stand up with control.', 'none', 'beginner'),
  ('push-up', 'Push-up', 'Lower your chest toward the floor, then press back up.', 'none', 'intermediate'),
  ('glute-bridge', 'Glute bridge', 'Lie with knees bent and raise your hips, then lower slowly.', 'none', 'beginner'),
  ('forearm-plank', 'Forearm plank', 'Support yourself on forearms and toes and hold your torso steady.', 'none', 'beginner'),
  ('dumbbell-row', 'Dumbbell row', 'Hinge at the hips and draw the dumbbell toward your ribs.', 'dumbbell', 'beginner'),
  ('dumbbell-shoulder-press', 'Dumbbell shoulder press', 'Press the weights overhead and return them to shoulder height.', 'dumbbells', 'intermediate')
on conflict (slug) do nothing;

insert into public.exercise_muscle_groups (exercise_id, muscle_group_id, is_primary)
select e.id, m.id, mapping.is_primary
from (values
  ('bodyweight-squat', 'quadriceps', true), ('bodyweight-squat', 'glutes', false),
  ('push-up', 'chest', true), ('push-up', 'triceps', false), ('push-up', 'shoulders', false),
  ('glute-bridge', 'glutes', true), ('glute-bridge', 'hamstrings', false),
  ('forearm-plank', 'core', true), ('dumbbell-row', 'upper-back', true),
  ('dumbbell-row', 'biceps', false),
  ('dumbbell-shoulder-press', 'shoulders', true), ('dumbbell-shoulder-press', 'triceps', false)
) as mapping(exercise_slug, muscle_slug, is_primary)
join public.exercises e on e.slug = mapping.exercise_slug
join public.muscle_groups m on m.slug = mapping.muscle_slug
on conflict (exercise_id, muscle_group_id) do nothing;

commit;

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

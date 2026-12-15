import { InputError } from './validation.js';

export async function result(query) {
  const response = await query;
  if (response.error) {
    const code = response.error.code;
    if (response.status === 401) throw new InputError('Your session expired. Sign in again.', 401);
    if (['42703', '42P01', 'PGRST202', 'PGRST204', 'PGRST205'].includes(code)) {
      throw new InputError('This feature needs a database update. Apply the missing migration and try again.', 503);
    }
    if (code === 'P0002' || code === 'PGRST116') throw new InputError('Record not found.', 404);
    if (code === '23505') throw new InputError('That record already exists or the plan is already complete.', 409);
    if (code === '55000') throw new InputError('That workout or plan is already closed.', 409);
    if (code === '42501') throw new InputError('You do not have permission for this action.', 403);
    if (code?.startsWith('22') || code?.startsWith('23')) {
      throw new InputError('Check the record values and selected exercises.');
    }
    throw new InputError('Fitness data is unavailable. Check the database setup or try again.', 503);
  }
  return response.data;
}

async function list(query) {
  const rows = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const page = await result(query().range(offset, offset + pageSize - 1));
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export const getProfile = (db, userId) => result(db.from('profiles').select('*').eq('user_id', userId).maybeSingle());
export const getCatalog = db => list(() => db.from('exercises')
  .select('*, exercise_muscle_groups(is_primary,muscle_groups(slug,name))')
  .order('name'));
export const getMuscleGroups = db => list(() => db.from('muscle_groups').select('id,slug,name').order('name'));
export const getExerciseRequests = (db, userId) => list(() => {
  const query = db.from('exercise_requests').select('*').order('requested_at', { ascending: false }).order('id');
  return userId ? query.eq('user_id', userId) : query;
});
export function getSessions(db, start, end) {
  return list(() => {
    let query = db.from('workout_sessions').select('*, workout_entries(*)').not('completed_at', 'is', null)
      .order('completed_at', { ascending: false }).order('id');
    if (start) query = query.gte('completed_at', start);
    if (end) query = query.lt('completed_at', end);
    return query;
  });
}
export const getDrafts = db => list(() => db.from('workout_sessions').select('*')
  .is('completed_at', null).order('created_at', { ascending: false }).order('id'));
export const getSchedules = (db, start, end) => list(() => {
  let query = db.from('workout_schedules').select('*, workout_schedule_items(*), workout_sessions(id, completed_at)')
    .not('workout_sessions.completed_at', 'is', null)
    .order('scheduled_date').order('id');
  if (start) query = query.gte('scheduled_date', start);
  if (end) query = query.lte('scheduled_date', end);
  return query;
});
export const getGoals = db => list(() => db.from('fitness_goals').select('*').order('created_at', { ascending: false }).order('id'));
export const getProgress = db => list(() => db.from('progress_records').select('*').order('measured_at', { ascending: false }).order('id'));
export const getPlans = db => list(() => db.from('ai_recommendations').select('*').order('generated_at', { ascending: false }).order('id'));

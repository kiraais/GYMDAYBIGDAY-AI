import { timedExercise } from "../public/exercise-preferences.js";
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createUserClient } from './supabase.js';
import { getProfile, getCatalog, getDrafts, getSessions, getSchedules, getGoals, getProgress, getPlans, getExerciseRequests, result } from './data.js';
import { choice, goal, InputError, measurement, profile, requireInput, text, uuid, workout } from './validation.js';
import { recommendOptions, selectCyclingWorkoutBatch, VERSION } from './recommendation.js';
import { modelVersion, rankWorkouts } from '../ai/inference/models.js';
import { arangcoAnswer, chatMessages } from './arangco.js';
import { vectorSearch } from './rag.js';
import { admin, hasAdminMembership } from './admin.js';
import { DEFAULT_TIME_ZONE, PAST_SCHEDULE_MESSAGE, scheduleToday } from '../public/schedule-date.js';
import { MIN_PROFILE_HEIGHT_CM, MIN_PROFILE_WEIGHT_KG, recommendationPredatesProfile } from '../public/profile-fields.js';

function clientTimeZone(value) {
  if (typeof value === 'string' && value.length <= 100) {
    try {
      const zone = new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
      if (/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(zone)) return zone;
    } catch { /* Use the application default. */ }
  }
  return DEFAULT_TIME_ZONE;
}

export async function authenticate(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const token = req.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token || token.length > 8192) throw new InputError('Sign in to continue.', 401);
  try {
    req.timeZone = clientTimeZone(req.body?.timeZone);
    req.db = createUserClient(token, req.timeZone);
    const { data, error } = await req.db.auth.getUser(token);
    if (error) {
      const invalid = [400, 401, 403, 422].includes(error.status);
      throw new InputError(invalid ? 'Your session is invalid or expired.' : 'Authentication is unavailable.', invalid ? 401 : 503);
    }
    if (!data.user) throw new InputError('Sign in to continue.', 401);
    req.userId = data.user.id;
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError('Authentication is unavailable. Check Supabase configuration.', 503);
  }
  next();
}

const aiLimit = rateLimit({
  windowMs: 60000, limit: 6, keyGenerator: req => req.userId, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many requests. Try again in a minute.' },
});
const weekAgo = () => new Date(Date.now() - 7 * 86400000).toISOString();
const generatorVersion = modelVersion ? VERSION + '+' + modelVersion : VERSION;
export const api = Router();
api.use(authenticate);
api.get('/access', async (req, res) => res.json({ admin: await hasAdminMembership(req) }));
api.use('/admin', admin);
api.use(async (req, res, next) => {
  if (await hasAdminMembership(req)) throw new InputError('This action is available to members only.', 403);
  next();
});

api.get('/profile', async (req, res) => res.json(await getProfile(req.db, req.userId)));
api.get('/catalog', async (req, res) => res.json(await getCatalog(req.db)));
api.get('/exercise-requests', async (req, res) => res.json(await getExerciseRequests(req.db, req.userId)));
api.post('/exercise-requests', async (req, res) => {
  const body = req.body ?? {};
  const response = await req.db.rpc('submit_exercise_request', {
    exercise_name: text(body.name, 'exercise name', 100),
    exercise_description: text(body.description, 'exercise description', 2000),
    request_reason: text(body.reason, 'request reason', 1000),
    requested_equipment: text(body.equipment, 'equipment', 200, true),
    source_reference: text(body.reference, 'reference', 350, true),
  });
  if (response.error?.code === '23505') throw new InputError('That exercise already exists or you have already requested it.', 409);
  res.status(201).json({ id: await result(response) });
});
api.put('/profile', async (req, res) => {
  requireInput(typeof req.body?.gender === 'string' && req.body.gender.length > 0,
    'Choose a gender or Prefer not to disclose.');
  const value = profile(req.body ?? {});
  requireInput(value.height_cm >= MIN_PROFILE_HEIGHT_CM, 'Enter a height of at least 4 feet.');
  requireInput(value.weight_kg >= MIN_PROFILE_WEIGHT_KG, 'Enter a weight of at least 50 kg.');
  res.json(await result(req.db.from('profiles').upsert({ ...value, user_id: req.userId }).select().single()));
});
api.get('/fitness', async (req, res) => {
  const [catalog, sessions, schedules, goals, progress, recommendations, drafts] = await Promise.all([
    getCatalog(req.db), getSessions(req.db), getSchedules(req.db), getGoals(req.db), getProgress(req.db), getPlans(req.db), getDrafts(req.db),
  ]);
  res.json({ catalog, sessions, schedules, goals, progress, recommendations, drafts, generatorVersion });
});
api.put('/workouts/:kind/:id', async (req, res) => {
  const kind = choice(req.params.kind, 'workout type', ['schedule', 'session']);
  const body = req.body ?? {};
  requireInput(typeof body.editing === 'boolean', 'Specify whether this is an edit.');
  const recordId = uuid(req.params.id);
  const params = workout(body, kind, recordId, body.editing);
  if (kind === 'schedule') requireInput(params.plan_date >= scheduleToday(req.timeZone), PAST_SCHEDULE_MESSAGE);
  if (body.editing && kind === 'session') {
    const draft = await result(req.db.from('workout_sessions').select('id').eq('user_id', req.userId)
      .eq('id', recordId).is('completed_at', null).maybeSingle());
    if (!draft) throw new InputError('Only incomplete workouts may be edited.', 409);
  }
  if (body.editing && kind === 'schedule') {
    const plan = await result(req.db.from('workout_schedules').select('*, workout_sessions(completed_at)')
      .eq('user_id', req.userId).eq('id', recordId).maybeSingle());
    if (!plan || plan.cancelled_at || plan.workout_sessions.some(session => session.completed_at)) {
      throw new InputError('Only planned workouts may be changed.', 409);
    }
  }
  if (kind === 'session' && params.items.length) {
    const exerciseIds = [...new Set(params.items.map(item => item.exercise_id))];
    const exercises = await result(req.db.from('exercises').select('*').in('id', exerciseIds));
    const catalog = new Map(exercises.map(exercise => [exercise.id, exercise]));
    for (const [index, item] of params.items.entries()) {
      const exercise = catalog.get(item.exercise_id);
      requireInput(exercise, 'Choose a valid exercise for set ' + (index + 1) + '.');
      const timed = timedExercise(exercise);
      requireInput(timed ? item.duration_seconds !== null : item.repetitions !== null,
        'Set ' + (index + 1) + ' requires ' + (timed ? 'a duration' : 'repetitions') + '.');
    }
  }
  const id = await result(req.db.rpc('save_workout', params));
  res.json({ id });
});
api.delete('/workouts/:kind/:id', async (req, res) => {
  const kind = choice(req.params.kind, 'workout type', ['schedule', 'session']);
  const id = uuid(req.params.id);
  const query = kind === 'schedule'
    ? req.db.from('workout_schedules').update({ cancelled_at: new Date().toISOString() }).is('cancelled_at', null)
    : req.db.from('workout_sessions').delete().is('completed_at', null);
  const changed = await result(query.eq('user_id', req.userId).eq('id', id).select('id').maybeSingle());
  if (!changed) throw new InputError('That workout or plan is already closed or unavailable.', 409);
  res.sendStatus(204);
});

for (const [path, table, validate] of [
  ['goals', 'fitness_goals', goal], ['measurements', 'progress_records', measurement],
]) {
  api.put('/' + path + '/:id', async (req, res) => {
    const id = uuid(req.params.id);
    const body = req.body ?? {};
    requireInput(typeof body.editing === 'boolean', 'Specify whether this is an edit.');
    const values = validate(body);
    const records = req.db.from(table);
    const query = body.editing
      ? records.update(values).eq('user_id', req.userId).eq('id', id)
      : records.upsert({ ...values, user_id: req.userId, id }, { onConflict: 'id', ignoreDuplicates: true });
    const saved = await result(query.select().maybeSingle());
    if (body.editing && !saved) throw new InputError('Record not found.', 404);
    res.json({ id });
  });
  api.delete('/' + path + '/:id', async (req, res) => {
    await result(req.db.from(table).delete().eq('user_id', req.userId).eq('id', uuid(req.params.id)).select('id').single());
    res.sendStatus(204);
  });
}

const recommendationRequests = new Set();

api.put('/recommendations/:id', aiLimit, async (req, res) => {
  const id = uuid(req.params.id);
  if (recommendationRequests.has(req.userId)) throw new InputError('A recommendation request is already running.', 409);
  recommendationRequests.add(req.userId);
  try {
    const records = req.db.from('ai_recommendations');
    const [currentProfile, prior] = await Promise.all([
      getProfile(req.db, req.userId),
      result(records.select('*').eq('user_id', req.userId).eq('id', id).maybeSingle()),
    ]);
    if (!currentProfile) throw new InputError('Complete your fitness profile before generating a workout.', 422);
    if (prior) {
      if (prior.generator_version !== generatorVersion || recommendationPredatesProfile(prior, currentProfile)) {
        throw new InputError('Your profile or recommendations changed. Generate a new batch.', 409);
      }
      return res.json(prior);
    }

    const [history, catalog, latest] = await Promise.all([
      getSessions(req.db, weekAgo()), getCatalog(req.db),
      result(records.select('*').eq('user_id', req.userId).order('generated_at', { ascending: false }).order('id').limit(1).maybeSingle()),
    ]);
    if (Object.hasOwn(req.body ?? {}, 'previousBatch') && req.body.previousBatch !== (latest?.id ?? null)) {
      throw new InputError('Your recommendations changed. Refresh this page and try again.', 409);
    }

    const preferences = currentProfile.workout_preferences ?? {};
    const profileKey = createHash('sha256').update(JSON.stringify([
      VERSION, currentProfile.experience_level, preferences.objective, preferences.minutes, preferences.frequency,
      [...(preferences.equipment ?? [])].sort(), [...(preferences.injuries ?? [])].sort(), currentProfile.training_constraints,
    ])).digest('hex');
    const sameProfile = latest?.content?.profile_key === profileKey;
    const previousOptions = (latest?.content?.options ?? [latest?.content])
      .filter(plan => Array.isArray(plan?.exercises));
    const previousIds = previousOptions.flatMap(plan => plan.exercises.map(exercise => exercise.exercise_id));
    const seen = new Set([...(sameProfile ? latest.content.exercise_seen ?? [] : []), ...previousIds]);
    const batch = selectCyclingWorkoutBatch(excluded =>
      rankWorkouts(recommendOptions(currentProfile, history, catalog, undefined, excluded),
        currentProfile, history, catalog), seen, previousOptions);
    if (!batch.options.length) {
      return res.json({ noAlternatives: true });
    }

    const source = modelVersion ? 'ai' : 'rule_based';
    const options = batch.options.map(plan => ({
      ...plan, source, model_version: modelVersion,
      explanation: plan.explanation + (!batch.restarted && previousOptions.length
        ? ' Uses different exercises from your previous recommendation batch.' : ''),
    }));
    const saved = await result(records.upsert({
      id, user_id: req.userId, source,
      generator_version: generatorVersion,
      content: { ...options[0], options, profile_key: profileKey, profile_updated_at: currentProfile.updated_at ?? null,
        exercise_seen: batch.exerciseSeen, cycle_restarted: Boolean(batch.restarted),
        previous_batch_id: latest?.id ?? 'initial' },
    }, { onConflict: 'id', ignoreDuplicates: true }).select().maybeSingle());
    return res.json(saved ?? await result(records.select('*').eq('user_id', req.userId).eq('id', id).single()));
  } finally {
    recommendationRequests.delete(req.userId);
  }
});
api.post('/chat', aiLimit, async (req, res) => {
  const { diagnostics, ...response } = await arangcoAnswer(chatMessages(req.body?.messages), {
    timeZone: req.timeZone,
    profile: () => getProfile(req.db, req.userId),
    recommendation: () => result(req.db.from('ai_recommendations').select('content, generated_at, generator_version')
      .eq('user_id', req.userId).order('generated_at', { ascending: false }).order('id').limit(1).maybeSingle()),
    catalog: () => getCatalog(req.db),
    sessions: (start, end) => getSessions(req.db, start, end),
    schedules: (start, end) => getSchedules(req.db, start, end),
    goals: () => getGoals(req.db),
    measurements: () => getProgress(req.db),
  }, undefined, undefined, { search: (query, limit, topic) => vectorSearch(req.db, query, modelVersion, limit, topic) });
  res.json(response);
});

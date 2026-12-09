import { createHash } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createUserClient } from './supabase.js';
import { getProfile, getCatalog, getSessions, getSchedules, getGoals, getProgress, getPlans, result } from './data.js';
import { choice, goal, InputError, measurement, profile, requireInput, text, uuid, workout } from './validation.js';
import { recommendOptions, selectWorkoutBatch, trainingSummary, workoutSignature, VERSION } from './recommendation.js';
import { chat, enhance, modelName, validateEnhancement } from './gemini.js';

export async function authenticate(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const token = req.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token || token.length > 8192) throw new InputError('Sign in to continue.', 401);
  try {
    req.db = createUserClient(token);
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
export const api = Router();
api.use(authenticate);

api.get('/profile', async (req, res) => res.json(await getProfile(req.db, req.userId)));
api.put('/profile', async (req, res) => {
  const value = profile(req.body ?? {});
  if (Object.hasOwn(req.body ?? {}, 'avatar_path')) {
    const path = req.body.avatar_path;
    if (path !== null) {
      const [owner, filename, ...rest] = typeof path === 'string' ? path.split('/') : [];
      requireInput(owner === req.userId && !rest.length && filename?.endsWith('.webp'), 'Invalid profile picture reference.');
      uuid(filename.slice(0, -5));
    }
    value.avatar_path = path;
  }
  res.json(await result(req.db.from('profiles').upsert({ ...value, user_id: req.userId }).select().single()));
});
api.get('/fitness', async (req, res) => {
  const [catalog, sessions, schedules, goals, progress, recommendations] = await Promise.all([
    getCatalog(req.db), getSessions(req.db), getSchedules(req.db), getGoals(req.db), getProgress(req.db), getPlans(req.db),
  ]);
  res.json({ catalog, sessions, schedules, goals, progress, recommendations });
});
api.put('/workouts/:kind/:id', async (req, res) => {
  const kind = choice(req.params.kind, 'workout type', ['schedule', 'session']);
  const body = req.body ?? {};
  requireInput(typeof body.editing === 'boolean', 'Specify whether this is an edit.');
  const id = await result(req.db.rpc('save_workout', workout(body, kind, req.params.id, body.editing)));
  res.json({ id });
});
const workoutTables = { schedule: 'workout_schedules', session: 'workout_sessions' };
api.delete('/workouts/:kind/:id', async (req, res) => {
  const kind = choice(req.params.kind, 'workout type', Object.keys(workoutTables));
  await result(req.db.from(workoutTables[kind]).delete().eq('user_id', req.userId).eq('id', uuid(req.params.id)).select('id').single());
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
    const prior = await result(records.select('*').eq('user_id', req.userId).eq('id', id).maybeSingle());
    if (prior) return res.json(prior);

    const [currentProfile, history, catalog, savedBatches] = await Promise.all([
      getProfile(req.db, req.userId), getSessions(req.db, weekAgo()), getCatalog(req.db),
      result(records.select('*').eq('user_id', req.userId).order('generated_at', { ascending: false }).order('id').limit(20)),
    ]);
    const latest = savedBatches[0];
    if (Object.hasOwn(req.body ?? {}, 'previousBatch') && req.body.previousBatch !== (latest?.id ?? null)) {
      throw new InputError('Your recommendations changed. Refresh this page and try again.', 409);
    }

    const plans = recommendOptions(currentProfile, history, catalog);
    const poolKey = createHash('sha256').update(JSON.stringify([
      VERSION, currentProfile.experience_level, currentProfile.workout_preferences, history, plans,
    ])).digest('hex');
    const previousOptions = (latest?.content?.options ?? [latest?.content]).slice(0, 3);
    const displayed = new Set(previousOptions.filter(plan => Array.isArray(plan?.exercises)).map(workoutSignature));
    const seen = new Set(latest?.content?.pool_key === poolKey ? latest.content.seen : []);
    const batch = selectWorkoutBatch(plans, displayed, seen);
    if (!batch.options.length) {
      return res.json({ noAlternatives: true });
    }

    const version = VERSION + '+' + modelName();
    const cached = new Map();
    for (const record of savedBatches) {
      if (record.content?.pool_key !== poolKey || record.generator_version !== version) continue;
      for (const option of record.content.options) {
        const guidance = option.source === 'ai' && validateEnhancement({ explanation: option.explanation, recovery: option.recovery });
        if (guidance) cached.set(workoutSignature(option), guidance);
      }
    }
    const missing = batch.options.filter(plan => !cached.has(workoutSignature(plan)));
    const enhanced = missing.length && await enhance(missing);
    if (enhanced) missing.forEach((plan, index) => cached.set(workoutSignature(plan), enhanced[index]));
    const options = batch.options.map(plan => {
      const guidance = cached.get(workoutSignature(plan));
      return guidance ? { ...plan, ...guidance, source: 'ai' } : { ...plan, source: 'rule_based' };
    });
    const usesAI = options.some(plan => plan.source === 'ai');
    const saved = await result(records.upsert({
      id, user_id: req.userId, source: usesAI ? 'ai' : 'rule_based',
      generator_version: usesAI ? version : VERSION,
      content: { ...options[0], options, pool_key: poolKey, seen: batch.seen, previous_batch_id: latest?.id ?? 'initial' },
    }, { onConflict: 'id', ignoreDuplicates: true }).select().maybeSingle());
    return res.json(saved ?? await result(records.select('*').eq('user_id', req.userId).eq('id', id).single()));
  } finally {
    recommendationRequests.delete(req.userId);
  }
});
api.post('/chat', aiLimit, async (req, res) => {
  const { messages } = req.body ?? {};
  requireInput(Array.isArray(messages) && messages.length > 0 && messages.length <= 9, 'Invalid conversation history.');
  const history = messages.map((message, index) => {
    const role = index % 2 === 0 ? 'user' : 'model';
    requireInput(message?.role === role, 'Invalid conversation order.');
    return { role, text: text(message.text, 'chat message', role === 'user' ? 1000 : 3500) };
  });
  requireInput(history.at(-1).role === 'user', 'Enter a message to continue.');
  if (!process.env.GEMINI_API_KEY) throw new InputError('The fitness assistant is unavailable. Try again later.', 503);
  const [workouts, catalog, account] = await Promise.all([
    getSessions(req.db, weekAgo()), getCatalog(req.db), getProfile(req.db, req.userId),
  ]);
  const preferences = account?.workout_preferences;
  const context = account && {
    experience: account.experience_level,
    objective: preferences?.objective,
    sessionMinutes: preferences?.minutes,
  };
  try {
    res.json({ reply: await chat(history, trainingSummary(workouts, catalog), context) });
  } catch {
    throw new InputError('The fitness assistant is unavailable. Try again later.', 503);
  }
});

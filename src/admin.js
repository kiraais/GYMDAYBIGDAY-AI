import { Router } from 'express';
import { modelReport, modelVersion } from '../ai/inference/models.js';
import { arangcoAnswer, chatMessages } from './arangco.js';
import { equipmentNames } from '../public/equipment.js';
import { getCatalog, getExerciseRequests, getMuscleGroups, result } from './data.js';
import { choice, InputError, levels, requireInput, text, uuid } from './validation.js';
import rateLimit from 'express-rate-limit';
import { chunksFor, embeddingModel, knowledge, knowledgeGaps, retrievalStatus, vectorSearch } from './rag.js';
import { indexStatus, reindexKnowledge, replaceKnowledgeChunk, stageKnowledge } from './rag-index.js';

export async function hasAdminMembership(req) {
  const membership = await req.db.from('admin_memberships').select('user_id')
    .eq('user_id', req.userId).maybeSingle();
  return Boolean(await result(membership));
}

function muscles(value) {
  requireInput(Array.isArray(value) && value.length <= 50, 'Choose valid muscle groups.');
  return value.map(item => uuid(item).toLowerCase());
}

export const admin = Router();
admin.use(async (req, res, next) => {
  if (!await hasAdminMembership(req)) throw new InputError('Admin access required.', 403);
  next();
});

admin.get('/ai', (req, res) => res.json(modelReport()));
const knowledgeLimit = rateLimit({ windowMs: 60000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
admin.post('/ai/chat', knowledgeLimit, async (req, res) => res.json(await arangcoAnswer(
  chatMessages(req.body?.messages), undefined, undefined, undefined,
  { search: (query, limit, topic) => vectorSearch(req.db, query, modelVersion, limit, topic) })));

admin.get('/ai/knowledge', async (req, res) => {
  res.json({ rows: await indexStatus(req.db), bundled: knowledge().chunks.length,
    model: embeddingModel(), retrieval: retrievalStatus(), gaps: knowledgeGaps() });
});
admin.post('/ai/knowledge/stage', knowledgeLimit, async (req, res) => {
  res.json({ staged: await stageKnowledge(req.db) });
});
admin.post('/ai/knowledge/import', knowledgeLimit, async (req, res) => {
  requireInput(modelVersion && Array.isArray(req.body?.entries) && req.body.entries.length <= 40, 'Invalid knowledge import.');
  const { chunks, issues } = chunksFor(req.body.entries, modelVersion);
  requireInput(!issues.length, issues.join('; '));
  if (req.body.replace === true) {
    requireInput(chunks.length === 1, 'Submit one prepared chunk to update an existing entry.');
    res.json({ updated: await replaceKnowledgeChunk(req.db, chunks[0]) });
    return;
  }
  res.json({ staged: await stageKnowledge(req.db, chunks) });
});
admin.put('/ai/knowledge/review', knowledgeLimit, async (req, res) => {
  const id = text(req.body?.id, 'knowledge ID', 220);
  requireInput(typeof req.body?.approved === 'boolean', 'Choose an approval status.');
  const row = await result(req.db.from('rag_chunks').update(req.body.approved ? { approved: true } :
    { approved: false, embedding: null, embedding_model: null }).eq('id', id)
    .select('id').maybeSingle());
  if (!row) throw new InputError('Knowledge entry unavailable.', 404);
  res.json(row);
});
admin.post('/ai/knowledge/index', knowledgeLimit, async (req, res) => {
  try {
    res.json(await reindexKnowledge(req.db));
  } catch {
    throw new InputError('Indexing unavailable. Check embedding configuration, database setup, or provider quota and retry.', 503);
  }
});

admin.get('/activity', async (req, res) => {
  const period = choice(req.query.days ?? '7', 'reporting period', ['7', '30', '90']);
  const report = await result(req.db.rpc('admin_activity', { period_days: Number(period) }));
  if (!Number.isSafeInteger(report?.memberAccounts) || report.memberAccounts < 0) {
    throw new InputError('Member account totals are unavailable. Apply migration 10 and try again.', 503);
  }
  res.json(report);
});

admin.get('/catalog', async (req, res) => {
  const [catalog, muscles] = await Promise.all([getCatalog(req.db), getMuscleGroups(req.db)]);
  res.json({ catalog, muscles });
});

function catalogExercise(body) {
  const primary = muscles(body.primary);
  const secondary = muscles(body.secondary);
  const all = [...primary, ...secondary];
  requireInput(primary.length && all.length <= 50 && new Set(all).size === all.length,
    'Choose at least one primary muscle and assign each muscle once.');
  const equipment = body.equipment;
  requireInput(Array.isArray(equipment) && equipment.length > 0 && equipment.length <= equipmentNames.size &&
    equipment.every(id => equipmentNames.has(id)) && new Set(equipment).size === equipment.length &&
    (!equipment.includes('none') || equipment.length === 1), 'Choose equipment or Bodyweight.');
  return {
    exercise_name: text(body.name, 'exercise name', 100),
    exercise_instructions: text(body.instructions, 'instructions', 2000),
    equipment_ids: equipment, exercise_difficulty: choice(body.difficulty, 'difficulty', levels),
    movement_type: choice(body.exercise_type, 'exercise type', ['repetitions', 'timed']),
    primary_ids: primary, secondary_ids: secondary,
  };
}

admin.put('/catalog/:id', async (req, res) => {
  const body = req.body ?? {};
  requireInput(typeof body.editing === 'boolean', 'Specify whether this is an edit.');
  const response = await req.db.rpc('admin_save_exercise', {
    exercise_key: uuid(req.params.id), editing: body.editing, ...catalogExercise(body),
  });
  if (response.error?.code === '23505') throw new InputError('This exercise name or record already exists.', 409);
  res.json({ id: await result(response) });
});

admin.get('/exercise-requests', async (req, res) => {
  const [requests, muscleGroups] = await Promise.all([getExerciseRequests(req.db), getMuscleGroups(req.db)]);
  res.json({ requests, muscles: muscleGroups });
});

admin.put('/exercise-requests/:id', async (req, res) => {
  const body = req.body ?? {};
  const decision = choice(body.status, 'review status', ['approved', 'rejected']);
  const remarks = text(body.remarks, 'remarks', 1000, decision === 'approved');
  const exercise = decision === 'approved' ? catalogExercise(body) : {
    exercise_name: null, exercise_instructions: null, equipment_ids: null,
    exercise_difficulty: null, movement_type: null, primary_ids: null, secondary_ids: null,
  };
  const response = await req.db.rpc('review_exercise_request', {
    request_key: uuid(req.params.id), decision, reviewer_remarks: remarks,
    ...exercise,
  });
  if (response.error?.code === '23505') throw new InputError('An exercise with this name already exists.', 409);
  res.json({ status: await result(response) });
});

admin.put('/catalog/:id/archive', async (req, res) => {
  requireInput(typeof req.body?.archive === 'boolean', 'Specify whether to archive this exercise.');
  const id = await result(req.db.rpc('admin_archive_exercise', {
    exercise_key: uuid(req.params.id), archive: req.body.archive,
  }));
  res.json({ id });
});

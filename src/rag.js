import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { modelVersion } from '../ai/inference/models.js';
import { embed, groundedAnswer } from './gemini.js';

export const digest = value => createHash('sha256').update(value).digest('hex');
const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const stop = new Set('a an the i my it to for of is do does did should can how what which and or in on with me about'.split(' '));
const words = value => new Set((clean(value).toLowerCase().match(/[a-z0-9]+/g) ?? [])
  .map(term => term.length > 3 ? term.replace(/s$/, '') : term).filter(term => !stop.has(term)));

export function chunksFor(entries, version) {
  const chunks = [];
  const issues = [];
  const ids = new Set();
  const hashes = new Set();
  for (const entry of entries) {
    if (entry?.approval !== 'approved') continue;
    const { id, topic, source, reviewed } = entry;
    const content = clean(entry.answer);
    if (!clean(id) || !clean(topic) || !content || !clean(source?.title) ||
        !/^\/(?![\/\\])|^https:\/\//i.test(source?.url ?? '') || !clean(reviewed)) {
      issues.push('Missing content or source metadata for ' + (id || 'unnamed entry'));
      continue;
    }
    if (ids.has(id) || hashes.has(digest(content.toLowerCase()))) {
      issues.push('Duplicate entry ' + id);
      continue;
    }
    ids.add(id);
    hashes.add(digest(content.toLowerCase()));
    let start = 0;
    let part = 0;
    while (start < content.length) {
      const limit = Math.min(start + 1000, content.length);
      const boundary = content.lastIndexOf(' ', limit);
      const end = limit < content.length && boundary > start + 800 ? boundary : limit;
      const body = content.slice(start, end).trim();
      chunks.push({ id: version + ':' + id + ':' + part++, topic, version, body,
        keywords: clean(entry.keywords), source, reviewed,
        hash: digest(JSON.stringify([topic, entry.keywords, body, source, reviewed])) });
      if (end === content.length) break;
      start = end - 150;
    }
  }
  return { chunks, issues };
}

export function loadKnowledge(version = modelVersion) {
  if (!/^arangco-v[12]$/.test(version ?? '')) return { chunks: [], issues: [] };
  const revision = version.at(-1);
  const entries = ['fitness', 'application'].flatMap(name =>
    JSON.parse(readFileSync(new URL('../ai/datasets/' + name + '.v' + revision + '.json', import.meta.url), 'utf8')));
  for (const name of ['rag-application', 'rag-fitness']) {
    entries.push(...JSON.parse(readFileSync(new URL('../ai/datasets/' + name + '.v1.json', import.meta.url), 'utf8')));
  }
  const currentAnswers = {
    workout_draft: 'To finish an existing incomplete workout, open Workout Log, select Continue, and choose Complete Workout after entering your sets and times. New workouts are saved on completion.',
    logging: 'Start a planned or recommended workout, or use Log workout to record a past session. Enter each completed set and the workout times, then choose Complete Workout.',
    schedule: 'Open Schedule, choose New plan, and select today or a future date. Use Edit or reschedule on an active plan to move it.',
    week_fill: 'Schedule plans manually. Open Schedule, select New plan, and choose today or a future date. Existing plans stay on your calendar.',
  };
  return chunksFor(entries.map(entry => Object.hasOwn(currentAnswers, entry.id)
    ? { ...entry, answer: currentAnswers[entry.id] } : entry), version);
}

let bundled;
const counters = { lookups: 0, insufficient: 0, vectorFailures: 0, grounded: 0 };
export const retrievalStatus = () => ({ ...counters });
const gaps = [];
export const knowledgeGaps = () => gaps.slice().reverse();
export function recordKnowledgeGap(intent, reason, diagnostics) {
  gaps.push({ intent, reason, at: new Date().toISOString(), evidenceCount: diagnostics?.selected ?? 0 });
  if (gaps.length > 50) gaps.shift();
}
export function knowledge() {
  return bundled ??= loadKnowledge();
}

export function lexicalSearch(query, chunks) {
  const terms = words(query);
  return chunks.map(chunk => {
    const keywords = words(chunk.keywords);
    const body = words(chunk.body);
    const matches = [...terms].filter(term => keywords.has(term) || body.has(term));
    const score = matches.reduce((sum, term) => sum + (keywords.has(term) ? 2 : 1), 0) / Math.max(terms.size, 1);
    return { chunk, score, matches: matches.length };
  }).filter(item => item.matches >= 2 && item.score >= 0.35)
    .sort((a, b) => b.score - a.score).map(item => item.chunk);
}

export function fuse(lexical, semantic, limit) {
  const ranked = new Map();
  for (const hits of [lexical, semantic]) {
    hits.forEach((chunk, index) => {
      const key = chunk.hash;
      const previous = ranked.get(key);
      ranked.set(key, { chunk, score: (previous?.score ?? 0) + 1 / (10 + index) });
    });
  }
  return [...ranked.values()].sort((a, b) => b.score - a.score).slice(0, limit).map(item => item.chunk);
}

export const embeddingModel = () => process.env.GEMINI_EMBEDDING_MODEL?.trim() || null;

export async function vectorSearch(db, question, version, limit, topic = null) {
  const model = embeddingModel();
  if (!model || !db || !version) return [];
  const [vector] = await embed([question], model, 'RETRIEVAL_QUERY');
  const threshold = Number(process.env.RAG_SIMILARITY_THRESHOLD ?? 0.68);
  const { data, error } = await db.rpc('search_rag_chunks', {
    query_embedding: JSON.stringify(vector), embedding_model: model, dataset_version: version,
    match_count: limit, minimum_similarity: Number.isFinite(threshold) ? Math.max(0, Math.min(1, threshold)) : 0.68,
    match_category: topic,
  }).abortSignal(AbortSignal.timeout(3000));
  if (error) throw error;
  return data ?? [];
}

export async function ragAnswer(question, { search, generate = groundedAnswer, topic } = {}) {
  const topK = Number(process.env.RAG_TOP_K ?? 5);
  const limit = Number.isInteger(topK) ? Math.max(1, Math.min(10, topK)) : 5;
  const lexical = lexicalSearch(question, topic ? knowledge().chunks.filter(chunk => chunk.topic === topic) :
    knowledge().chunks).slice(0, limit);
  let semantic = [];
  let vectorFailed = false;
  try {
    if (search) semantic = await search(question, limit, topic);
  } catch {
    vectorFailed = true;
  }
  semantic = semantic.filter(chunk => {
    const key = chunk.id?.split(':')[1];
    if (key !== 'week_fill' && key !== 'schedule') return true;
    return knowledge().chunks.some(current => current.id === chunk.id && current.hash === chunk.hash);
  });
  const configuredBudget = Number(process.env.RAG_CONTEXT_CHARACTERS ?? 3000);
  let budget = Number.isInteger(configuredBudget) ? Math.max(1000, Math.min(10000, configuredBudget)) : 3000;
  const evidence = fuse(lexical, semantic, limit).filter(chunk => {
    if (chunk.body.length > budget) return false;
    budget -= chunk.body.length;
    return true;
  });
  const diagnostics = { lexical: lexical.length, semantic: semantic.length, vectorFailed,
    vectorConfigured: Boolean(search && embeddingModel()), selected: evidence.length };
  counters.lookups++;
  if (vectorFailed) counters.vectorFailures++;
  if (!evidence.length) {
    counters.insufficient++;
    return { diagnostics };
  }
  const output = await Promise.resolve().then(() => generate(question, evidence)).catch(() => null);
  if (output?.answer && Array.isArray(output.citations) && output.citations.length &&
      output.citations.every(id => Number.isInteger(id) && id >= 1 && id <= evidence.length)) {
    const sources = [...new Set(output.citations)].map(id => evidence[id - 1].source);
    counters.grounded++;
    return { answer: output.answer, sources: uniqueSources(sources), mode: 'rag_grounded', diagnostics };
  }
  diagnostics.generationFailed = Boolean(generate !== groundedAnswer ||
    (process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL));
  return { answer: evidence.slice(0, 2).map(item => item.body).join('\n\n'),
    sources: uniqueSources(evidence.slice(0, 2).map(item => item.source)), mode: 'dataset', diagnostics };
}

const uniqueSources = sources => [...new Map(sources.map(source => [source.url, source])).values()];

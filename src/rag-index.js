import { embed } from './gemini.js';
import { embeddingModel, knowledge } from './rag.js';
import { result } from './data.js';

const fields = 'id,topic,version,body,keywords,source,reviewed,hash,approved,embedding_model';

export async function indexStatus(db) {
  return await result(db.from('rag_chunks').select(fields).order('id').limit(1000));
}

export async function stageKnowledge(db, chunks = knowledge().chunks) {
  if (!chunks.length) return 0;
  const existing = new Map((await indexStatus(db)).map(row => [row.id, row]));
  const newRows = chunks.filter(chunk => !existing.has(chunk.id));
  if (newRows.length) await result(db.from('rag_chunks').upsert(
    newRows.map(chunk => ({ ...chunk, approved: false })), { onConflict: 'id', ignoreDuplicates: true }));
  return newRows.length;
}

export async function replaceKnowledgeChunk(db, chunk) {
  const current = await result(db.from('rag_chunks').select('hash').eq('id', chunk.id).maybeSingle());
  if (!current || current.hash === chunk.hash) return false;
  const updated = await result(db.from('rag_chunks').update({
    ...chunk, approved: false, embedding_model: null, embedding: null,
  }).eq('id', chunk.id).eq('hash', current.hash).select('id').maybeSingle());
  return Boolean(updated);
}

export async function reindexKnowledge(db) {
  const model = embeddingModel();
  if (!model || !process.env.GEMINI_API_KEY) throw new Error('Embedding configuration unavailable');
  const pending = (await indexStatus(db)).filter(row => row.approved && row.embedding_model !== model);
  const batch = pending.slice(0, 12);
  if (!batch.length) return { indexed: 0, remaining: 0 };
  const contents = batch.map(row => row.keywords + '\n' + row.body);
  let vectors;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      vectors = await embed(contents, model, 'RETRIEVAL_DOCUMENT');
      break;
    } catch (error) {
      if (attempt || ![429, 503].includes(Number(error.status))) throw error;
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }
  const updated = await Promise.all(batch.map((row, index) => result(db.from('rag_chunks')
    .update({ embedding_model: model, embedding: JSON.stringify(vectors[index]) })
    .eq('id', row.id).eq('hash', row.hash).eq('approved', true).select('id').maybeSingle())));
  const indexed = updated.filter(Boolean).length;
  return { indexed, remaining: pending.length - indexed };
}

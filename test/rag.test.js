import assert from 'node:assert/strict';
import test from 'node:test';
import { chunksFor, fuse, knowledge, lexicalSearch, ragAnswer } from '../src/rag.js';
import { embed, groundedAnswer } from '../src/gemini.js';

test('knowledge preparation validates sources, excludes drafts and chunks long entries', () => {
  const entry = { id: 'fixture', topic: 'application', answer: 'A reviewed paragraph. '.repeat(120),
    keywords: 'fixture example', approval: 'approved', reviewed: '2026-12-14',
    source: { title: 'Fictional test source', url: '/fixture' } };
  const input = [entry, entry, { ...entry, id: 'draft', approval: 'pending' },
    { ...entry, id: 'unsafe', source: { title: 'Unsafe source', url: '//invalid.com' } }];
  const prepared = chunksFor(input, 'fixture');
  assert.equal(prepared.issues.length, 2);
  assert.ok(prepared.chunks.length > 1);
  assert.ok(prepared.chunks.every(chunk => chunk.body.length <= 1000));
  assert.deepEqual(prepared.chunks, chunksFor(input, 'fixture').chunks);
  assert.deepEqual(knowledge().issues, []);
});

test('hybrid ranking deduplicates and rewards agreement between retrieval paths', () => {
  const [a, b, c] = knowledge().chunks;
  assert.deepEqual(fuse([a, b], [c, b], 3), [b, a, c]);
  assert.deepEqual(lexicalSearch('explain quantum teleportation', knowledge().chunks), []);
});

test('grounded generation returns only sources from retrieved evidence', async () => {
  const volume = knowledge().chunks.find(chunk => chunk.id.includes(':volume:'));
  const result = await ragAnswer('Compare weekly strength training sets and muscle growth', {
    search: async () => [volume],
    generate: async (_question, evidence) => {
      assert.equal(evidence[0].id, volume.id);
      return { answer: 'Build training volume gradually.', citations: [1] };
    },
  });
  assert.equal(result.mode, 'rag_grounded');
  assert.deepEqual(result.sources, [volume.source]);
  const failed = await ragAnswer('Compare weekly strength training sets and muscle growth', {
    search: async () => { throw new Error('Fixture timeout'); },
    generate: async () => ({ answer: 'Unverified answer', citations: [999] }),
  });
  assert.equal(failed.mode, 'dataset');
  assert.equal(failed.diagnostics.vectorFailed, true);
  assert.doesNotMatch(failed.answer, /Unverified answer/);
});

test('Gemini adapters submit task-specific normalized embeddings and bounded evidence', async t => {
  const before = process.env;
  process.env = { ...before, GEMINI_API_KEY: 'test-placeholder', GEMINI_MODEL: 'fixture' };
  t.after(() => { process.env = before; });
  const mocked = t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    const body = JSON.parse(options.body);
    if (url.pathname.endsWith(':batchEmbedContents')) {
      assert.equal(body.requests.length, 2);
      for (const request of body.requests) {
        assert.equal(request.taskType, 'RETRIEVAL_DOCUMENT');
        assert.equal(request.outputDimensionality, 768);
      }
      return Response.json({ embeddings: body.requests.map(() => ({ values: Array(768).fill(2) })) });
    }
    assert.ok(url.pathname.endsWith(':generateContent'));
    const prompt = JSON.parse(body.contents[0].parts[0].text);
    assert.match(prompt.question, /\[email removed\]/);
    assert.deepEqual(prompt.evidence, [{ id: 1, text: 'Approved evidence.' }]);
    return Response.json({ candidates: [{ content: { role: 'model',
      parts: [{ text: JSON.stringify({ answer: 'Fixture answer.', citations: [1] }) }] },
    }] });
  });
  const vectors = await embed(['first fixture', 'second fixture'], 'gemini-embedding-001', 'RETRIEVAL_DOCUMENT');
  assert.ok(Math.abs(Math.hypot(...vectors[0]) - 1) < 1e-10);
  assert.deepEqual(await groundedAnswer('Question from fixture@example.com', [{ body: 'Approved evidence.' }]),
    { answer: 'Fixture answer.', citations: [1] });
  assert.equal(mocked.mock.callCount(), 2);
});

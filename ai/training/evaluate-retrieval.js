import { classify, retrieve } from '../inference/models.js';
import { knowledge, lexicalSearch } from '../../src/rag.js';

// Manually labeled paraphrases written for this runtime check, outside the training files.
const cases = [
  ['Where do I see yesterday’s cancelled plan?', 'schedule_history'],
  ['Can I fill the open days without replacing existing plans?', 'week_fill'],
  ['Where do I record a previously completed workout?', 'logging'],
  ['How can I adjust my preferred workout duration?', 'duration'],
  ['How many strength workouts each week are recommended for general health?', 'frequency'],
  ['What is the difference between moderate and vigorous intensity?', 'intensity'],
  ['How can increasing weekly sets help muscle growth?', 'volume'],
  ['What happens to my training routine when my equipment changes?', 'equipment'],
];
const id = chunk => chunk.id.split(':')[1];
const methods = {
  original: question => [retrieve(question, classify(question).intent)?.id].filter(Boolean),
  lexical: question => lexicalSearch(question, knowledge().chunks).slice(0, 5).map(id),
};
for (const [name, search] of Object.entries(methods)) {
  const results = cases.map(([question, expected]) => {
    const hits = search(question);
    return { rank: hits.indexOf(expected) + 1, returned: hits.length };
  });
  const mean = metric => results.reduce((sum, row) => sum + metric(row), 0) / results.length;
  console.log(JSON.stringify({ method: name, cases: cases.length,
    precisionAt5: mean(row => row.rank ? 1 / 5 : 0),
    recallAt5: mean(row => Number(row.rank > 0)), mrrAt5: mean(row => row.rank ? 1 / row.rank : 0) }));
}

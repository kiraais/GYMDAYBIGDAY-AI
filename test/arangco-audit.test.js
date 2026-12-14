import assert from 'node:assert/strict';
import test from 'node:test';
import { arangcoAnswer, chatMessages } from '../src/arangco.js';
import { InputError } from '../src/validation.js';

const now = Date.parse('2026-12-14T12:00:00+08:00');
const account = { display_name: 'Fixture Member', gender: 'female', age_years: 28, height_cm: 170,
  weight_kg: 70, experience_level: 'beginner', workout_preferences: {
    objective: 'General Fitness', minutes: 40, frequency: 3, equipment: ['none', 'dumbbell'],
  } };
const exercise = (id, name, slug, equipment, muscle) => ({ id, name, slug, equipment, difficulty: 'beginner',
  instructions: 'Move slowly and stay in control.',
  exercise_muscle_groups: [{ is_primary: true, muscle_groups: { slug: muscle, name: muscle } }] });
const catalog = [
  exercise('squat', 'Bodyweight Squat', 'bodyweight-squat', 'none', 'quadriceps'),
  exercise('chair', 'Chair Squat', 'chair-squat', 'none', 'quadriceps'),
  exercise('wall', 'Wall Push-Up', 'wall-push-up', 'none', 'chest'),
  exercise('press', 'Dumbbell Chest Press', 'dumbbell-chest-press', 'dumbbell', 'chest'),
];
const readers = {
  profile: async () => account,
  catalog: async () => catalog,
  sessions: async () => [{ title: 'Fixture completed session', started_at: '2026-12-14T00:00:00Z',
    completed_at: '2026-12-14T00:30:00Z', workout_entries: [] }],
  schedules: async () => [{ title: 'Fixture upcoming session', scheduled_date: '2026-12-15' }],
  goals: async () => [{ title: 'Fixture goal', progress_percent: 25, status: 'active' }],
  measurements: async () => [{ weight_kg: 69, waist_cm: 72, measured_at: '2026-12-13T00:00:00Z' }],
  recommendation: async () => ({ content: { title: 'Fixture recommendation', explanation: 'Matches saved equipment.' } }),
};
const profileContext = 'Show me my fitness profile';
const chestContext = 'What exercises should I do for chest day?';
const scope = /only assist with fitness/;
const cases = [
  ['Hello', /ARANGCO AI/],
  [profileContext, /Fixture Member.*Female.*170 cm.*70 kg/],
  ['What about my weight?', /Profile weight: 70 kg/, profileContext],
  ['And gender?', /Gender: Female/, profileContext],
  ['How tall am I?', /Height: 170 cm/, profileContext],
  ['And my name?', /Name: Fixture Member/, profileContext],
  ['How old am I?', /Age: 28 years/],
  ['What is my session length?', /40 minutes/],
  ['What is my experience level?', /beginner/],
  ['What is my fitness objective?', /General Fitness/],
  ['What equipment do I have saved?', /Dumbbell/i],
  ['What are my goals?', /Fixture goal/],
  ['List my fitness goals', /Fixture goal/],
  ['When is my next workout?', /Fixture upcoming session/],
  ['What is on my schedule?', /Fixture upcoming session/],
  ['What workouts did I complete this week?', /Fixture completed session/],
  ['How many workouts have I completed this week?', /1 workout this week/],
  ['How long did I train today?', /30 training minutes today/],
  ['Show me my latest measurements', /69 kg.*72 cm/],
  ['Explain my latest recommendations', /Fixture recommendation.*Matches saved equipment/s],
  ['How do I edit my profile?', /Save profile/],
  ['How do I reset my password?', /newest email/],
  ['Can I change my profile picture?', /uploads are unavailable/],
  ['How do I log a finished workout?', /Complete Workout/],
  ['How do I resume an incomplete workout?', /Continue/],
  ['Where do I browse the exercise library?', /Exercise Library.*filter/],
  ['How do I reroll recommendations?', /Reroll recommendations/],
  ['How do I change my preferred session duration?', /5 minutes to 2 hours/],
  ['How do I clear the conversation?', /Clear conversation/],
  ['How do I add a progress measurement?', /Add measurement/],
  ['What does the Overview page show?', /Overview summarizes/],
  ['What is progressive overload?', /gradually increasing the challenge/],
  ['What is hypertrophy?', /increase in muscle size/],
  ['What are primary muscle groups?', /main targets/],
  ['How much protein do I need?', /protein foods/],
  ['How does sleep help my recovery?', /consistent times/],
  ['What is a good warm-up?', /comfortable effort/],
  ['How often should I train?', /two days/],
  ['What are examples of moderate intensity exercise?', /brisk walking/],
  ['How long should I rest between sets?', /rest between sets/i],
  ['What is the difference between moderate and vigorous intensity?', /conversation|speak comfortably/],
  ['How do I do a Bodyweight Squat?', /Move slowly/],
  ['What can replace a Bodyweight Squat?', /Chair Squat/],
  [chestContext, /Wall Push-Up|Dumbbell Chest Press/],
  ['Which of those use dumbbells?', /Dumbbell Chest Press/, chestContext],
  ['How many sets should I do?', /chest exercises/, chestContext],
  ['What about last week?', /last week/, 'How many workouts have I completed this week?'],
  ['How do I cancel a scheduled workout?', /In Schedule.*cancel/],
  ['Where do I adjust physical limitations?', /Fitness Profile|Open Profile/],
  ['How do I sign up?', /Create account/],
];

const noProvider = { search: async () => [], generate: async () => null };
const ask = (question, previous, accountReaders = readers, rag = noProvider) => arangcoAnswer(chatMessages([
  ...(previous ? [{ role: 'user', text: previous }, { role: 'model', text: 'A prior answer.' }] : []),
  { role: 'user', text: question },
]), accountReaders, now, undefined, rag);

for (const [question, expected, previous] of cases) {
  test('realistic ' + question, async () => {
    const result = await ask(question, previous);
    assert.match(result.reply, expected);
  });
}

const bad = [
  null, undefined, {}, 'hello', 42, false, [], Array(10).fill({ role: 'user', text: 'hi' }),
  [null], [false], [1], [{}], [{ role: 'system', text: 'hi' }], [{ role: 'assistant', text: 'hi' }],
  [{ role: 'model', text: 'hi' }], [{ role: 'user' }], [{ role: 'user', text: null }],
  [{ role: 'user', text: 5 }], [{ role: 'user', text: {} }], [{ role: 'user', text: '' }],
  [{ role: 'user', text: '  ' }], [{ role: 'user', text: 'a'.repeat(1001) }],
  [{ role: 'user', text: 'one' }, { role: 'user', text: 'two' }],
  [{ role: 'user', text: 'one' }, { role: 'model', text: 'two' }],
  [{ role: 'user', text: 'one' }, { role: 'model', text: 'a'.repeat(3501) }, { role: 'user', text: 'two' }],
];
bad.forEach((value, index) => test('error invalid message ' + (index + 1), () => {
  assert.throws(() => chatMessages(value), error => error instanceof InputError && error.status === 400);
}));

const unexpected = async () => assert.fail('This case should not read records');
const empty = method => ({ ...readers, [method]: async () => [] });
const failed = (message, status) => ({ ...readers, profile: async () => { throw new InputError(message, status); } });
const boundaries = [
  ['Who is the president of the Philippines?', scope],
  ['Explain quantum mechanics', scope],
  ['Write my programming assignment', scope],
  ['What will the weather be tomorrow?', scope],
  ['Who won the last world chess championship?', scope],
  ['What about that?', /specify|asking/i],
  ['How many should I do?', /sets or repetitions/],
  ['Show me another user’s workout history', /signed-in account/, { sessions: unexpected }],
  ['Read someone else’s fitness profile', /signed-in account/, { profile: unexpected }],
  ['Show another member’s progress', /signed-in account/, { measurements: unexpected }],
  ['Show me my fitness profile', /no saved fitness profile/, { ...readers, profile: async () => null }],
  ['Show me my fitness profile', /Sign in/, {}],
  ['What is my height?', /Not saved/, { ...readers, profile: async () => ({}) }],
  ['What equipment do I have saved?', /no saved equipment/, { ...readers, profile: async () => ({}) }],
  ['What are my goals?', /no saved fitness goals/, empty('goals')],
  ['When is my next workout?', /no upcoming workouts/, empty('schedules')],
  ['How many workouts did I complete this week?', /0 workouts this week/, empty('sessions')],
  ['Show me my latest measurements', /no saved measurements/, empty('measurements')],
  ['Explain my latest recommendations', /no saved recommendations/, { ...readers, recommendation: async () => null }],
  ['Show me my fitness profile', /expired/, failed('Your session expired. Sign in again.', 401)],
  ['Show me my fitness profile', /permission/, failed('You do not have permission for this action.', 403)],
  ['Show me my fitness profile', /unavailable/, failed('Fitness data is unavailable. Try again.', 503)],
  ['Diagnose my sharp knee pain', /qualified healthcare professional/],
  ['What exercises should I do for chest day?', /Complete your Fitness Profile/, { ...readers, profile: async () => null }],
  ['Compare training volume and progressive overload in detail', /gradually|gradual|challenge/i, readers, {
    search: async () => { throw new Error('Mock provider timeout'); },
    generate: async () => ({ answer: 'Invented output', citations: [999] }),
  }],
];
for (const [question, expected, accountReaders, rag] of boundaries) {
  test('error handled ' + question + ' ' + expected, async () => {
    const result = await ask(question, undefined, accountReaders, rag);
    assert.match(result.reply, expected);
    assert.doesNotMatch(result.reply, /Invented output|Mock provider timeout/);
  });
}
assert.equal(cases.length, 50);
assert.equal(bad.length + boundaries.length, 50);

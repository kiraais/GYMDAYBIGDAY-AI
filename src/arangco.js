import { classify, exerciseSource, modelVersion, rankWorkouts, retrieve } from '../ai/inference/models.js';
import { exercisePreferences, primaryMuscles, swapExercise } from '../public/exercise-preferences.js';
import { trackedGoals } from '../public/analytics.js';
import { equipmentLabel } from '../public/equipment.js';
import { randomUUID } from 'node:crypto';
import { knowledge, ragAnswer, recordKnowledgeGap } from './rag.js';
import { recommendOptions } from './recommendation.js';
import { InputError, requireInput, text } from './validation.js';

const DAY = 86400000;
const AUTO_TOPICS = new Set(['strength', 'frequency', 'cardio', 'recovery', 'nutrition', 'application']);
const unknown = 'I don’t have enough verified information to answer that accurately. Try giving the exercise name or describing the fitness or app topic.';
const clarify = 'Are you asking about an exercise, sets or repetitions, workouts per week, or an app feature?';
const scope = 'I can only assist with fitness-related information and services available within GymDayBigDay AI.';
const scheduleQuestion = /\b(?:schedule|scheduled|upcoming|calendar|planned|next (?:workout|session))\b/i;
const privateSubject = /\b(?:another|other|someone else(?:['’]s)?)\s+(?:user|member|account|person)s?\b|\bsomeone else['’]s\b/i;
const savedEquipment = /\b(?:my equipment|equipment (?:do i have|i have|have i)\s+(?:saved|selected)|equipment (?:is|did i) (?:saved|save))\b/i;
const profileRequest = /\b(?:my|mine)\b.*\b(?:fitness profile|profile|training preferences)\b/i;
const profileFields = [
  [/\b(?:name|display name)\b/i, 'Name', account => account.display_name],
  [/\b(?:gender|sex)\b/i, 'Gender', account => ({ male: 'Male', female: 'Female' })[account.gender]],
  [/\b(?:age|how old)\b/i, 'Age', account => account.age_years && account.age_years + ' years old'],
  [/\b(?:height|how tall)\b/i, 'Height', account => account.height_cm && account.height_cm + ' cm'],
  [/\b(?:weight|weigh)\b/i, 'Profile weight', account => account.weight_kg && account.weight_kg + ' kg'],
  [/\b(?:fitness goal|objective)\b/i, 'Fitness objective', (_, prefs) => prefs.objective],
  [/\b(?:experience|level)\b/i, 'Experience level', account => account.experience_level],
  [/\b(?:equipment)\b/i, 'Equipment', (_, prefs) => prefs.equipment?.map(equipmentLabel).join(', ')],
  [/\b(?:duration|session length|preferred minutes)\b/i, 'Preferred session length', (_, prefs) => prefs.minutes && prefs.minutes + ' minutes'],
  [/\b(?:frequency|workouts per week)\b/i, 'Workout frequency', (_, prefs) => prefs.frequency && prefs.frequency + ' workouts per week'],
  [/\b(?:limitations|exclusions|injuries)\b/i, 'Saved limitations', (_, prefs) => prefs.injuries?.join(', ')],
];
const directTopics = [
  [/\b(?:cancel|reschedule)\b.*\b(?:plan|planned|schedule\w*|workout)\b/i, 'schedule_history'],
  [/\b(?:adjust|edit|change|update|set)\b.*\b(?:physical limitations|exercise exclusions)\b/i, 'exercise_exclusions'],
  [/\b(?:reset|forgot|recover)\b.*\bpassword\b/i, 'expired_recovery'],
  [/\b(?:edit|change|update)\b.*\b(?:my |fitness )?profile\b(?!\s+(?:picture|photo|image|avatar))/i, 'profile'],
  [/\b(?:progressive overload|hypertrophy)\b/i, 'progressive_overload'],
  [/\bwhat (?:is|are) (?:a )?(?:primary |secondary )?muscle groups?\b/i, 'muscle_groups'],
  [/\b(?:how much|how many grams)\b.*\bprotein\b/i, 'protein_basics'],
  [/\b(?:sleep|sleeping)\b.*\b(?:recover\w*|train\w*)\b|\b(?:recover\w*|train\w*)\b.*\bsleep\b/i, 'sleep_recovery'],
];
const aliases = new Map([
  ['chest', /\b(?:chest|pecs|pectorals)\b/i], ['biceps', /\bbiceps?\b/i], ['triceps', /\btriceps?\b/i],
  ['upper-back', /\b(?:upper back|back|lats)\b/i], ['lower-back', /\blower back\b/i],
  ['quadriceps', /\b(?:quadriceps|quads|thighs|legs)\b/i], ['glutes', /\bglutes?\b/i],
  ['hamstrings', /\bhamstrings?\b/i], ['shoulders', /\b(?:shoulders?|delts)\b/i],
  ['core', /\b(?:abs|abdominals|core)\b/i], ['calves', /\b(?:calves|calf)\b/i], ['adductors', /\badductors?\b/i],
]);
const normalize = value => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const reply = (message, sources = [], source = sources.length ? 'verified' : 'local') =>
  ({ reply: message, sources, source, modelVersion });

export function chatMessages(messages) {
  requireInput(Array.isArray(messages) && messages.length > 0 && messages.length <= 9, 'Invalid conversation history.');
  const history = messages.map((message, index) => {
    const role = index % 2 === 0 ? 'user' : 'model';
    requireInput(message?.role === role, 'Invalid conversation order.');
    return { role, text: text(message.text, 'chat message', role === 'user' ? 1000 : 3500) };
  });
  requireInput(history.at(-1).role === 'user', 'Enter a message to continue.');
  return history;
}

function findExercise(question, catalog) {
  const normalized = ' ' + normalize(question) + ' ';
  return catalog.filter(exercise => !exercise.archived_at && [exercise.name, exercise.slug].some(name =>
    name && normalized.includes(' ' + normalize(name) + ' ')))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

export function chatPeriod(question, now) {
  // Manila has a fixed UTC+08:00 offset and no daylight-saving transitions.
  const local = new Date(now + 8 * 3600000);
  const today = local.toISOString().slice(0, 10);
  const midnight = Date.parse(today + 'T00:00:00+08:00');
  const monday = midnight - ((local.getUTCDay() + 6) % 7) * DAY;
  if (/\blifetime\b|\ball time\b|\bever\b/i.test(question)) return { start: null, end: now + 1, label: 'across all recorded dates' };
  if (/\blast week\b/i.test(question)) return { start: monday - 7 * DAY, end: monday, label: 'last week' };
  if (/\bthis month\b/i.test(question)) return { start: Date.parse(today.slice(0, 7) + '-01T00:00:00+08:00'), end: now + 1, label: 'this month' };
  if (/\btoday\b/i.test(question)) return { start: midnight, end: now + 1, label: 'today' };
  return { start: monday, end: now + 1, label: 'this week' };
}

async function personal(question, readers, now) {
  if (scheduleQuestion.test(question) && !/\b(?:completed|finished|logged)\b/i.test(question)) {
    const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
    const end = new Date(now + 14 * DAY + 8 * 3600000).toISOString().slice(0, 10);
    const entries = (await readers.schedules(today, end)).filter(plan => !plan.cancelled_at && !plan.workout_sessions?.length);
    return reply(entries.length ? 'Your next planned workouts: ' +
      entries.slice(0, 5).map(plan => plan.scheduled_date + ' — ' + plan.title).join('; ') + '.'
      : 'You have no upcoming workouts scheduled in the next two weeks.');
  }
  if (/\bgoals?\b/i.test(question)) {
    const goals = await readers.goals();
    if (!goals.length) return reply('You have no saved fitness goals. You can add one from Progress.');
    const automatic = goals.some(goal => goal.tracking_type && goal.tracking_type !== 'manual' && goal.status !== 'cancelled');
    // Automatic goals use the same source data and calculation as the Progress page.
    const [sessions, progress] = automatic ? await Promise.all([readers.sessions(), readers.measurements()]) : [[], []];
    return reply('Your saved goals: ' + trackedGoals({ goals, sessions, progress }, now).slice(0, 5)
      .map(goal => goal.title + ' (' + goal.progress_percent + '%, ' + goal.status + ')').join('; ') + '.');
  }
  if (/\b(?:measurement|measurements|progress|weight|waist)\b/i.test(question)) {
    const [latest] = await readers.measurements();
    if (!latest) return reply('You have no saved measurements yet. You can add one from Progress.');
    const values = [[latest.weight_kg, ' kg body weight'], [latest.waist_cm, ' cm waist'], [latest.body_fat_percent, '% body fat']]
      .filter(([value]) => value != null).map(([value, unit]) => value + unit);
    return reply('Your latest saved measurements on ' + latest.measured_at.slice(0, 10) + ': ' + values.join(', ') + '.');
  }
  const { start, end, label } = chatPeriod(question, now);
  const sessions = await readers.sessions(start === null ? undefined : new Date(start).toISOString(), new Date(end).toISOString());
  const completed = sessions.length;
  if (/\b(?:how long|minutes|training time|duration)\b/i.test(question)) {
    const minutes = Math.round(sessions.reduce((sum, session) =>
      sum + (Date.parse(session.completed_at) - Date.parse(session.started_at)) / 60000, 0));
    return reply('You logged ' + minutes + ' training minutes ' + label + '.');
  }
  const recent = !/\b(?:how many|count|number)\b/i.test(question) && completed
    ? ' Recent sessions: ' + sessions.slice(0, 5).map(session => session.title).join('; ') + '.' : '';
  return reply('You completed ' + completed + (completed === 1 ? ' workout ' : ' workouts ') + label + '.' + recent);
}

async function localAnswer(messages, readers, now) {
  const current = messages.at(-1).text;
  const earlier = messages.slice(0, -1).findLast(item => item.role === 'user')?.text;
  if (privateSubject.test(current) && /\b(?:workouts?|history|progress|schedule|goals?|measurements?|profile|recommendations?)\b/i.test(current)) {
    return { ...reply('I can only show fitness records from your signed-in account.'), intent: 'PERSONAL_DATA',
      failure: 'PERMISSION_DENIED' };
  }
  if (savedEquipment.test(current) && !/\b(?:edit|change|update|add|remove)\b/i.test(current)) {
    if (!readers?.profile) return reply('Sign in as a member to view your saved equipment.');
    const equipment = (await readers.profile())?.workout_preferences?.equipment;
    if (!equipment?.length) return { ...reply('You have no saved equipment. Open Fitness Profile to set it up.'),
      intent: 'FITNESS_PROFILE', failure: 'DATA_NOT_FOUND' };
    return reply('Your saved equipment: ' + equipment.map(equipmentLabel).join(', ') + '.', [], 'personal_records');
  }
  const fields = !/\b(?:adjust|edit|change|update|set|start|increase|lose|gain|improve|recommend|progress|history|logged|completed)\b/i.test(current) &&
    (/\b(?:my|i)\b/i.test(current) || (earlier && profileRequest.test(earlier))) &&
    profileFields.filter(([pattern]) => pattern.test(current));
  const profileSummary = profileRequest.test(current) &&
    /\b(?:show|view|what|tell|summari[sz]e|read|display|see|list)\b/i.test(current) &&
    !/\b(?:edit|change|update|set up|other|someone)\b/i.test(current);
  if (profileSummary || fields?.length) {
    if (!readers?.profile) return reply('Sign in as a member to view your fitness profile.', [], 'local');
    const account = await readers.profile();
    if (!account) return { ...reply('You have no saved fitness profile. Open Fitness Profile to set it up.'), failure: 'DATA_NOT_FOUND', intent: 'FITNESS_PROFILE' };
    const prefs = account.workout_preferences ?? {};
    if (fields?.length) {
      return reply(fields.map(([, label, read]) => label + ': ' + (read(account, prefs) || 'Not saved')).join(' · '),
        [], 'personal_records');
    }
    const details = [
      account.display_name,
      account.age_years && account.age_years + ' years old',
      account.gender && (account.gender === 'male' ? 'Male' : 'Female'),
      account.height_cm && account.height_cm + ' cm',
      account.weight_kg && account.weight_kg + ' kg',
      prefs.objective, account.experience_level && account.experience_level + ' experience',
      prefs.minutes && prefs.minutes + ' minutes per session',
      prefs.frequency && prefs.frequency + ' workouts per week',
      prefs.equipment?.length && 'Equipment: ' + prefs.equipment.map(equipmentLabel).join(', '),
      prefs.injuries?.length && 'Saved limitations: ' + prefs.injuries.join(', '),
    ].filter(Boolean);
    return reply('Your saved fitness profile: ' + details.join(' · '), [], 'personal_records');
  }
  if (/\b(?:recommendations?|recommended workout)\b/i.test(current) &&
      /\b(?:my|latest|saved|why|explain)\b/i.test(current) &&
      !/\b(?:generate|create|new|other users?)\b/i.test(current)) {
    if (!readers?.recommendation) return reply('Sign in as a member to view saved recommendations.');
    const [record, account] = await Promise.all([readers.recommendation(), readers.profile?.()]);
    if (!record?.content) return { ...reply('You have no saved recommendations. Open Recommendations to generate a workout.'), failure: 'DATA_NOT_FOUND', intent: 'FITNESS_RECOMMENDATIONS' };
    const plans = record.content.options ?? [record.content];
    const summary = plans.slice(0, 3).map(plan => [plan.title, plan.explanation,
      plan.exercises?.slice(0, 5).map(exercise => exercise.name).join(', ')].filter(Boolean).join(' · '));
    const changed = Date.parse(account?.updated_at) > Date.parse(record.generated_at);
    return reply((changed ? 'These saved recommendations predate your current profile. Generate a new plan in Recommendations.\n\n' :
      'Your latest saved recommendations\n\n') + summary.join('\n\n'), [], 'personal_records');
  }
  if (/\b(?:diagnos(?:e|is)|treat my|my injury|chest pain|faint(?:ing)?|sharp pain)\b/i.test(current)) {
    return reply('For symptoms or injuries, ask a qualified healthcare professional before changing your training.');
  }
  if (!/\b(?:compare|contrast|in detail)\b/i.test(current)) {
    const matched = directTopics.find(([pattern]) => pattern.test(current));
    const entry = matched && knowledge().chunks.find(chunk => chunk.id.split(':')[1] === matched[1]);
    if (entry) {
      if (/\bhypertrophy\b/i.test(current) && !/\bprogressive overload\b/i.test(current)) {
        return reply('Muscle hypertrophy means an increase in muscle size. ' + entry.body, [entry.source]);
      }
      return reply(entry.body, [entry.source]);
    }
  }
  let question = current;
  if (/^\s*(?:and|what about|how about)\b/i.test(current) && earlier && classify(earlier).intent === 'history' &&
      /\b(?:today|last week|this week|this month|all time)\b/i.test(current) &&
      /^(?:and|what about|how about)\s+(?:today|last week|this week|this month|all time)[?\s]*$/i.test(current)) {
    question = earlier.replace(/\b(?:today|last week|this week|this month|all time|ever)\b/gi, '') + ' ' + current;
  }
  const muscleFollowup = current.match(/^\s*(?:and|what about|how about)\s+([a-z -]+)[?\s]*$/i);
  if (muscleFollowup && earlier && classify(earlier).intent === 'muscle' &&
      [...aliases.values()].some(alias => alias.test(muscleFollowup[1]))) {
    question = 'What exercises train my ' + muscleFollowup[1].trim() + '?';
  }
  const personalRequest = /\b(?:my|i|me)\b/i.test(question) &&
    /\b(?:how many|how much|how long|did|have i|show|latest|upcoming|logged|scheduled|recorded|completed)\b/i.test(question) &&
    /\b(?:workouts?|sessions?|train(?:ing)?|schedule|progress|goals?|measurements?|weight|waist)\b/i.test(question);
  const exerciseInstructions = /^(?:please\s+)?(?:how (?:do|can|should) i (?:do|perform)\b|show me how to (?:do|perform)\b)/i.test(question) &&
    !/\b(?:app|account|profile|schedule|login|sign in|log in)\b/i.test(question);
  const intent = exerciseInstructions ? 'exercise' : classify(question).intent;
  const priorMuscleQuestion = messages.slice(0, -1).findLast(item => item.role === 'user' &&
    [...aliases.values()].some(alias => alias.test(item.text)))?.text;
  const inheritedMuscles = priorMuscleQuestion && [...aliases].filter(([, alias]) => alias.test(priorMuscleQuestion));
  const equipmentFollowup = /^\s*(?:which|what|any)\b.*\b(?:those|ones|with)\b/i.test(current) &&
    /\bdumbbells?\b/i.test(current) && inheritedMuscles?.length;
  const ownedHistory = intent === 'history' && /\b(?:my|i|me)\b/i.test(question) &&
    /\b(?:workouts?|sessions?|schedule|progress|goals?|measurements?|waist|history)\b/i.test(question);
  if (personalRequest || ownedHistory || (/\bmy\b/i.test(question) && scheduleQuestion.test(question))) {
    if (!readers) return reply('Personal training records are available from a member account.');
    return { ...await personal(question, readers, now), source: 'personal_records' };
  }
  if (intent === 'history' && earlier && profileRequest.test(earlier)) {
    return reply('Which profile detail would you like to see or change?');
  }
  if (inheritedMuscles && /^\s*(?:and\s+)?how many sets\b/i.test(current)) {
    const guidance = retrieve('sets repetitions volume hypertrophy', 'strength');
    if (guidance) return reply('For the ' + inheritedMuscles.map(([name]) => name.replaceAll('-', ' ')).join(' and ') +
      ' exercises we discussed, ' + guidance.answer[0].toLowerCase() + guidance.answer.slice(1), [guidance.source]);
  }
  if (!equipmentFollowup && intent === 'unavailable') return null;
  if (intent === 'greeting' && /^\s*(?:h(?:i|ey|ello)(?: there| coach| arangco| assistant| fitness assistant)?|good (?:day|morning|afternoon|evening))[!.\s]*$/i.test(current)) {
    return reply('Hello! I’m ARANGCO AI. How can I help with training or the app today?');
  }
  if (intent === 'ambiguous' && !equipmentFollowup) return reply(clarify);
  if (!equipmentFollowup && AUTO_TOPICS.has(intent)) {
    const answer = retrieve(question, intent);
    if (!answer) return null;
    if (answer.id === 'workout_draft') {
      return reply('To finish an existing incomplete workout, open Workout Log, select Continue, and choose Complete Workout after entering your sets and times. New workouts are saved on completion.', [answer.source]);
    }
    if (answer.id === 'logging') {
      return reply('Start a planned or recommended workout, or use Log workout to record a past session. Enter each completed set and the workout times, then choose Complete Workout.', [answer.source]);
    }
    if (!/\b(?:compare|contrast|explain why|in detail|walk me through)\b/i.test(current)) {
      return reply(answer.answer, [answer.source]);
    }
    return null;
  }
  if (!equipmentFollowup && !['muscle', 'exercise', 'alternative', 'workout'].includes(intent)) return null;
  if (!readers) return reply('Profile-matched exercise suggestions are available from a member account. You can ask about general fitness or app features here.');
  const [account, catalog] = await Promise.all([readers.profile(), readers.catalog()]);
  if (!account?.workout_preferences?.minutes) return reply('Complete your Fitness Profile so I can suggest movements that fit your experience and equipment.');
  const { eligible, unresolved } = exercisePreferences(account, catalog);
  const filteredAlternatives = () => account.workout_preferences.injuries?.length && eligible.length
    ? reply('I found no matching movement within your profile limits. Other filtered options include ' +
      eligible.slice(0, 3).map(item => item.name).join(', ') + '. Consult a physician before exercising with an injury.')
    : null;
  if (unresolved.length) return reply('Your profile has an exclusion I couldn’t match. Use names from the Exercise Library before requesting movement suggestions.');
  if (!equipmentFollowup && intent === 'workout') {
    const history = await readers.sessions(new Date(now - 7 * DAY).toISOString(), new Date(now + 1).toISOString());
    try {
      const options = recommendOptions(account, history, catalog, now);
      const [plan] = rankWorkouts(options, account, history, catalog);
      return reply(plan.title + ' · about ' + plan.estimated_minutes + ' minutes. ' + plan.explanation +
        ' Open Recommendations to generate and schedule a routine.', [exerciseSource()]);
    } catch (error) {
      if (error instanceof InputError) return reply(error.message);
      throw error;
    }
  }
  if (equipmentFollowup || intent === 'muscle') {
    const muscles = (equipmentFollowup ? inheritedMuscles : [...aliases].filter(([, alias]) => alias.test(question))).map(([name]) => name);
    if (!muscles.length) return reply('Which muscle group would you like to train?');
    const examples = eligible.filter(exercise => primaryMuscles(exercise).some(group => muscles.includes(group.slug)) &&
      (!equipmentFollowup || /dumbbell/i.test(equipmentLabel(exercise.equipment)))).slice(0, 3);
    if (examples.length) return reply('These exercises fit your profile: ' +
      examples.map(item => item.name + ' (' + equipmentLabel(item.equipment) + ')').join(', ') +
      '. Open the Exercise Library for instructions.', [exerciseSource()]);
    if (account.workout_preferences.injuries?.length) {
      return filteredAlternatives() ?? reply('No movements match your current limitations and equipment.');
    }
    const guidance = retrieve('build muscle weekly set volume', 'strength');
    const noMatch = 'I couldn’t find an exercise for that muscle group that matches your equipment, experience, and exclusions.';
    return guidance ? reply(noMatch + ' ' + guidance.answer, [guidance.source]) : reply(noMatch);
  }
  const exercise = findExercise(question, catalog);
  if (!exercise) return reply('What is the exercise name as shown in the Exercise Library?');
  if (intent === 'alternative') {
    const candidate = swapExercise(catalog, account, exercise.id);
    if (!candidate && account.workout_preferences.injuries?.length) {
      return filteredAlternatives() ?? reply('No alternatives match your current limitations and equipment.');
    }
    return candidate ? reply(candidate.name + ' is a compatible alternative. ' + candidate.instructions, [exerciseSource()])
      : reply('I couldn’t find a compatible alternative targeting the same primary muscle.');
  }
  if (!eligible.some(item => item.id === exercise.id)) {
    return filteredAlternatives() ?? reply('That exercise does not match your current equipment, experience, or exclusions.');
  }
  return reply(exercise.name + ': ' + exercise.instructions, [exerciseSource()]);
}

async function answer(messages, readers, now, rag) {
  const verified = await localAnswer(messages, readers, now);
  if (verified) return verified;
  const current = messages.at(-1).text;
  if (/\b(?:admin|my account|my records|my profile|my workout|other users?|my injury|my pain)\b/i.test(current)) {
    return reply(unknown);
  }
  const followup = /^\s*(?:and|what about|how about|can you elaborate|tell me more)\b/i.test(current);
  const prior = messages.slice(0, -1).filter(item => item.role === 'user').at(-1)?.text;
  const priorIntent = prior && classify(prior).intent;
  const question = followup && AUTO_TOPICS.has(priorIntent) &&
    !/\b(?:my|injur\w*|pain|diagnos\w*)\b/i.test(prior) ? prior + '\nFollow-up: ' + current : current;
  // Keep injury information local. Never let a general model override the catalog filter.
  if (readers && /\b(exercises?|workouts?|train\w*|movements?|routine|lifting|injur\w*|pain|stretches?|squats?|push[- ]?ups?|cardio)\b/i.test(question)) {
    const account = await readers.profile();
    if (account?.workout_preferences?.injuries?.length) {
      return reply('Open Recommendations to generate a workout filtered by your physical limitations. Consult a physician before exercising with an injury.');
    }
  }
  const applicationQuestion = classify(question).intent === 'application' ||
    /\b(?:arangco|gymdaybigday|dashboard)\b/i.test(question);
  if (followup && question === current) return reply('Could you specify the topic or question you want me to expand on?');
  const fitnessQuestion = /\b(?:fitness|workouts?|exercis\w*|nutrition|recover\w*|train\w*|muscles?|cardio|strength|gym|reps|sets|weights?|warm[- ]?up|squats?|protein)\b/i.test(question);
  if (!applicationQuestion && !fitnessQuestion && !AUTO_TOPICS.has(classify(question).intent)) {
    return reply(scope, [], 'out_of_scope');
  }
  const grounded = await ragAnswer(question, { ...rag, topic: applicationQuestion ? 'application' : undefined });
  const intent = applicationQuestion ? 'SYSTEM_FEATURES' : 'FITNESS_KNOWLEDGE';
  if (grounded.answer) return { ...reply(grounded.answer, grounded.sources), mode: grounded.mode, intent,
    failure: grounded.diagnostics.generationFailed ? 'GENERATION_FAILURE' : undefined,
    diagnostics: grounded.diagnostics };
  return { ...reply(unknown, [], 'fallback_unavailable'), intent,
    failure: grounded.diagnostics.vectorFailed ? 'RETRIEVAL_FAILURE' :
      grounded.diagnostics.vectorConfigured ? 'LOW_RELEVANCE' : 'KNOWLEDGE_NOT_INDEXED',
    diagnostics: grounded.diagnostics };
}

export async function arangcoAnswer(messages, readers, now = Date.now(), _generalAnswer, rag) {
  let result;
  try {
    result = await answer(messages, readers, now, rag);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    result = { ...reply(error.message), intent: 'PERSONAL_DATA',
      failure: error.status === 401 || error.status === 403 ? 'PERMISSION_DENIED' : 'RETRIEVAL_FAILURE' };
  }
  if (result.failure) recordKnowledgeGap(result.intent, result.failure, result.diagnostics);
  delete result.failure;
  delete result.intent;
  return { ...result, requestId: randomUUID(), mode: result.mode ??
    (result.source === 'verified' ? 'dataset' : result.source) };
}

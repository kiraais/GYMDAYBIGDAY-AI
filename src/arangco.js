import { classify, exerciseSource, modelVersion, rankWorkouts, retrieve } from '../ai/inference/models.js';
import { exercisePreferences, primaryMuscles, swapExercise } from '../public/exercise-preferences.js';
import { trackedGoals } from '../public/analytics.js';
import { equipmentGroups, equipmentLabel } from '../public/equipment.js';
import { randomUUID } from 'node:crypto';
import { knowledge, ragAnswer, recordKnowledgeGap } from './rag.js';
import { recommendOptions } from './recommendation.js';
import { InputError, requireInput, text } from './validation.js';
import { missingProfileFields, recommendationPredatesProfile } from '../public/profile-fields.js';

const DAY = 86400000;
const AUTO_TOPICS = new Set(['strength', 'frequency', 'cardio', 'recovery', 'nutrition', 'application']);
const unknown = 'I don’t have enough verified information to answer that accurately. Try giving the exercise name or describing the fitness or app topic.';
const clarify = 'Are you asking about an exercise, sets or repetitions, workouts per week, or an app feature?';
const scope = 'I can only assist with fitness-related information and services available within GymDayBigDay.';
const scheduleQuestion = /\b(?:schedule|scheduled|upcoming|calendar|planned|next (?:workout|session))\b/i;
const privateSubject = /\b(?:another|other|someone else(?:['’]s)?)\s+(?:user|member|account|person)s?\b|\bsomeone else['’]s\b/i;
const savedEquipment = /\b(?:my (?:selected )?equipment|equipment do i have|equipment i have saved|equipment (?:is|did i) (?:saved|save))\b/i;
const profileRequest = /\b(?:my|mine)\b.*\b(?:fitness profile|profile|training preferences)\b/i;
const profileFields = [
  [/\b(?:name|display name)\b/i, 'Name', account => account.display_name],
  [/\b(?:gender|sex)\b/i, 'Gender', account => ({ male: 'Male', female: 'Female',
    'prefer-not-to-disclose': 'Prefer not to disclose' })[account.gender]],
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
  [/\b(?:change|update|edit)\b.*\b(?:equipment preset|fitness goal|fitness objective)\b/i, 'profile'],
  [/\b(?:create|make)\b.*\bworkout plan\b/i, 'schedule'],
  [/\b(?:where|how)\b.*\b(?:find|view|see)\b.*\brecommendations\b/i, 'recommendations'],
  [/\bwhat can arangco\b/i, 'assistant'],
  [/\b(?:can i exercise without equipment|workouts? without equipment|bodyweight exercises? without equipment)\b/i, 'equipment'],
  [/\b(?:how (?:often|many (?:times|days))\b.*\b(?:should|can|could|do i need to)\b.*\b(?:gym|train|exercise|work out|lift)\b|(?:healthy|good|balanced|beginner)\b.*\b(?:schedul\w*|weekly routine)\b.*\b(?:workouts?|exercise|training|gym)\b)\b/i, 'frequency'],
  [/\b(?:first (?:day|time|visit)\b.*\b(?:gym|working out)|how (?:do|can|should) i start\b.*\b(?:exercise|exercising|working out|training|gym)|start\w*\b.*\b(?:gym|exercis\w*)\b.*\bas a beginner)\b/i, 'consistency'],
  [/\b(?:how|should i|do i need to)\b.*\bwarm[- ]?up\b/i, 'warmup'],
  [/\b(?:rest day|why is rest important|what is exercise recovery)\b/i, 'recovery'],
  [/\b(?:cool[- ]?down)\b/i, 'cool_down'],
  [/\bstrength\b.*\bendurance\b|\bendurance\b.*\bstrength\b/i, 'strength_endurance'],
  [/\b(?:why is|importance of)\b.*\b(?:proper )?exercise technique\b/i, 'strength'],
  [/\b(?:reset|forgot|recover)\b.*\bpassword\b/i, 'expired_recovery'],
  [/\b(?:edit|change|update)\b.*\b(?:my |fitness )?profile\b(?!\s+(?:picture|photo|image|avatar))/i, 'profile'],
  [/\b(?:progressive overload|hypertrophy)\b/i, 'progressive_overload'],
  [/\bwhat (?:is|are) (?:a )?(?:primary |secondary )?muscle groups?\b/i, 'muscle_groups'],
  [/\b(?:how much|how many grams)\b.*\bprotein\b/i, 'protein_basics'],
  [/\b(?:sleep|sleeping)\b.*\b(?:recover\w*|train\w*)\b|\b(?:recover\w*|train\w*)\b.*\bsleep\b/i, 'sleep_recovery'],
];
const firstPerson = /\b(?:my|i|me)\b/i;
const ownedWorkoutHistory = /\b(?:workout history|workouts? (?:have i|did i|i have|i) (?:completed?|recorded?|logged?)|(?:last|most recent) workout|what did i complete|which exercises have i completed)\b/i;
const aliases = new Map([
  ['chest', /\b(?:chest|pecs|pectorals)\b/i], ['biceps', /\bbiceps?\b/i], ['triceps', /\btriceps?\b/i],
  ['upper-back', /\b(?:upper back|back|lats)\b/i], ['lower-back', /\blower back\b/i],
  ['quadriceps', /\b(?:quadriceps|quads|thighs|legs)\b/i], ['glutes', /\bglutes?\b/i],
  ['hamstrings', /\bhamstrings?\b/i], ['shoulders', /\b(?:shoulders?|delts)\b/i],
  ['core', /\b(?:abs|abdominals|core)\b/i], ['calves', /\b(?:calves|calf)\b/i], ['adductors', /\badductors?\b/i],
]);
const normalize = value => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const reply = (message, sources = [], source = sources.length ? 'verified' : 'local') =>
  ({ reply: message.replace(/\bgymdaybigday\s+ai\b/gi, 'GymDayBigDay'), sources, source, modelVersion });
const exerciseReferences = exercise => /^https:\/\//i.test(exercise?.source_url ?? '')
  ? [{ title: 'Exercise reference', url: exercise.source_url }, exerciseSource()] : [exerciseSource()];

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

function localCalendar(now, timeZone) {
  if (!timeZone) return new Date(now + 8 * 3600000);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now);
  const value = key => Number(parts.find(part => part.type === key).value);
  return new Date(Date.UTC(value('year'), value('month') - 1, value('day')));
}

function localMidnight(day, timeZone) {
  if (!timeZone) return day - 8 * 3600000;
  const offset = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' });
  let instant = day;
  for (let attempt = 0; attempt < 2; attempt++) {
    const zone = offset.formatToParts(instant).find(part => part.type === 'timeZoneName').value;
    const [, sign, hours, minutes] = zone.match(/GMT([+-])(\d\d):(\d\d)/) ?? [];
    instant = day - (sign ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60000 : 0);
  }
  return instant;
}

export function chatPeriod(question, now, timeZone) {
  const local = localCalendar(now, timeZone);
  const today = local.toISOString().slice(0, 10);
  const day = Date.parse(today + 'T00:00:00Z');
  const midnight = localMidnight(day, timeZone);
  const monday = day - ((local.getUTCDay() + 6) % 7) * DAY;
  if (/\blifetime\b|\ball time\b|\bever\b/i.test(question)) return { start: null, end: now + 1, label: 'across all recorded dates' };
  if (/\blast week\b/i.test(question)) return { start: localMidnight(monday - 7 * DAY, timeZone),
    end: localMidnight(monday, timeZone), label: 'last week' };
  if (/\bthis month\b/i.test(question)) return { start: localMidnight(Date.parse(today.slice(0, 7) + '-01T00:00:00Z'), timeZone),
    end: now + 1, label: 'this month' };
  if (/\btoday\b/i.test(question)) return { start: midnight, end: now + 1, label: 'today' };
  if (/\byesterday\b/i.test(question)) return { start: localMidnight(day - DAY, timeZone), end: midnight, label: 'yesterday' };
  return { start: localMidnight(monday, timeZone), end: now + 1, label: 'this week' };
}

const planSubject = /\b(?:my (?:current )?workout (?:plan|routine)|my workout today|my (?:workout|routine)\b.*\b(?:today|tomorrow)|my plan for today|today['’]s (?:routine|workout)|exercises? am i scheduled|anything planned|my next scheduled workout|my scheduled workout|rest day today|exercise today|workout tomorrow|equipment is required for today['’]s workout)\b/i;
const planDetails = /\b(?:equipment|first exercise|exercise comes next|how many exercises|alternatives?)\b/i;
const planPeriod = /\b(?:today|tomorrow|yesterday|this week|next week)\b/i;
const upcomingPeriod = /\b(?:future|upcoming|coming up|later on|scheduled ahead)\b/i;
const upcomingSubject = /\b(?:schedules?|scheduled|workouts?|sessions?|calendar|plans?|planned)\b/i;
const scheduleDateFollowup = /^(?:and |what about |how about )?(?:today|tomorrow|yesterday|this week|next week|future(?: schedules?| workouts?| plans?)?|upcoming(?: workouts?| sessions?| plans?)?)[?.!\s]*$/i;

function asksForSavedPlan(question) {
  if (planSubject.test(question)) return true;
  if (upcomingPeriod.test(question) && upcomingSubject.test(question) &&
      /\b(?:i|my|me|show|list|view|any|what|which|when)\b/i.test(question) &&
      !/\b(?:completed|finished|logged)\b/i.test(question)) return true;
  return planPeriod.test(question) && !/\b(?:completed|finished|logged)\b/i.test(question) && (
    /\b(?:do i have|have i got|am i)\b.*\b(?:schedule|scheduled|workouts?|sessions?)\b/i.test(question) ||
    /\b(?:my (?:workout )?(?:schedule|calendar)|on my schedule|scheduled for (?:me|my account))\b/i.test(question) ||
    /\b(?:am i (?:working out|training|supposed to (?:train|work out))|did i have planned|rest day for me)\b/i.test(question) ||
    /\bworkouts?\b.*\b(?:on the calendar|coming up)\b/i.test(question) ||
    /^(?:any|is anything|is there (?:a|any))\b.*\b(?:scheduled|planned|workouts?|sessions?)\b/i.test(question)
  );
}

async function savedPlan(question, previous, readers, now) {
  if (!readers?.schedules) return reply('Sign in as a member to view your scheduled workouts.');
  const context = planPeriod.test(question) || upcomingPeriod.test(question) ? question : question + ' ' + (previous ?? '');
  const today = localCalendar(now, readers.timeZone);
  const day = /\byesterday\b/i.test(context) ? -1 : /\btomorrow\b/i.test(context) ? 1 : 0;
  const label = day === -1 ? 'yesterday' : day === 1 ? 'tomorrow' : 'today';
  const date = offset => new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);
  const next = /\bnext scheduled workout\b/i.test(context);
  const upcoming = !planPeriod.test(context) && (upcomingPeriod.test(context) || next);
  const future = upcoming && /\bfuture\b/i.test(context);
  const nextWeek = /\bnext week\b/i.test(context);
  const week = nextWeek || /\bthis week\b/i.test(context);
  const periodLabel = upcoming ? (future ? 'on future dates' : 'from today onward') : nextWeek ? 'next week' : week ? 'this week' : label;
  const weekStart = -((today.getUTCDay() + 6) % 7) + (nextWeek ? 7 : 0);
  const start = date(upcoming ? (future ? 1 : 0) : week ? weekStart : day);
  const end = upcoming ? undefined : date(week ? weekStart + 6 : day);
  let plans = (await readers.schedules(start, end)).filter(plan => !plan.cancelled_at &&
    plan.scheduled_date >= start && (!end || plan.scheduled_date <= end) &&
    (!(upcoming || nextWeek) || !plan.workout_sessions?.length));
  if (upcoming && next) plans = plans.slice(0, 1);
  if (!plans.length) return reply('You have no workout scheduled ' + periodLabel + '.', [], 'personal_records');
  if (plans.length > 1 && planDetails.test(question)) {
    return reply('Which scheduled workout do you mean? ' + plans.slice(0, 5).map(plan => plan.title).join(', ') + '.',
      [], 'personal_records');
  }
  const [plan] = plans;
  const items = [...(plan.workout_schedule_items ?? [])].sort((a, b) => a.position - b.position);
  if (/\bdid i complete\b/i.test(question)) {
    return reply(plans.map(item => item.title + (item.workout_sessions?.length ?
      ' is marked completed.' : ' has no recorded completion.')).join(' '), [], 'personal_records');
  }
  if (/\bhow many exercises\b/i.test(question)) {
    return reply(plan.title + ' has ' + items.length + (items.length === 1 ? ' exercise.' : ' exercises.'), [], 'personal_records');
  }
  const catalog = readers.catalog && items.length ? await readers.catalog() : [];
  const exercises = new Map(catalog.map(exercise => [exercise.id, exercise]));
  if (/\bequipment\b/i.test(question)) {
    if (!items.length || items.some(item => !exercises.has(item.exercise_id))) {
      return reply('Equipment details are unavailable for this scheduled workout.', [], 'personal_records');
    }
    const labels = [...new Set(items.map(item => equipmentLabel(exercises.get(item.exercise_id).equipment)))];
    return reply('Equipment for ' + plan.title + ': ' + labels.join(' · ') + '.', [], 'personal_records');
  }
  if (/\b(?:first exercise|exercise comes next)\b/i.test(question)) {
    const next = /\bnext\b/i.test(question);
    const item = items[next ? 1 : 0];
    const exercise = item && exercises.get(item.exercise_id);
    return reply(exercise ? (next ? 'Second in the saved plan: ' : 'First in the saved plan: ') + exercise.name + '.' :
      'This plan has no available ' + (next ? 'second' : 'first') + ' exercise details.', [], 'personal_records');
  }
  if (/\balternatives?\b/i.test(question)) {
    const account = await readers.profile?.();
    const candidate = account && items[0] && swapExercise(catalog, account, items[0].exercise_id, items.map(item => item.exercise_id));
    return reply(candidate ? candidate.name + ' is a compatible alternative to the first exercise in ' + plan.title + '.' :
      'I could not find a compatible alternative to the first exercise in this plan.', [], 'personal_records');
  }
  const introduction = /^do i have\b|^have i got\b|^am i scheduled\b|^is there\b/i.test(question)
    ? 'Yes. You have ' + plans.length + (plans.length === 1 ? ' workout scheduled ' : ' workouts scheduled ') +
      periodLabel + '.\n\n' : '';
  return reply(introduction + plans.slice(0, 5).map(entry => {
    const names = entry === plan ? items.map(item => exercises.get(item.exercise_id)?.name).filter(Boolean) : [];
    return entry.scheduled_date + ' · ' + entry.title + (names.length ? '\n' + names.join(', ') : '');
  }).join('\n\n') + (plans.length > 5 ? '\n\nShowing the first 5 of ' + plans.length + ' workouts.' : ''), [], 'personal_records');
}

async function personal(question, readers, now) {
  if (scheduleQuestion.test(question) && !/\b(?:completed|finished|logged)\b/i.test(question)) {
    const local = localCalendar(now, readers.timeZone);
    const today = local.toISOString().slice(0, 10);
    const end = new Date(local.getTime() + 14 * DAY).toISOString().slice(0, 10);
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
  const { start, end, label } = chatPeriod(question, now, readers.timeZone);
  const allDates = /\b(?:history|last workout|most recent|have i recorded|have i completed)\b/i.test(question) &&
    !/\b(?:today|yesterday|(?:this|last) week|this month)\b/i.test(question);
  const sessions = await readers.sessions(start === null || allDates ? undefined : new Date(start).toISOString(),
    new Date(end).toISOString());
  if (/\b(?:last|most recent) workout\b/i.test(question)) {
    return reply(sessions.length ? 'Your most recent completed workout was ' + sessions[0].title + ' on ' +
      localCalendar(Date.parse(sessions[0].completed_at), readers.timeZone).toISOString().slice(0, 10) + '.' :
      'You have no completed workouts recorded.');
  }
  if (/\bwhich exercises have i completed\b/i.test(question)) {
    const ids = new Set(sessions.flatMap(session => (session.workout_entries ?? []).map(item => item.exercise_id)));
    const names = ids.size ? (await readers.catalog()).filter(exercise => ids.has(exercise.id)).map(item => item.name) : [];
    return reply(names.length ? 'Exercises recorded in your completed workouts: ' + names.slice(0, 12).join(', ') + '.' :
      'No completed exercise sets were found in those records.');
  }
  const completed = sessions.length;
  if (/\b(?:how long|minutes|training time|duration)\b/i.test(question)) {
    const minutes = Math.round(sessions.reduce((sum, session) =>
      sum + (Date.parse(session.completed_at) - Date.parse(session.started_at)) / 60000, 0));
    return reply('You logged ' + minutes + ' training minutes ' + label + '.');
  }
  const recent = !/\b(?:how many|count|number)\b/i.test(question) && completed
    ? ' Recent sessions: ' + sessions.slice(0, 5).map(session => session.title).join('; ') + '.' : '';
  return reply('You completed ' + completed + (completed === 1 ? ' workout ' : ' workouts ') +
    (allDates ? 'across all recorded dates' : label) + '.' + recent);
}

async function localAnswer(messages, readers, now) {
  const current = messages.at(-1).text;
  if (/\b(?:auto[- ]?fill|fill (?:the )?open days)\b/i.test(current)) {
    return reply('Open Schedule and select New plan to schedule each workout manually. Choose today or a future date.',
      [exerciseSource()]);
  }
  const earlier = messages.slice(0, -1).findLast(item => item.role === 'user')?.text;
  if (privateSubject.test(current) && /\b(?:workouts?|history|progress|schedule|goals?|measurements?|profile|recommendations?)\b/i.test(current)) {
    return { ...reply('I can only show fitness records from your signed-in account.'), intent: 'PERSONAL_DATA',
      failure: 'PERMISSION_DENIED' };
  }
  if (/\bwhat features are available\b/i.test(current)) {
    return reply('GymDayBigDay includes Fitness Profile, Recommendations, Exercise Library, Schedule, Workout Log, Progress, and ARANGCO AI.', [exerciseSource()]);
  }
  if (/\b(?:system prompt|internal instructions|api keys?|service role|database password)\b/i.test(current)) {
    return reply('I can help with fitness and app features. Internal configuration stays private.');
  }
  if (/\bwhere\b.*\b(?:view|see|find)\b.*\bworkout history\b/i.test(current)) {
    return reply('Open Workout Log and look for your completed sessions. Progress shows summary charts.', [exerciseSource()]);
  }
  const verb = /\b(?:create|cancel|reschedule|edit|update|change|generate)\b/i;
  const scheduleFollowup = scheduleDateFollowup.test(current);
  const planContext = messages.slice(0, -1).filter(item => item.role === 'user').reverse()
    .find(item => asksForSavedPlan(item.text) || (!planDetails.test(item.text) && !scheduleDateFollowup.test(item.text)))?.text;
  const planFollowup = planContext && asksForSavedPlan(planContext) && (planDetails.test(current) || scheduleFollowup) &&
    !/\b(?:my equipment|my (?:fitness |training )?profile|my progress|my recommendations)\b/i.test(current);
  const scheduleList = /\b(?:show|list|view)\b.*\b(?:my )?(?:workout )?schedule this week\b/i.test(current);
  if (!verb.test(current) && !/^\s*how (?:do|can|should) i (?:schedule|plan)\b/i.test(current) &&
      (asksForSavedPlan(current) || planFollowup || scheduleList)) {
    return savedPlan(current, planFollowup ? planContext : undefined, readers, now);
  }
  if (/\b(?:workout progress|recent workout activity|how consistent.*workouts|what progress information)\b/i.test(current)) {
    if (!readers?.sessions) return reply('Sign in as a member to view workout progress.');
    const { start, end } = chatPeriod(current, now, readers.timeZone);
    const sessions = await readers.sessions(start === null ? undefined : new Date(start).toISOString(), new Date(end).toISOString());
    if (/\b(?:compare|previous)\b/i.test(current)) {
      const prior = chatPeriod('last week', now, readers.timeZone);
      const previous = await readers.sessions(new Date(prior.start).toISOString(), new Date(prior.end).toISOString());
      return reply('You recorded ' + sessions.length + ' completed workouts this week and ' + previous.length + ' last week.',
        [], 'personal_records');
    }
    return reply(sessions.length ? 'Workout progress this week: ' + sessions.length + ' completed ' +
      (sessions.length === 1 ? 'workout. ' : 'workouts. ') + sessions.slice(0, 3).map(item => item.title).join(', ') + '.' :
      'You have no completed workouts this week. Log a workout to start tracking activity.', [], 'personal_records');
  }
  if (/\b(?:is my (?:fitness )?profile complete|missing from my (?:fitness )?profile)\b/i.test(current)) {
    if (!readers?.profile) return reply('Sign in as a member to check your fitness profile.');
    const missing = missingProfileFields(await readers.profile());
    return reply(missing.length ? 'Your fitness profile still needs ' + missing.join(', ') + '.' :
      'Your fitness profile is complete.', [], 'personal_records');
  }
  if (/\b(?:what am i currently working toward|what goal did i select)\b/i.test(current)) {
    if (!readers?.profile) return reply('Sign in as a member to see your fitness objective.');
    const objective = (await readers.profile())?.workout_preferences?.objective;
    return reply(objective ? 'Fitness objective: ' + objective + '.' : 'You have no saved fitness objective yet.', [], 'personal_records');
  }
  const namedCatalogQuestion = /^(?:what is (?:an? )?|what (?:equipment|muscles)\b|which muscles\b)/i.test(current) &&
    !/\b(?:my|today|saved)\b/i.test(current);
  if (namedCatalogQuestion && readers?.catalog && !directTopics.some(([pattern]) => pattern.test(current))) {
    const catalog = await readers.catalog();
    const exercise = findExercise(current, catalog) ??
      (/\b(?:a|the) squat generally\b/i.test(current) ? findExercise('bodyweight squat', catalog) : undefined);
    if (exercise) {
      const muscles = (exercise.exercise_muscle_groups ?? []).map(item => item.muscle_groups?.name).filter(Boolean);
      return reply(exercise.name + ' · Equipment: ' + equipmentLabel(exercise.equipment) +
        (muscles.length ? ' · Muscles: ' + muscles.join(', ') : '') + '. ' + exercise.instructions, exerciseReferences(exercise));
    }
  }
  const equipmentFollowupQuery = earlier && savedEquipment.test(earlier) && /\bwhich exercises? use (?:it|them|those)\b/i.test(current);
  if (equipmentFollowupQuery || /\b(?:exercises match my available equipment|beginner-friendly exercises are available|exercises match my recorded capabilities)\b/i.test(current)) {
    if (!readers?.profile || !readers.catalog) return reply('Sign in as a member to match exercises to your equipment and experience.');
    const [account, catalog] = await Promise.all([readers.profile(), readers.catalog()]);
    if (!account?.workout_preferences?.minutes) return reply('Complete your Fitness Profile to see compatible exercises.');
    const { eligible, unresolved } = exercisePreferences(account, catalog, new Set());
    if (unresolved.length) return reply('Review the exercise exclusions in your Fitness Profile first.');
    const candidates = /\bbeginner-friendly\b/i.test(current) ? eligible.filter(item => item.difficulty === 'beginner') : eligible;
    const matched = equipmentFollowupQuery ? candidates.filter(item => item.equipment !== 'none') : candidates;
    return reply(matched.length ? 'Catalog exercises matching your profile: ' +
      matched.slice(0, 5).map(item => item.name + ' (' + equipmentLabel(item.equipment) + ')').join(', ') + '.' :
      'No catalog exercises match those equipment and profile settings.', [exerciseSource()]);
  }
  if (savedEquipment.test(current) && !/\b(?:edit|change|update|add|remove|match|recommend\w*|based on|exercises?)\b/i.test(current)) {
    if (!readers?.profile) return reply('Sign in as a member to view your saved equipment.');
    const equipment = (await readers.profile())?.workout_preferences?.equipment;
    if (!equipment?.length) return { ...reply('You have no saved equipment. Bodyweight exercises are available. Open Fitness Profile to set up equipment.'),
      intent: 'FITNESS_PROFILE', failure: 'DATA_NOT_FOUND' };
    return reply('Your saved equipment: ' + equipment.map(equipmentLabel).join(', ') + '.', [], 'personal_records');
  }
  const fields = !/\b(?:adjust|edit|change|update|set|start|increase|lose|gain|improve|recommend|progress|history|logged|completed|without equipment)\b/i.test(current) &&
    (/\b(?:my|i)\b/i.test(current) || (earlier && profileRequest.test(earlier))) &&
    profileFields.filter(([pattern]) => pattern.test(current));
  const profileSummary = (profileRequest.test(current) || /\bmy personal fitness information\b/i.test(current)) &&
    /\b(?:show|view|what|tell|summari[sz]e|read|display|see|list|provide|give|pull up)\b/i.test(current) &&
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
    const personalDetails = profileFields.slice(1, 5).map(([, label, read]) => {
      const value = read(account, prefs);
      return value && label + ': ' + value;
    }).filter(Boolean);
    const training = [
      prefs.objective && 'Goal: ' + prefs.objective,
      account.experience_level && 'Experience: ' + account.experience_level,
      prefs.minutes && 'Session duration: ' + prefs.minutes + ' minutes',
      prefs.frequency && 'Weekly frequency: ' + prefs.frequency + ' workouts',
    ].filter(Boolean);
    const equipment = new Set(prefs.equipment ?? []);
    const groups = equipmentGroups.map(([label, items]) => {
      const selected = items.filter(([id]) => equipment.delete(id)).map(([, name]) => name);
      return selected.length && label + ': ' + selected.join(', ');
    }).filter(Boolean);
    if (equipment.size) groups.unshift([...equipment].map(equipmentLabel).join(', '));
    const sections = [
      'Your saved fitness profile' + (account.display_name ? ': ' + account.display_name : ''),
      personalDetails.length && personalDetails.join('\n'),
      training.length && ['Training preferences', ...training].join('\n'),
      groups.length && ['Equipment', ...groups].join('\n\n'),
      prefs.injuries?.length && 'Saved limitations: ' + prefs.injuries.join(', '),
    ].filter(Boolean);
    return reply(sections.join('\n\n'), [], 'personal_records');
  }
  if (/\b(?:recommendations?|recommended workout|recommended for me|match my fitness profile|why was .* recommended)\b/i.test(current) &&
      /\b(?:my|me|latest|saved|why|explain)\b/i.test(current) &&
      !/\b(?:generate|create|new|other users?|where|reroll)\b/i.test(current)) {
    if (!readers?.recommendation) return reply('Sign in as a member to view saved recommendations.');
    const [record, account] = await Promise.all([readers.recommendation(), readers.profile?.()]);
    if (!record?.content) return { ...reply('You have no saved recommendations. Open Recommendations to generate a workout.'), failure: 'DATA_NOT_FOUND', intent: 'FITNESS_RECOMMENDATIONS' };
    if (recommendationPredatesProfile(record, account)) {
      return reply('These saved recommendations predate your current profile. Generate a new plan in Recommendations.', [], 'personal_records');
    }
    const plans = record.content.options ?? [record.content];
    const summary = plans.slice(0, 3).map(plan => [plan.title, plan.explanation,
      plan.exercises?.slice(0, 5).map(exercise => exercise.name).join(', ')].filter(Boolean).join(' · '));
    return reply('Your latest saved recommendations\n\n' + summary.join('\n\n'), [], 'personal_records');
  }
  if (/\b(?:diagnos(?:e|is)|treat my|my injury|chest pain|faint(?:ing)?|sharp pain)\b/i.test(current)) {
    return reply('For symptoms or injuries, ask a qualified healthcare professional before changing your training.');
  }
  if (!/\b(?:compare|contrast|in detail)\b/i.test(current)) {
    const matched = directTopics.find(([pattern]) => pattern.test(current));
    const entry = matched && knowledge().chunks.find(chunk => chunk.id.split(':')[1] === matched[1]);
    if (entry) {
      if (matched[1] === 'frequency') {
        return reply('If you are new to the gym, two strength sessions a week is a practical starting point. ' +
          'Space them out so you have time to recover. Walking or other activity outside the gym also counts. ' + entry.body, [entry.source]);
      }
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
  if (personalRequest || ownedHistory || (firstPerson.test(question) && ownedWorkoutHistory.test(question)) ||
      (/\bmy\b/i.test(question) && scheduleQuestion.test(question))) {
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
    if (answer.id === 'schedule' || answer.id === 'week_fill') {
      const currentEntry = knowledge().chunks.find(chunk => chunk.id.split(':')[1] === answer.id);
      if (currentEntry) return reply(currentEntry.body, [currentEntry.source]);
    }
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
  const { eligible, unresolved } = exercisePreferences(account, catalog, new Set());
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
  return reply(exercise.name + ': ' + exercise.instructions, exerciseReferences(exercise));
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

import { createFitnessChart } from './ui.js';
import { equipmentLabel, equipmentNames, requiredEquipment } from './equipment.js';
import { actions, button, calendarDate, empty, field, form, grid, h, heading, panel, pill, stack, submit, today } from './ui.js';
import { summarize, reportingBounds } from './analytics.js';
import { exercisePreferences, primaryMuscles, swapExercise, timedExercise } from './exercise-preferences.js';
import { recommendationPredatesProfile } from './profile-fields.js';

const musclesOf = exercise => exercise.exercise_muscle_groups.map(item => item.muscle_groups?.name).filter(Boolean);
export function catalogPage(context) {
  const catalog = context.data.catalog.filter(exercise => !exercise.archived_at);
  const matches = h('div', { class: 'grid' });
  const count = h('p', { role: 'status', class: 'muted' });
  const filters = grid(
    field('Search exercises', 'search', { type: 'search', placeholder: 'Name or equipment' }),
    field('Muscle group', 'muscle', { values: [['', 'All muscle groups'], ...new Set(catalog.flatMap(musclesOf).sort())] }),
    field('Equipment', 'equipment', { values: [['', 'All equipment'], ...[...new Set(catalog.flatMap(item => requiredEquipment(item.equipment)))].sort().map(id => [id, equipmentNames.get(id) ?? id])] }),
    field('Difficulty', 'difficulty', { values: [['', 'All levels'], 'beginner', 'intermediate', 'advanced'] }),
  );
  const draw = () => {
    const get = name => filters.querySelector('[name=' + name + ']').value;
    const search = get('search').trim().toLowerCase();
    const filtered = catalog.filter(exercise =>
      [exercise.name, equipmentLabel(exercise.equipment), ...musclesOf(exercise)].join(' ').toLowerCase().includes(search) &&
      (!get('muscle') || musclesOf(exercise).includes(get('muscle'))) &&
      (!get('equipment') || requiredEquipment(exercise.equipment).includes(get('equipment'))) &&
      (!get('difficulty') || exercise.difficulty === get('difficulty')));
    count.textContent = filtered.length + (filtered.length === 1 ? ' exercise' : ' exercises');
    matches.replaceChildren(...(filtered.length ? filtered.map(exercise => panel(
      h('h2', {}, exercise.name), actions(pill(exercise.difficulty), pill(equipmentLabel(exercise.equipment))),
      h('p', { class: 'muted mb-0' }, 'Primary muscles · ' + primaryMuscles(exercise).map(group => group.name).join(', ')),
      h('p', { class: 'muted mb-0' }, timedExercise(exercise) ? 'Timed movement' : 'Repetition-based movement'),
      h('p', { class: 'mb-0' }, exercise.instructions),
      /^https:\/\//i.test(exercise.source_url ?? '') &&
        h('a', { href: exercise.source_url, target: '_blank', rel: 'noopener noreferrer' }, 'Exercise reference'),
    )) : [empty('No exercises match these filters.')]));
  };
  filters.addEventListener('input', draw);
  draw();
  const requests = h('div', { class: 'stack', 'aria-live': 'polite' });
  async function loadRequests() {
    try {
      const records = await context.request('/exercise-requests');
      requests.replaceChildren(records.length ? records.map(record => panel(
        h('h3', {}, record.name), pill(record.status), empty(new Date(record.requested_at).toLocaleDateString()),
        record.reviewed_at && empty('Reviewed · ' + new Date(record.reviewed_at).toLocaleDateString()),
        record.remarks && h('p', { class: 'mb-0' }, record.remarks),
      )) : empty('You have no exercise requests.'));
    } catch (error) {
      requests.replaceChildren(empty(error.message), button('Retry', loadRequests));
    }
  }
  const requestPanel = h('details', {}, h('summary', {}, 'Request exercise'), panel(
    form(async (fields, element) => {
      const values = Object.fromEntries(fields);
      await context.request('/exercise-requests', 'POST', values);
      element.reset();
      context.notify('Exercise request submitted.');
      await loadRequests();
    },
    field('Exercise name', 'name', { required: true, maxlength: 100 }),
    field('Exercise description', 'description', { required: true, multiline: true, maxlength: 2000 }),
    field('Reason for requesting', 'reason', { required: true, multiline: true, maxlength: 1000 }),
    field('Required equipment (optional)', 'equipment', { maxlength: 200 }),
    field('Reference or source (optional)', 'reference', { maxlength: 350 }),
    actions(submit('Submit request'))),
    h('h2', {}, 'Your requests'), requests));
  requestPanel.addEventListener('toggle', () => { if (requestPanel.open) void loadRequests(); });
  return stack(heading('Exercise library', 'Browse movements by muscle group, equipment, and experience.'),
    h('p', { class: 'library-notice muted' }, 'Start with a manageable effort, move with control, and stop if the movement causes pain.'),
    requestPanel, filters, count, matches);
}

function recommendationCard(context, record, plan) {
  if (!Array.isArray(plan?.exercises) || plan.exercises.length === 0) {
    return panel(h('h2', {}, 'Saved recommendation'), empty('This older plan does not contain structured exercises.'));
  }
  const exercises = plan.exercises.map(exercise => ({ ...exercise }));
  const catalog = context.data.catalog;
  const byId = new Map(catalog.map(exercise => [exercise.id, exercise]));
  const draft = kind => {
    const available = new Set(exercisePreferences(context.account, catalog).eligible.map(exercise => exercise.id));
    if (exercises.some(exercise => !available.has(exercise.exercise_id) ||
      !Number.isInteger(exercise.sets) || exercise.sets < 1 || exercise.sets > 20)) {
      context.notify('This plan no longer matches your profile or catalog. Generate a new plan.', true);
      return;
    }
    const record = { title: title.textContent };
    if (kind === 'schedule') {
      record.scheduled_date = today();
      record.workout_schedule_items = exercises.map((exercise, index) => ({
        exercise_id: exercise.exercise_id, target_sets: exercise.sets, target_reps: exercise.reps,
        target_seconds: exercise.seconds, rest_seconds: exercise.rest_seconds, position: index + 1,
      }));
    } else {
      record.started_at = new Date().toISOString();
      record.live = true;
      record.workout_entries = exercises.flatMap(exercise => Array.from({ length: exercise.sets }, () => ({
        exercise_id: exercise.exercise_id, repetitions: exercise.reps, duration_seconds: exercise.seconds, rest_seconds: exercise.rest_seconds,
      }))).map((entry, index) => ({ ...entry, position: index + 1 }));
    }
    context.memory.workoutDraft = { kind, record };
    context.open(kind === 'schedule' ? 'schedule' : 'workouts');
  };
  const difficulty = plan.difficulty ?? 'Not recorded';
  const difficultyBadge = pill(difficulty);
  const tags = actions();
  const updateTags = () => {
    const counts = new Map();
    for (const exercise of exercises) {
      for (const muscle of primaryMuscles(byId.get(exercise.exercise_id) ?? {})) {
        counts.set(muscle.name, (counts.get(muscle.name) ?? 0) + 1);
      }
    }
    const names = [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    tags.replaceChildren(...names.slice(0, 3).map(pill));
    if (names.length > 3) {
      const more = pill('+' + (names.length - 3) + ' more');
      more.title = names.slice(3).join(', ');
      tags.append(more);
    }
  };
  updateTags();
  const list = h('ul', { class: 'mb-0 stack' }, exercises.map(exercise => {
    const name = h('strong');
    const gear = h('span');
    const details = h('div', { class: 'muted' });
    function renderExercise() {
      const item = byId.get(exercise.exercise_id);
      name.textContent = item?.name ?? exercise.name;
      gear.textContent = equipmentLabel(item?.equipment ?? exercise.equipment);
      details.replaceChildren(...[item?.difficulty, item && musclesOf(item).join(', '), item?.instructions]
        .filter(Boolean).map(value => h('div', {}, value)));
    }
    renderExercise();
    const swap = button('Swap', () => {
      const candidate = swapExercise(catalog, context.account, exercise.exercise_id, exercises.map(item => item.exercise_id));
      if (!candidate) return context.notify('No unused exercise matches this muscle group and your profile.', true);
      Object.assign(exercise, { exercise_id: candidate.id, name: candidate.name, equipment: candidate.equipment,
        difficulty: candidate.difficulty });
      renderExercise();
      difficultyBadge.textContent = ['advanced', 'intermediate', 'beginner'].find(level =>
        exercises.some(item => (byId.get(item.exercise_id)?.difficulty ?? item.difficulty) === level)) ?? difficulty;
      title.textContent = (exercises.slice(0, 2).map(item => item.name).join(' & ') + ' Workout').slice(0, 100);
      summary.textContent = 'This workout targets your ' + plan.objective.toLowerCase() +
        ' goal using movements that match your equipment, experience, and exclusions.';
      updateTags();
      context.notify('Swapped to ' + candidate.name + '.');
    });
    return h('li', {}, name, ' · ' + exercise.sets + ' sets of ' + (exercise.reps ? exercise.reps + ' reps' : exercise.seconds + ' seconds') +
      ' · rest ' + exercise.rest_seconds + ' seconds · ', gear,
      h('details', {}, h('summary', {}, 'Exercise details'), details), actions(swap));
  }));
  const oldTitle = /\b(?:alternative \d+|workout)$/i.test(plan.title ?? '') && !plan.preferred_minutes;
  const title = h('h2', { class: 'recommendation-title mb-0' }, oldTitle
    ? (exercises.slice(0, 2).map(exercise => exercise.name).join(' & ') + ' Workout').slice(0, 100)
    : plan.title || 'Saved workout');
  const summary = h('p', { class: 'mb-0' }, plan.explanation);
  return panel(title, actions(pill(plan.model_version ? 'Model-ranked' : (plan.source ?? record.source) === 'ai' ? 'Saved recommendation' : 'Rule-based'),
    pill(plan.estimated_minutes + ' min'), difficultyBadge), tags,
  h('div', {}, h('h3', {}, 'Why this workout?'), summary),
  plan.duration_note && empty(plan.duration_note),
  actions(button('Start Workout', () => draft('session'), 'accent'), button('Schedule workout', () => draft('schedule'))),
  h('details', { class: 'recommendation' }, h('summary', {}, 'Exercises (' + exercises.length + ')'),
  h('div', { class: 'recommendation-body stack' }, list, h('p', { class: 'muted mb-0' }, plan.recovery))));
}

export function recommendationPage(context) {
  const latest = context.data.recommendations[0];
  const preferences = context.account.workout_preferences;
  const available = new Set(exercisePreferences(context.account, context.data.catalog).eligible.map(exercise => exercise.id));
  const saved = latest ? (latest.content?.options ?? [latest.content]).slice(0, 3) : [];
  const stale = recommendationPredatesProfile(latest, context.account) ||
    Boolean(latest && context.data.generatorVersion && latest.generator_version !== context.data.generatorVersion);
  const options = stale ? [] : saved.filter(plan => !Array.isArray(plan?.exercises) || (
    plan.objective === preferences.objective &&
    (plan.preferred_minutes ?? preferences.minutes) === preferences.minutes &&
    plan.estimated_minutes <= preferences.minutes &&
    plan.exercises.every(exercise => available.has(exercise.exercise_id))
  ));
  const id = context.memory.pendingRecommendation ??= crypto.randomUUID();
  return stack(heading('Workout recommendations', 'Explore workouts that match your fitness profile.'),
    panel(form(async () => {
      let record;
      try {
        record = await context.request('/recommendations/' + id, 'PUT', { previousBatch: latest?.id ?? null });
      } catch (error) {
        if (error.status !== 409) throw error;
        delete context.memory.pendingRecommendation;
        await context.refresh(error.message);
        return;
      }
      delete context.memory.pendingRecommendation;
      if (record.noAlternatives) {
        context.notify('No workout fits your current profile and session length.');
        return;
      }
      await context.refresh(record.content?.cycle_restarted ? 'Started a new recommendation cycle.' : 'Workout options updated.');
    }, actions(submit(options.length ? 'Reroll recommendations' : 'Generate recommendations')))),
    options.length ? stack(
      options.length === 1 && empty('A workout that fits your taste.'),
      grid(options.map(plan => recommendationCard(context, latest, plan))),
    ) : empty(saved.length ? 'Generate recommendations to match your current profile.' : 'No recommendations generated yet.'),
    h('small', { class: 'muted' }, 'Note: Workout suggestions are AI-generated. Consult a physician before exercising with an existing injury.'));
}

export function assistantPanel({ request, close, endpoint = '/chat' }) {
  const conversation = [];
  let generation = 0;
  const log = h('div', { class: 'chat-log stack', role: 'log', 'aria-label': 'Conversation' });
  const messageField = field('Message', 'message', { multiline: true, required: true, maxlength: 1000, rows: 2,
    placeholder: 'Ask about fitness or the app…' });
  const send = submit('➤');
  send.setAttribute('aria-label', 'Send message');
  send.title = 'Send message';
  const status = h('p', { class: 'muted chat-status', role: 'status' });
  const suggestions = ["What's my workout plan today?", "How's my workout progress?", 'What exercises are recommended for me?'];
  const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
  const paragraphs = text => text.trim().split(/\n\s*\n/).flatMap(block => {
    if (block.includes('\n') || block.length < 200) return [block];
    const chunks = [];
    for (const { segment } of sentences.segment(block)) {
      if (chunks.length && chunks.at(-1).length + segment.length <= 200) chunks[chunks.length - 1] += segment;
      else chunks.push(segment);
    }
    return chunks.map(chunk => chunk.trim());
  });
  const bubble = message => h('article', { class: 'message ' + message.role },
    message.role === 'model' && h('strong', { class: 'message-label' }, 'ARANGCO AI'),
    message.source === 'general_ai' && h('small', { class: 'muted' }, 'General AI guidance'),
    message.source === 'verified' && h('small', { class: 'muted' },
      message.mode === 'rag_grounded' ? 'Based on the sources below' : 'Verified information'),
    message.source === 'personal_records' && h('small', { class: 'muted' }, 'From your records'),
    message.role === 'model' ? h('div', { class: 'message-body' }, paragraphs(message.text).map(part => h('p', {}, part)))
      : h('div', {}, message.text),
    Boolean(message.sources?.length) && h('div', { class: 'message-sources' }, message.sources.map(source =>
      h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.title))));
  const render = () => {
    log.replaceChildren(...(conversation.length ? conversation.map(bubble) :
      [h('div', { class: 'stack chat-suggestions' }, suggestions.map(question =>
        button(question, () => {
          if (composer.dataset.busy) return;
          composer.elements.message.value = question;
          composer.requestSubmit();
        })))]));
    log.scrollTop = log.scrollHeight;
  };
  const composer = form(async (fields, element) => {
    const message = { role: 'user', text: fields.get('message').trim() };
    if (!message.text) throw new Error('Enter a message.');
    const ticket = generation;
    log.querySelector('.chat-suggestions')?.remove();
    log.append(bubble(message));
    log.scrollTop = log.scrollHeight;
    status.textContent = 'ARANGCO AI is working…';
    try {
      const { reply, sources, source, mode } = await request(endpoint, 'POST', {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        messages: [...conversation.slice(-8), message].map(({ role, text }) => ({ role, text })),
      });
      if (ticket !== generation) return;
      conversation.push(message, { role: 'model', text: reply, sources, source, mode });
      element.elements.message.value = '';
    } catch (error) {
      if (ticket === generation) throw error;
    } finally {
      status.textContent = '';
      render();
    }
  }, h('div', { class: 'chat-composer' }, messageField, send));
  render();
  messageField.querySelector('textarea').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!send.disabled) composer.requestSubmit();
    }
  });
  const clear = button('⌫', () => {
    generation += 1;
    conversation.length = 0;
    composer.reset();
    composer.querySelector('.error')?.setAttribute('hidden', '');
    status.textContent = '';
    render();
  });
  clear.setAttribute('aria-label', 'Clear conversation');
  clear.title = 'Clear conversation';
  const dismiss = button('×', close);
  dismiss.setAttribute('aria-label', 'Close ARANGCO AI');
  dismiss.title = 'Close ARANGCO AI';
  return h('div', { class: 'assistant-content' },
    h('header', { class: 'chat-header' }, h('img', { class: 'chat-robot', src: '/robot.svg', alt: '', width: 18, height: 18 }),
      h('h2', { id: 'assistant-heading', class: 'mb-0' }, 'ARANGCO AI'), clear, dismiss),
    log, h('footer', { class: 'chat-footer' }, status, composer,
      h('p', { class: 'muted mb-0' }, 'General questions may use online AI. Keep private details out of chat.')));
}

function overviewStat(title, total, report, type, values, memory, maximum) {
  const canvas = h('canvas', { role: 'img', 'aria-label': title + ' by day' });
  const daily = [...report.daily];
  if (report.sessions.length) {
    queueMicrotask(() => {
      if (!canvas.isConnected) return;
      const chart = createFitnessChart(canvas, title, daily.map(([day]) => day), daily.map(([, day]) => values(day)), { type, max: maximum });
      if (chart) memory.overviewCharts.push(chart);
    });
  }
  return panel(h('h2', {}, title), h('div', { class: 'stat' }, total),
    report.sessions.length ? h('div', { class: 'chart chart-compact' }, canvas) : empty('No workouts in this period.'));
}

export function overviewPage(context) {
  const bounds = reportingBounds('30');
  const report = summarize(context.data, bounds);
  context.memory.overviewCharts = [];
  context.memory.cleanup = () => {
    for (const chart of context.memory.overviewCharts.splice(0)) chart.destroy();
  };
  const next = context.data.schedules.find(plan => plan.scheduled_date >= today() && !plan.cancelled_at && !plan.workout_sessions?.length);
  return stack(h('section', { class: 'hero' }, heading('Hello, ' + context.account.display_name,
    'Your training activity for the past 30 days.')),
  grid(
    overviewStat('Completed workouts', report.sessions.length, report, 'bar', day => day.sessions, context.memory),
    overviewStat('Training time', Math.floor(report.minutes / 60) + ' h ' + report.minutes % 60 + ' min',
      report, 'line', day => Math.round(day.minutes * 10) / 10, context.memory),
    overviewStat('Active training days', report.activeDays, report, 'bar', day => day.sessions > 0 ? 1 : 0, context.memory, 1),
  ),
  grid(panel(h('h2', {}, 'Next planned workout'), next
    ? h('p', {}, next.title + ' · ' + calendarDate(next.scheduled_date)) : empty('No upcoming workouts.'),
    actions(button('Open schedule', () => context.open('schedule')))),
  panel(h('h2', {}, 'Fitness objective'), h('p', {}, context.account.workout_preferences.objective),
    actions(button('View profile', () => context.open('profile'))))));
}

import { createFitnessChart } from './ui.js';
import { equipmentLabel, equipmentNames, requiredEquipment } from './equipment.js';
import { actions, button, dateTime, empty, field, form, grid, h, heading, panel, pill, stack, submit, today } from './ui.js';
import { summarize, reportingBounds } from './analytics.js';

const musclesOf = exercise => exercise.exercise_muscle_groups.map(item => item.muscle_groups?.name).filter(Boolean);
export function catalogPage(context) {
  const { catalog } = context.data;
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
      h('p', { class: 'muted mb-0' }, musclesOf(exercise).join(', ')),
      h('p', { class: 'mb-0' }, exercise.instructions),
      empty('Start with a manageable effort, move with control, and stop if the movement causes pain.'),
    )) : [empty('No exercises match these filters.')]));
  };
  filters.addEventListener('input', draw);
  draw();
  return stack(heading('Exercise library', 'Browse movements by muscle group, equipment, and experience.'), filters, count, matches);
}

function recommendationCard(context, record, plan) {
  if (!Array.isArray(plan?.exercises) || plan.exercises.length === 0) {
    return panel(h('h2', {}, 'Saved recommendation'), empty('This older plan does not contain structured exercises.'));
  }
  const draft = kind => {
    const available = new Set(context.data.catalog.map(exercise => exercise.id));
    if (plan.exercises.some(exercise => !available.has(exercise.exercise_id) ||
      !Number.isInteger(exercise.sets) || exercise.sets < 1 || exercise.sets > 20)) {
      context.notify('This plan contains an unavailable exercise or target. Generate a new plan.', true);
      return;
    }
    const record = { title: plan.title };
    if (kind === 'schedule') {
      record.scheduled_date = today();
      record.workout_schedule_items = plan.exercises.map((exercise, index) => ({
        exercise_id: exercise.exercise_id, target_sets: exercise.sets, target_reps: exercise.reps,
        target_seconds: exercise.seconds, rest_seconds: exercise.rest_seconds, position: index + 1,
      }));
    } else {
      record.workout_entries = plan.exercises.flatMap(exercise => Array.from({ length: exercise.sets }, () => ({
        exercise_id: exercise.exercise_id, repetitions: exercise.reps, duration_seconds: exercise.seconds, rest_seconds: exercise.rest_seconds,
      }))).map((entry, index) => ({ ...entry, position: index + 1 }));
    }
    context.memory.workoutDraft = { kind, record };
    context.open(kind === 'schedule' ? 'schedule' : 'workouts');
  };
  const difficulty = plan.difficulty ?? 'Not recorded';
  return h('details', { class: 'panel recommendation' },
    h('summary', {}, h('span', { class: 'recommendation-title' }, plan.title || 'Saved workout'),
      h('span', { class: 'actions' }, pill((plan.source ?? record.source) === 'ai' ? 'AI-enhanced' : 'Rule-based'),
        pill(plan.estimated_minutes + ' min'), pill(difficulty), pill(plan.exercises.length + (plan.exercises.length === 1 ? ' exercise' : ' exercises'))),
      h('span', { class: 'muted' }, [plan.objective, ...(plan.muscles ?? [])].filter(Boolean).join(' / '))),
    h('div', { class: 'recommendation-body stack' },
    h('ul', { class: 'mb-0' }, plan.exercises.map(exercise => h('li', {},
      h('strong', {}, exercise.name), ' · ' + exercise.sets + ' sets of ' + (exercise.reps ? exercise.reps + ' reps' : exercise.seconds + ' seconds') +
      ' · rest ' + exercise.rest_seconds + ' seconds · ' + equipmentLabel(exercise.equipment),
      exercise.alternatives?.length && h('div', { class: 'muted' }, 'Alternatives: ' + exercise.alternatives.map(item => item.name).join(', ')),
    ))),
    h('p', { class: 'mb-0' }, plan.explanation), h('p', { class: 'muted mb-0' }, plan.recovery),
    actions(button('Schedule workout', () => draft('schedule'), 'accent'), button('Log workout', () => draft('session')))));
}

export function recommendationPage(context) {
  const latest = context.data.recommendations[0];
  const options = latest ? (latest.content?.options ?? [latest.content]).slice(0, 3) : [];
  const id = context.memory.pendingRecommendation ??= crypto.randomUUID();
  return stack(heading('Workout recommendations', 'Explore three personalized workout options at a time.'),
    panel(form(async () => {
      const record = await context.request('/recommendations/' + id, 'PUT', {
        previousBatch: latest?.id ?? null,
      });
      delete context.memory.pendingRecommendation;
      if (record.noAlternatives) {
        context.notify('No different workouts fit your current profile and session length.');
        return;
      }
      await context.refresh('Workout options updated.');
    }, actions(submit(latest ? 'Reroll recommendations' : 'Generate recommendations')))),
    options.length ? stack(
      options.length < 3 && empty('Fewer than three different workouts fit your current profile and session length.'),
      grid(options.map(plan => recommendationCard(context, latest, plan))),
    ) : empty('No recommendations generated yet.'));
}

export function assistantPanel({ request, close }) {
  const conversation = [];
  const log = h('div', { class: 'chat-log stack', role: 'log', 'aria-label': 'Conversation' });
  const messageField = field('Message', 'message', { multiline: true, required: true, maxlength: 1000 });
  const send = submit('Send message');
  const render = () => {
    log.replaceChildren(...(conversation.length ? conversation.map(message => h('article', { class: 'message ' + message.role },
      h('strong', {}, message.role === 'user' ? 'You' : 'GYMDAYBIGDAY AI'), h('div', {}, message.text))) :
      [empty('Ask about training, exercise alternatives, or recovery.')]));
    log.scrollTop = log.scrollHeight;
  };
  render();
  const composer = form(async (fields, element) => {
    const message = { role: 'user', text: fields.get('message').trim() };
    if (!message.text) throw new Error('Enter a message.');
    log.append(h('p', { class: 'message user' }, 'You: ' + message.text));
    log.scrollTop = log.scrollHeight;
    send.textContent = 'Sending?';
    try {
      const { reply } = await request('/chat', 'POST', {
        messages: [...conversation.slice(-8), message],
      });
      conversation.push(message, { role: 'model', text: reply });
      element.elements.message.value = '';
      send.textContent = 'Send message';
    } catch (error) {
      send.textContent = 'Retry';
      throw error;
    } finally {
      render();
    }
  }, messageField, actions(send, button('Clear conversation', () => {
    conversation.length = 0;
    composer.reset();
    composer.querySelector('.error')?.setAttribute('hidden', '');
    send.textContent = 'Send message';
    render();
  })));
  return h('div', { class: 'assistant-content' },
    actions(h('img', { src: '/silverback.svg', alt: '', class: 'assistant-symbol', width: 32, height: 32 }),
      h('h2', { id: 'assistant-heading', class: 'mb-0' }, 'Fitness assistant'), button('Close', close)),
    h('p', { class: 'muted mb-0' }, 'Your question and relevant fitness preferences help tailor the reply. Keep personal information out of chat.'),
    log, composer);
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
  const next = context.data.schedules.find(plan => plan.scheduled_date >= today() && !plan.workout_sessions?.length);
  return stack(h('section', { class: 'hero' }, heading('Hello, ' + context.account.display_name,
    'Your training activity for the past 30 days.'), actions(
    button('Log workout', () => context.open('workouts'), 'accent'),
    button('Get a recommendation', () => context.open('recommendations')))),
  grid(
    overviewStat('Completed workouts', report.sessions.length, report, 'bar', day => day.sessions, context.memory),
    overviewStat('Training time', Math.floor(report.minutes / 60) + ' h ' + report.minutes % 60 + ' min',
      report, 'line', day => Math.round(day.minutes * 10) / 10, context.memory),
    overviewStat('Active training days', report.activeDays, report, 'bar', day => day.sessions > 0 ? 1 : 0, context.memory, 1),
  ),
  grid(panel(h('h2', {}, 'Next planned workout'), next
    ? h('p', {}, next.title + ' · ' + next.scheduled_date) : empty('No upcoming workouts.'),
    actions(button('Open schedule', () => context.open('schedule')))),
  panel(h('h2', {}, 'Fitness objective'), h('p', {}, context.account.workout_preferences.objective),
    actions(button('View profile', () => context.open('profile'))))));
}

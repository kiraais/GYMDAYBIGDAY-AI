import { equipmentLabel, equipmentNames, requiredEquipment } from './equipment.js';
import { actions, button, checkbox, dateTime, empty, field, form, grid, h, heading, panel, pill, stack, submit, today } from './ui.js';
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
        target_seconds: exercise.seconds, position: index + 1,
      }));
    } else {
      record.workout_entries = plan.exercises.flatMap(exercise => Array.from({ length: exercise.sets }, () => ({
        exercise_id: exercise.exercise_id, repetitions: exercise.reps, duration_seconds: exercise.seconds,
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
    panel(form(async fields => {
      const record = await context.request('/recommendations/' + id, 'PUT', {
        ai: fields.has('ai'), previousBatch: latest?.id ?? null,
      });
      delete context.memory.pendingRecommendation;
      if (record.noAlternatives) {
        context.notify('No different workouts fit your current profile and session length.');
        return;
      }
      context.memory.recommendationAI = fields.has('ai');
      const fallback = fields.has('ai') && record.source !== 'ai';
      await context.refresh(fallback ? 'Gemini guidance was unavailable. Your workout options use rule-based guidance.' : 'Workout options updated.');
    }, checkbox('Use Gemini for explanations and recovery guidance.', 'ai', context.memory.recommendationAI),
    actions(submit(latest ? 'Reroll recommendations' : 'Generate recommendations')))),
    options.length ? stack(
      options.length < 3 && empty('Fewer than three different workouts fit your current profile and session length.'),
      grid(options.map(plan => recommendationCard(context, latest, plan))),
    ) : empty('No recommendations generated yet.'));
}

export function assistantPage(context) {
  const conversation = context.memory.conversation ??= [];
  const log = h('div', { class: 'chat-log stack', role: 'log', 'aria-label': 'Conversation' });
  const render = () => {
    log.replaceChildren(...(conversation.length ? conversation.map(message => h('article', { class: 'message ' + message.role },
      h('strong', {}, message.role === 'user' ? 'You' : 'Fitness assistant'), h('div', {}, message.text))) :
      [empty('Ask about training, exercise alternatives, or recovery.')]));
    log.scrollTop = log.scrollHeight;
  };
  render();
  return stack(heading('Fitness assistant', 'Get general fitness guidance and recovery suggestions.'),
    panel(h('p', { class: 'muted mb-0' },
      'AI guidance does not replace professional medical advice or individualized guidance from qualified fitness professionals. Keep personal information and credentials out of chat.'),
    log, form(async (fields, element) => {
      const message = { role: 'user', text: fields.get('message').trim() };
      if (!message.text) throw new Error('Enter a message.');
      const pending = h('p', { class: 'message user' }, 'You: ' + message.text);
      log.append(pending);
      log.scrollTop = log.scrollHeight;
      try {
        const { reply } = await context.request('/chat', 'POST', {
          messages: [...conversation.slice(-8), message], consent: fields.has('consent'),
        });
        conversation.push(message, { role: 'model', text: reply });
        element.elements.message.value = '';
      } finally {
        render();
      }
    }, checkbox('Allow Gemini to process this conversation and a summary of my recent training.', 'consent'),
    field('Message', 'message', { multiline: true, required: true, maxlength: 1000 }),
    actions(submit('Send message'), button('Clear conversation', () => {
      conversation.length = 0;
      render();
    })))));
}

export function overviewPage(context) {
  const bounds = reportingBounds('30');
  const report = summarize(context.data, bounds);
  const next = context.data.schedules.find(plan => plan.scheduled_date >= today() && !plan.workout_sessions?.length);
  return stack(h('section', { class: 'hero' }, heading('Hello, ' + context.account.display_name,
    'Your training activity for the past 30 days.'), actions(
    button('Log workout', () => context.open('workouts'), 'accent'),
    button('Get a recommendation', () => context.open('recommendations')))),
  grid(
    panel(h('h2', {}, 'Workouts completed'), h('div', { class: 'stat' }, report.sessions.length)),
    panel(h('h2', {}, 'Training time'), h('div', { class: 'stat' }, report.minutes + ' min')),
    panel(h('h2', {}, 'Active training days'), h('div', { class: 'stat' }, report.activeDays)),
  ),
  grid(panel(h('h2', {}, 'Next planned workout'), next
    ? h('p', {}, next.title + ' · ' + next.scheduled_date) : empty('No upcoming workouts.'),
    actions(button('Open schedule', () => context.open('schedule')))),
  panel(h('h2', {}, 'Fitness objective'), h('p', {}, context.account.workout_preferences.objective),
    actions(button('View profile', () => context.open('profile'))))));
}

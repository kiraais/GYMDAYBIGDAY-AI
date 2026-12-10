import { actions, button, calendarDate, dateTime, empty, exerciseSelect, field, form, grid, h, heading, localValue, panel, pill, stack, submit, today } from './ui.js';
import { swapExercise } from './exercise-preferences.js';

const sorted = rows => [...(rows ?? [])].sort((a, b) => a.position - b.position);
const nameOf = (catalog, id) => catalog.find(exercise => exercise.id === id)?.name || 'Catalog exercise';

<<<<<<< HEAD
function setRow(catalog, kind, record, remove, swap) {
=======
function restTimer() {
  const output = h('span', { class: 'stat', role: 'timer' }, '0:00');
  const label = h('span', { role: 'status' });
  let timeout;
  let until;
  function stop() {
    clearTimeout(timeout);
    output.textContent = '0:00';
    label.textContent = '';
  }
  const node = panel(h('h3', {}, 'Rest timer'), actions(output, button('Reset timer', stop)), label);
  function tick() {
    if (!node.isConnected) return;
    const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    output.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    if (seconds > 0) timeout = setTimeout(tick, 200);
    else label.textContent = 'Rest complete.';
  }
  return { node, start(seconds) {
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) {
      label.textContent = 'Enter a rest time from 1 to 3600 seconds.';
      return;
    }
    stop();
    until = Date.now() + seconds * 1000;
    tick();
  } };
}

function setRow(catalog, kind, record, remove, timer) {
>>>>>>> origin/main
  const schedule = kind === 'schedule';
  const rest = field('Rest (seconds)', 'rest_seconds', { type: 'number', min: 0, max: 3600, value: record.rest_seconds });
  return h('fieldset', { class: 'set stack' }, h('legend', { class: 'fs-6' }, schedule ? 'Planned exercise' : 'Completed set'),
    grid(...exerciseSelect(catalog, record.exercise_id),
      schedule
        ? field('Sets', 'target_sets', { type: 'number', min: 1, max: 20, value: record.target_sets ?? 1, required: true })
        : field('Load (kg)', 'weight_kg', { type: 'number', min: 0, max: 750, step: '.01', value: record.weight_kg }),
      field('Repetitions', schedule ? 'target_reps' : 'repetitions', { type: 'number', min: 1, max: 1000,
        value: schedule ? record.target_reps : record.repetitions }),
      field('Duration (seconds)', schedule ? 'target_seconds' : 'duration_seconds', { type: 'number', min: 1, max: 86400,
        value: schedule ? record.target_seconds : record.duration_seconds }),
      rest,
      !schedule && field('Set notes', 'set_notes', { maxlength: 500, value: record.notes }),
<<<<<<< HEAD
    ), actions(swap && button('Swap', swap), button('Remove row', remove)));
=======
    ), actions(timer && button('Start rest', () => timer.start(rest.querySelector('input').valueAsNumber)), button('Remove row', remove)));
>>>>>>> origin/main
}

function workoutEditor(context, kind, record = {}, editing = false, close) {
  const schedule = kind === 'schedule';
  const live = !schedule && record.live && !editing;
  const id = editing ? record.id : crypto.randomUUID();
  const rows = h('div', { class: 'stack' });
<<<<<<< HEAD
  const catalog = context.data.catalog;
  const pick = row => row.querySelector('[name=exercise_id]');
  const started = localValue(record.started_at ?? new Date(Date.now() - 1800000));
  const add = (entry = {}) => {
    const row = setRow(catalog, kind, entry, () => row.remove(), !schedule && (() => {
      const selected = pick(row).value;
      if (!selected) return context.notify('Choose an exercise before swapping.', true);
      const allRows = [...rows.children];
      const candidate = swapExercise(catalog, context.account, selected, allRows.map(item => pick(item).value));
      if (!candidate) return context.notify('No unused exercise matches this muscle group and your profile.', true);
      for (const item of live ? allRows.filter(item => pick(item).value === selected) : [row]) {
        const exerciseField = pick(item).closest('label');
        const typeField = exerciseField.previousElementSibling;
        const [type, exercise] = exerciseSelect(catalog, candidate.id);
        typeField.replaceWith(type);
        exerciseField.replaceWith(exercise);
      }
      context.notify('Swapped to ' + candidate.name + '.');
    }));
=======
  const timer = schedule ? null : restTimer();
  const add = (entry = {}) => {
    const row = setRow(context.data.catalog, kind, entry, () => row.remove(), timer);
>>>>>>> origin/main
    rows.append(row);
  };
  const entries = schedule ? record.workout_schedule_items : record.workout_entries;
  if (entries?.length) sorted(entries).forEach(add);
  else add();

  return panel(h('h2', {}, editing ? (schedule ? 'Edit or reschedule plan' : 'Edit session')
    : (schedule ? 'Plan a workout' : live ? 'Workout in progress' : 'Log a completed workout')),
  form(async (fields, element) => {
    const items = [...rows.children].map(row => {
      const exercise_id = pick(row).value;
      const read = name => row.querySelector('[name=' + name + ']').value;
      const number = name => read(name) === '' ? null : Number(read(name));
      return schedule ? { exercise_id, target_sets: number('target_sets'), target_reps: number('target_reps'),
        target_seconds: number('target_seconds'), rest_seconds: number('rest_seconds') }
        : { exercise_id, repetitions: number('repetitions'), duration_seconds: number('duration_seconds'),
          weight_kg: number('weight_kg'), notes: read('set_notes'), rest_seconds: number('rest_seconds') };
    });
    const payload = { editing, title: fields.get('title'), notes: fields.get('notes'), items };
    if (schedule) payload.scheduled_date = fields.get('scheduled_date');
    else {
      payload.schedule_id = record.schedule_id;
      payload.started_at = live && !fields.get('completed_at') && fields.get('started_at') === started
        ? record.started_at : new Date(fields.get('started_at')).toISOString();
      payload.completed_at = fields.get('completed_at')
        ? new Date(fields.get('completed_at')).toISOString() : new Date().toISOString();
    }
    await context.request('/workouts/' + kind + '/' + id, 'PUT', payload);
    element.inert = true;
    await context.refresh(schedule ? 'Plan saved.' : 'Session saved.');
  }, field('Title', 'title', { value: record.title, maxlength: 100, required: true }),
  schedule ? field('Workout date', 'scheduled_date', { value: record.scheduled_date ?? today(), type: 'date', required: true })
<<<<<<< HEAD
    : grid(field('Started', 'started_at', { value: started, type: 'datetime-local', required: true }),
      field(live ? 'Completed (defaults to save time)' : 'Completed', 'completed_at',
        { value: record.completed_at ? localValue(record.completed_at) : '', type: 'datetime-local', required: !live })),
=======
    : grid(field('Started', 'started_at', { value: record.started_at ? localValue(record.started_at) : '', type: 'datetime-local', required: true }),
      field('Completed', 'completed_at', { value: record.completed_at ? localValue(record.completed_at) : '', type: 'datetime-local', required: true })),
  !schedule && empty('Enter when you actually started and finished. These times are used for your training totals.'),
  timer?.node,
>>>>>>> origin/main
  field('Workout notes', 'notes', { value: record.notes, multiline: true, maxlength: 1000 }), rows,
  actions(button(schedule ? 'Add exercise' : 'Add set', () => {
    if (rows.children.length < 80) add();
    else context.notify('A workout supports up to 80 rows.', true);
  }), submit(schedule ? 'Save plan' : 'Save session'), button('Close editor', close))));
}

function weekFor(value) {
  const start = new Date(value + 'T12:00:00');
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(day.getDate() + index);
    const key = localValue(day).slice(0, 10);
    return { key, label: calendarDate(key) };
  });
}

function completeDraft(plan) {
  const entries = sorted(plan.workout_schedule_items).flatMap(entry =>
    Array.from({ length: entry.target_sets }, () => ({
      exercise_id: entry.exercise_id, repetitions: entry.target_reps, duration_seconds: entry.target_seconds, rest_seconds: entry.rest_seconds,
    })));
  return { schedule_id: plan.workout_sessions?.length ? undefined : plan.id, title: plan.title,
    notes: plan.notes, workout_entries: entries,
    started_at: new Date().toISOString(), live: true };
}

export function workoutPage(context, kind) {
  const schedule = kind === 'schedule';
  const editor = h('div');
  const showEditor = (record, editing) => {
    editor.replaceChildren(workoutEditor(context, kind, record, editing, () => editor.replaceChildren()));
    editor.querySelector('input')?.focus();
  };
  const remove = async (record, control) => {
    if (!window.confirm(schedule ? 'Cancel this planned workout?' : 'Delete this completed workout and its sets?')) return;
    control.disabled = true;
    try {
      await context.request('/workouts/' + kind + '/' + record.id, 'DELETE');
      await context.refresh(schedule ? 'Plan cancelled.' : 'Session deleted.');
    } catch (error) {
      context.notify(error.message, true);
      control.disabled = false;
    }
  };
  const card = record => {
    const complete = schedule && record.workout_sessions?.length > 0;
    const rows = sorted(schedule ? record.workout_schedule_items : record.workout_entries);
    return panel(h('h3', {}, record.title),
      h('div', {}, pill(schedule ? (complete ? 'Completed' : 'Planned') : 'Completed'),
        h('span', { class: 'muted ms-2' }, schedule ? calendarDate(record.scheduled_date) : dateTime(record.completed_at))),
      !schedule && h('p', { class: 'muted mb-0' }, Math.round((Date.parse(record.completed_at) - Date.parse(record.started_at)) / 60000) + ' minutes'),
      record.notes && h('p', { class: 'mb-0' }, record.notes),
      rows.length ? h('ol', { class: 'mb-0' }, rows.map(entry => {
        const reps = schedule ? entry.target_reps : entry.repetitions;
        const sec = schedule ? entry.target_seconds : entry.duration_seconds;
        const details = [schedule && entry.target_sets + ' sets', reps && reps + ' reps',
          sec && sec + ' seconds', entry.rest_seconds > 0 && entry.rest_seconds + ' sec rest', entry.weight_kg != null && entry.weight_kg + ' kg', entry.notes].filter(value => value || value === 0);
        return h('li', {}, nameOf(context.data.catalog, entry.exercise_id) + (details.length ? ' · ' + details.join(' · ') : ''));
      })) : empty('No exercise rows saved.'),
      actions(schedule && button('Start Workout', () => {
          const draft = completeDraft(record);
          if (draft.workout_entries.length > 80) {
            context.notify('This plan exceeds 80 sets. Reduce its targets before logging it.', true);
            return;
          }
          context.memory.workoutDraft = { kind: 'session', record: draft };
          context.open('workouts');
        }, 'accent'),
        button(schedule ? 'Edit or reschedule' : 'Edit', () => showEditor(record, true)),
        button(schedule ? 'Cancel plan' : 'Delete', event => remove(record, event.currentTarget))));
  };
  const recordList = h('div', { class: 'stack' });
  const drawSchedule = () => {
    const date = context.memory.scheduleDate || today();
    const week = weekFor(date);
    const weekly = context.memory.schedulePeriod !== 'day';
    const selected = weekly ? week : week.filter(day => day.key === date);
    const weekday = grid(selected.map(day => {
      const records = context.data.schedules.filter(record => record.scheduled_date === day.key);
      return stack(h('h2', {}, day.label), records.length ? records.map(card) : empty('No workouts planned.'));
    }));
    const filters = grid(
      field('Calendar date', 'calendar_date', { type: 'date', value: date, onchange: event => {
        context.memory.scheduleDate = event.target.value || today();
        drawSchedule();
      } }),
      field('Calendar view', 'calendar_view', { value: weekly ? 'week' : 'day', values: [['week', 'Week'], ['day', 'Day']],
        onchange: event => { context.memory.schedulePeriod = event.target.value; drawSchedule(); } }),
    );
    const previous = button('Previous ' + (weekly ? 'week' : 'day'), () => move(-1));
    const next = button('Next ' + (weekly ? 'week' : 'day'), () => move(1));
    function move(direction) {
      const target = new Date(date + 'T12:00:00');
      target.setDate(target.getDate() + direction * (weekly ? 7 : 1));
      context.memory.scheduleDate = localValue(target).slice(0, 10);
      drawSchedule();
    }
    recordList.replaceChildren(filters, actions(previous, next), weekday);
  };
  if (schedule) drawSchedule();
  else recordList.replaceChildren(context.data.sessions.length ? grid(context.data.sessions.map(card)) : empty('No completed workouts yet.'));
  if (context.memory.workoutDraft?.kind === kind) {
    const record = context.memory.workoutDraft.record;
    delete context.memory.workoutDraft;
    if (schedule) { context.memory.scheduleDate = record.scheduled_date || today(); drawSchedule(); }
    showEditor(record, false);
  }
  return stack(heading(schedule ? 'Workout schedule' : 'Workout log',
    schedule ? 'Plan a session, move it to another date, or log it when completed.' : 'Review completed sessions, including individual sets.'),
  actions(button(schedule ? 'New plan' : 'Log workout',
    () => showEditor(schedule ? { scheduled_date: context.memory.scheduleDate || today() } : {}, false), 'accent')),
  schedule && form(async () => {
    const date = today();
    const { added } = await context.request('/schedule/auto-fill', 'POST', { today: date });
    context.memory.scheduleDate = date;
    context.memory.schedulePeriod = 'week';
    await context.refresh(added ? 'Added ' + added + (added === 1 ? ' workout' : ' workouts') + ' to this week.'
      : 'This week already meets your workout target or has no open days remaining.');
  }, actions(submit('Auto-Fill Week with AI'))),
  editor, recordList);
}

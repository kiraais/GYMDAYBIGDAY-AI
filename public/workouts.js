import { actions, button, calendarDate, dateTime, empty, exerciseSelect, field, form, grid, h, heading, localValue, panel, pill, stack, submit, today } from './ui.js';
import { swapExercise, timedExercise } from './exercise-preferences.js';
import { PAST_SCHEDULE_MESSAGE, scheduleToday } from './schedule-date.js';

const sorted = rows => [...(rows ?? [])].sort((a, b) => a.position - b.position);
const nameOf = (catalog, id) => catalog.find(exercise => exercise.id === id)?.name || 'Catalog exercise';

function setRow(catalog, kind, record, remove, swap) {
  const schedule = kind === 'schedule';
  const reps = field('Repetitions', schedule ? 'target_reps' : 'repetitions', { type: 'number', min: 1, max: 1000,
    value: schedule ? record.target_reps : record.repetitions });
  const duration = field('Duration (seconds)', schedule ? 'target_seconds' : 'duration_seconds', { type: 'number', min: 1, max: 86400,
    value: schedule ? record.target_seconds : record.duration_seconds });
  const rest = schedule
    ? field('Rest (seconds)', 'rest_seconds', { type: 'number', min: 0, max: 3600, value: record.rest_seconds })
    : h('input', { type: 'hidden', name: 'rest_seconds', value: record.rest_seconds ?? '' });
  const row = h('fieldset', { class: 'set stack' }, h('legend', { class: 'fs-6' }, schedule ? 'Planned exercise' : 'Completed set'),
    grid(...exerciseSelect(catalog, record.exercise_id),
      schedule
        ? field('Sets', 'target_sets', { type: 'number', min: 1, max: 20, value: record.target_sets ?? 1, required: true })
        : field('Load (kg, optional)', 'weight_kg', { type: 'number', min: 0, max: 750, step: '.01', value: record.weight_kg }),
      reps, duration, rest,
      !schedule && field('Set notes (optional)', 'set_notes', { maxlength: 500, value: record.notes }),
    ), actions(swap && button('Swap', swap), button(schedule ? 'Remove exercise' : 'Remove set', remove)));
  if (!schedule) {
    const update = () => {
      const id = row.querySelector('[name=exercise_id]').value;
      const exercise = catalog.find(item => item.id === id);
      const timed = exercise && timedExercise(exercise);
      reps.hidden = Boolean(timed);
      duration.hidden = Boolean(exercise && !timed);
      reps.querySelector('input').required = Boolean(exercise && !timed);
      reps.querySelector('input').disabled = reps.hidden;
      duration.querySelector('input').required = Boolean(timed);
      duration.querySelector('input').disabled = duration.hidden;
    };
    row.addEventListener('change', event => { if (event.target.tagName === 'SELECT') update(); });
    update();
  }
  return row;
}

function workoutEditor(context, kind, record = {}, editing = false, close) {
  const schedule = kind === 'schedule';
  const live = !schedule && record.live;
  const id = editing ? record.id : crypto.randomUUID();
  const rows = h('div', { class: 'stack' });
  const catalog = context.data.catalog;
  const pick = row => row.querySelector('[name=exercise_id]');
  const started = record.started_at ? localValue(record.started_at) : '';
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const earliest = () => scheduleToday(timeZone);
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
        exercise.querySelector('select').dispatchEvent(new Event('change', { bubbles: true }));
      }
      context.notify('Swapped to ' + candidate.name + '.');
    }));
    rows.append(row);
  };
  const entries = schedule ? record.workout_schedule_items : record.workout_entries;
  if (entries?.length) sorted(entries).forEach(add);
  else add();

  const editor = panel(h('h2', {}, editing ? (schedule ? 'Edit or reschedule plan' : 'Edit session')
    : (schedule ? 'Plan a workout' : live ? 'Workout in progress' : 'Log a workout')),
  form(async (fields, element, submitter) => {
    validation.textContent = '';
    const incomplete = !schedule && submitter?.value === 'incomplete';
    if (incomplete) {
      const finish = element.elements.completed_at;
      finish.disabled = true;
      try {
        if (!element.reportValidity()) throw new Error('Fill in the required workout fields before saving.');
      } finally {
        finish.disabled = false;
      }
    }
    const items = [...rows.children].map(row => {
      const exercise_id = pick(row).value;
      const read = name => {
        const input = row.querySelector('[name=' + name + ']');
        return input.disabled ? '' : input.value;
      };
      const number = name => read(name) === '' ? null : Number(read(name));
      return schedule ? { exercise_id, target_sets: number('target_sets'), target_reps: number('target_reps'),
        target_seconds: number('target_seconds'), rest_seconds: number('rest_seconds') }
        : { exercise_id, repetitions: number('repetitions'), duration_seconds: number('duration_seconds'),
          weight_kg: number('weight_kg'), notes: read('set_notes'), rest_seconds: number('rest_seconds') };
    });
    const payload = { editing, title: fields.get('title'), notes: fields.get('notes'), items };
    if (!items.length) throw new Error(schedule ? 'Add at least one exercise.' : 'Add at least one completed set.');
    if (schedule) {
      payload.scheduled_date = fields.get('scheduled_date');
      if (payload.scheduled_date < earliest()) throw new Error(PAST_SCHEDULE_MESSAGE);
      payload.timeZone = timeZone;
    }
    else {
      payload.schedule_id = record.schedule_id;
      payload.incomplete = incomplete;
      const startValue = fields.get('started_at');
      if (!startValue) throw new Error('Enter the workout start time.');
      payload.started_at = live && startValue === started
        ? record.started_at : new Date(startValue).toISOString();
      payload.completed_at = incomplete ? null : new Date(fields.get('completed_at')).toISOString();
    }
    await context.request('/workouts/' + kind + '/' + id, 'PUT', payload);
    element.inert = true;
    delete context.memory.hasUnsavedWorkout;
    await context.refresh(schedule ? 'Plan saved.' : incomplete ? 'Incomplete workout saved.' : 'Workout completed.');
  }, field('Title', 'title', { value: record.title, maxlength: 100, required: true }),
  schedule ? field('Workout date', 'scheduled_date', {
    value: record.scheduled_date >= earliest() ? record.scheduled_date : earliest(), min: earliest(),
    type: 'date', required: true, onfocus: event => { event.target.min = earliest(); },
    oninput: event => { event.target.min = earliest(); } })
    : grid(field('Started', 'started_at', { value: started, type: 'datetime-local', required: true }),
      field('Finished (required to complete)', 'completed_at',
        { value: record.completed_at ? localValue(record.completed_at) : '', type: 'datetime-local', required: true })),
  !schedule && empty('Enter the title, start time, and exercise details for each set. Enter a finish time when completing the workout.'),
  field(schedule ? 'Workout notes' : 'Workout notes (optional)', 'notes', { value: record.notes, multiline: true, maxlength: 1000 }), rows,
  actions(button(schedule ? 'Add exercise' : 'Add set', () => {
    if (rows.children.length < 80) add();
    else context.notify('A workout supports up to 80 rows.', true);
  }), submit(schedule ? 'Save plan' : 'Complete Workout'),
    !schedule && h('button', { type: 'submit', value: 'incomplete', formnovalidate: true, class: 'btn btn-outline-light' }, 'Save as Incomplete'),
    button('Close', close))));
  const workoutForm = editor.querySelector('form');
  if (schedule) {
    const dateControl = workoutForm.elements.scheduled_date;
    const refreshMinimum = () => {
      if (!dateControl.isConnected) return;
      dateControl.min = earliest();
      setTimeout(refreshMinimum, 60000 - Date.now() % 60000);
    };
    queueMicrotask(refreshMinimum);
  }
  const validation = h('p', { class: 'error mb-0', role: 'status', hidden: true });
  workoutForm.prepend(validation);
  workoutForm.addEventListener('invalid', event => {
    const label = event.target.closest('label')?.querySelector('.form-label')?.textContent;
    validation.textContent = schedule && event.target.name === 'scheduled_date' && event.target.value &&
      event.target.value < earliest() ? PAST_SCHEDULE_MESSAGE :
      label ? label + ': ' + event.target.validationMessage : event.target.validationMessage;
    validation.hidden = false;
  }, true);
  workoutForm.addEventListener('input', () => { validation.hidden = true; });
  if (!schedule) {
    const snapshot = () => JSON.stringify([...new FormData(workoutForm)]);
    const initial = snapshot();
    context.memory.hasUnsavedWorkout = () => snapshot() !== initial;
  }
  return editor;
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
  return { schedule_id: plan.id, title: plan.title,
    notes: plan.notes, workout_entries: entries,
    started_at: new Date().toISOString(), live: true };
}

export function workoutPage(context, kind) {
  const schedule = kind === 'schedule';
  const editor = h('div');
  const closeEditor = () => {
    if (context.memory.hasUnsavedWorkout?.() && !window.confirm('Discard your unsaved workout changes?')) return false;
    delete context.memory.hasUnsavedWorkout;
    editor.replaceChildren();
    return true;
  };
  const showEditor = (record, editing) => {
    if (schedule && !editing && record.scheduled_date &&
        record.scheduled_date < scheduleToday(Intl.DateTimeFormat().resolvedOptions().timeZone)) {
      context.notify(PAST_SCHEDULE_MESSAGE, true);
      return;
    }
    if (!closeEditor()) return;
    editor.replaceChildren(workoutEditor(context, kind, record, editing, closeEditor));
    editor.querySelector('input')?.focus();
  };
  const remove = async (record, control) => {
    if (!window.confirm(schedule ? 'Cancel this planned workout?' : 'Delete this incomplete workout?')) return;
    control.disabled = true;
    try {
      await context.request('/workouts/' + kind + '/' + record.id, 'DELETE');
      await context.refresh(schedule ? 'Plan cancelled.' : 'Incomplete workout deleted.');
    } catch (error) {
      context.notify(error.message, true);
      control.disabled = false;
    }
  };
  const drafts = context.data.drafts ?? [];
  const draftRecord = record => ({ ...record, live: true,
    workout_entries: (record.draft_items ?? []).map((item, position) => ({ ...item, position: position + 1 })),
  });
  const card = record => {
    const completion = schedule ? record.workout_sessions?.[0] : null;
    const incomplete = !schedule && record.completed_at == null;
    const planned = schedule && !completion && !record.cancelled_at;
    const status = schedule ? completion ? 'Completed' : record.cancelled_at ? 'Cancelled' : 'Planned'
      : incomplete ? 'Incomplete' : 'Completed';
    const rows = sorted(schedule ? record.workout_schedule_items : incomplete ? draftRecord(record).workout_entries : record.workout_entries);
    const existing = planned && drafts.find(item => item.schedule_id === record.id);
    const details = h('details', { class: 'workout-record' }, h('summary', {}, record.title, ' ', pill(status)),
      stack(h('div', { class: 'muted' }, schedule ? calendarDate(record.scheduled_date) : dateTime(record.completed_at ?? record.started_at)),
      completion?.completed_at && h('p', {}, 'Completed ' + dateTime(completion.completed_at)),
      record.cancelled_at && h('p', {}, 'Cancelled ' + dateTime(record.cancelled_at)),
      !schedule && !incomplete && h('p', { class: 'muted mb-0' }, Math.round((Date.parse(record.completed_at) - Date.parse(record.started_at)) / 60000) + ' minutes'),
      record.notes && h('p', { class: 'mb-0' }, record.notes),
      rows.length ? h('ol', { class: 'mb-0' }, rows.map(entry => {
        const reps = schedule ? entry.target_reps : entry.repetitions;
        const sec = schedule ? entry.target_seconds : entry.duration_seconds;
        const details = [schedule && entry.target_sets + ' sets', reps && reps + ' reps',
          sec && sec + ' seconds', entry.rest_seconds > 0 && entry.rest_seconds + ' sec rest', entry.weight_kg != null && entry.weight_kg + ' kg', entry.notes].filter(value => value || value === 0);
        return h('li', {}, nameOf(context.data.catalog, entry.exercise_id) + (details.length ? ' · ' + details.join(' · ') : ''));
      })) : empty('No exercise rows saved.'),
      (planned || incomplete) && actions(planned && button(existing ? 'Continue workout' : 'Start Workout', () => {
          const draft = existing ? draftRecord(existing) : completeDraft(record);
          if (draft.workout_entries.length > 80) {
            context.notify('This plan exceeds 80 sets. Reduce its targets before logging it.', true);
            return;
          }
          context.memory.workoutDraft = { kind: 'session', record: draft, editing: Boolean(existing) };
          context.open('workouts');
        }, 'accent'),
        button(schedule ? 'Edit or reschedule' : 'Continue', () => showEditor(schedule ? record : draftRecord(record), true)),
        button(schedule ? 'Cancel plan' : 'Delete', event => remove(record, event.currentTarget)))));
    return panel(details);
  };
  const recordList = h('div', { class: 'stack' });
  const drawSchedule = () => {
    const date = context.memory.scheduleDate || today();
    const week = weekFor(date);
    const weekly = context.memory.schedulePeriod !== 'day';
    const selected = weekly ? week : week.filter(day => day.key === date);
    const visibleDates = new Set(selected.map(day => day.key));
    const history = context.data.schedules.filter(record => visibleDates.has(record.scheduled_date) &&
      (record.cancelled_at || record.workout_sessions?.length));
    const weekday = grid(selected.map(day => {
      const records = context.data.schedules.filter(record => record.scheduled_date === day.key &&
        !record.cancelled_at && !record.workout_sessions?.length);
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
    recordList.replaceChildren(filters, actions(previous, next), weekday,
      ...(history.length ? [h('details', {}, h('summary', {}, 'Plan history'), grid(history.map(card)))] : []));
  };
  if (schedule) drawSchedule();
  else recordList.replaceChildren(
    h('h2', {}, 'Incomplete workouts'), drafts.length ? grid(drafts.map(card)) : empty('No incomplete workouts.'),
    h('h2', {}, 'Completed workouts'), context.data.sessions.length ? grid(context.data.sessions.map(card)) : empty('No completed workouts yet.'),
  );
  if (context.memory.workoutDraft?.kind === kind) {
    const { record, editing = false } = context.memory.workoutDraft;
    delete context.memory.workoutDraft;
    if (schedule) { context.memory.scheduleDate = record.scheduled_date || today(); drawSchedule(); }
    showEditor(record, editing);
  }
  return stack(heading(schedule ? 'Workout schedule' : 'Workout log',
    schedule ? 'Schedule workouts for today or later. Use the calendar to review earlier plans.' : 'Continue incomplete workouts or review completed sets.'),
  actions(button(schedule ? 'New plan' : 'Log workout',
    () => {
      const selected = context.memory.scheduleDate || today();
      showEditor(schedule ? { scheduled_date: selected } : {}, false);
    }, 'accent')),
  editor, recordList);
}

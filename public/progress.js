import { createFitnessChart, actions, button, dateTime, empty, field, form, grid, h, heading, localValue, numeric, panel, pill, stack, submit, today } from './ui.js';
import { reportingBounds, summarize } from './analytics.js';

const trackingOptions = [
  ['manual', 'Manual percentage'], ['workouts', 'Completed workouts'],
  ['training_minutes', 'Training minutes'], ['measurements', 'Recorded measurements'],
];
const trackingUnits = { workouts: 'workouts', training_minutes: 'training minutes', measurements: 'measurements' };

function goalFields(record) {
  const tracking = field('Track progress by', 'tracking_type', { values: trackingOptions, value: record.tracking_type ?? 'manual' });
  const percent = field('Goal progress (%)', 'progress_percent', { type: 'number', value: record.progress_percent ?? 0, min: 0, max: 100, step: '.01', required: true });
  const target = field('Target amount', 'target_value', { type: 'number', value: record.target_value, min: 1, max: 100000, required: true });
  const status = field('Goal status', 'status', { values: [['active', 'Active'], ['completed', 'Completed'], ['cancelled', 'Cancelled']],
    value: record.tracking_type && record.tracking_type !== 'manual' && record.status === 'completed' ? 'active' : record.status });
  const select = tracking.querySelector('select');
  const statusSelect = status.querySelector('select');
  const update = () => {
    const manual = select.value === 'manual';
    percent.hidden = !manual;
    percent.querySelector('input').disabled = !manual;
    target.hidden = manual;
    target.querySelector('input').disabled = manual;
    statusSelect.options[1].disabled = !manual;
    if (!manual && statusSelect.value === 'completed') statusSelect.value = 'active';
  };
  select.addEventListener('change', update);
  update();
  return [tracking, percent, target, status];
}

function recordEditor(context, type, record, exit) {
  const target = type === 'goals';
  const id = record.id ?? crypto.randomUUID();
  const editor = panel(h('h2', {}, (record.id ? 'Edit ' : 'Add ') + (target ? 'goal' : 'measurement')),
    form(async fields => {
      const value = target ? {
        title: fields.get('title'), description: fields.get('description'), status: fields.get('status'),
        progress_percent: numeric(fields, 'progress_percent'), tracking_type: fields.get('tracking_type'),
        target_value: numeric(fields, 'target_value'), target_date: fields.get('target_date'),
      } : {
        measured_at: new Date(fields.get('measured_at')).toISOString(), weight_kg: numeric(fields, 'weight_kg'),
        waist_cm: numeric(fields, 'waist_cm'), body_fat_percent: numeric(fields, 'body_fat_percent'),
      };
      await context.request('/' + type + '/' + id, 'PUT', { ...value, editing: Boolean(record.id) });
      await context.refresh(target ? 'Goal saved.' : 'Measurement saved.');
    }, target ? grid(
      field('Goal title', 'title', { value: record.title, maxlength: 100, required: true }),
      ...goalFields(record),
      field('Target date', 'target_date', { type: 'date', value: record.target_date }),
      field('Description', 'description', { value: record.description, multiline: true, maxlength: 500 }),
    ) : grid(
      field('Measured at', 'measured_at', { type: 'datetime-local', required: true, value: localValue(record.measured_at) }),
      field('Body weight (kg)', 'weight_kg', { type: 'number', value: record.weight_kg, min: 2, max: 750, step: '.01' }),
      field('Waist (cm)', 'waist_cm', { type: 'number', value: record.waist_cm, min: 20, max: 350, step: '.01' }),
      field('Body fat (%)', 'body_fat_percent', { type: 'number', value: record.body_fat_percent, min: '.01', max: 75, step: '.01' }),
    ), actions(submit(target ? 'Save goal' : 'Save measurement'))));
  editor.classList.add('progress-editor');
  const snapshot = () => JSON.stringify([...new FormData(editor.querySelector('form'))]);
  const initial = snapshot();
  const close = button(String.fromCharCode(215), () => {
    if (snapshot() === initial || window.confirm('Discard your unsaved changes?')) exit();
  });
  close.classList.add('progress-dismiss');
  close.setAttribute('aria-label', 'Close editor');
  editor.prepend(close);
  return editor;
}

export function progressPage(context) {
  const preferences = context.memory.report ??= { period: '30', start: today(), end: today(), performance: '', metric: 'load' };
  const charts = [];
  const destroy = () => { for (const chart of charts.splice(0)) chart.destroy(); };
  context.memory.cleanup = destroy;
  const editor = h('div');
  const output = h('div', { class: 'stack' });
  const showEditor = (type, record = {}) => {
    editor.replaceChildren(recordEditor(context, type, record, () => editor.replaceChildren()));
    editor.querySelector('input')?.focus();
  };

  const records = (type, entries) => entries.length ? grid(entries.map(record => {
    const goal = type === 'goals';
    const remove = async event => {
      if (!window.confirm(goal ? 'Delete this goal?' : 'Delete this measurement?')) return;
      const control = event.currentTarget;
      control.disabled = true;
      try {
        await context.request('/' + type + '/' + record.id, 'DELETE');
        await context.refresh(goal ? 'Goal deleted.' : 'Measurement deleted.');
      } catch (error) {
        context.notify(error.message, true);
        control.disabled = false;
      }
    };
    const details = goal ? [record.progress_percent + '%', record.status, record.target_date && 'Due ' + record.target_date,
      record.current_value != null && record.current_value + ' / ' + record.target_value + ' ' + trackingUnits[record.tracking_type]]
      : [record.weight_kg != null && record.weight_kg + ' kg', record.waist_cm != null && record.waist_cm + ' cm waist',
        record.body_fat_percent != null && record.body_fat_percent + '% body fat'];
    return panel(h('h3', {}, goal ? record.title : dateTime(record.measured_at)),
      actions(details.filter(Boolean).map(pill)), goal && record.description && h('p', {}, record.description),
      actions(button('Edit', () => showEditor(type, record)), button('Delete', remove)));
  })) : empty(type === 'goals' ? 'No goals saved.' : 'No measurements in this period.');

  function chart(title, labels, values, { type = 'bar', max, minPoints = 1, controls, emptyMessage } = {}) {
    if (values.length < minPoints) return panel(h('h3', {}, title), controls,
      empty(emptyMessage ?? 'There are insufficient records for this chart.'));
    const canvas = h('canvas', { role: 'img', 'aria-label': title });
    const graph = h('div', { class: 'chart' }, canvas);
    const valuesList = h('details', {}, h('summary', {}, 'View values'),
      h('ul', {}, labels.map((label, index) => h('li', {}, label + ': ' + values[index]))));
    const details = h('details', { class: 'progress-chart' }, h('summary', {}, title),
      stack(controls, graph, valuesList));
    let instance;
    details.addEventListener('toggle', () => {
      if (!details.open) return;
      requestAnimationFrame(() => {
        if (!details.open || !canvas.isConnected) return;
        if (instance) instance.resize();
        else {
          instance = createFitnessChart(canvas, title, labels, values, { type, max });
          if (instance) charts.push(instance);
        }
      });
    });
    return panel(details);
  }

  function draw() {
    destroy();
    let bounds;
    try {
      bounds = reportingBounds(preferences.period, preferences.start, preferences.end);
    } catch (error) {
      output.replaceChildren(empty(error.message));
      return;
    }
    const report = summarize(context.data, bounds);
    const daily = [...report.daily];
    const weight = report.measurements.filter(record => record.weight_kg != null);
    const choices = context.data.catalog.filter(item => report.performance.has(item.id));
    if (!choices.some(exercise => exercise.id === preferences.performance)) preferences.performance = choices[0]?.id ?? '';
    const performance = [...(report.performance.get(preferences.performance) ?? [])]
      .filter(([, value]) => value[preferences.metric] != null);
    const performanceFilters = grid(
      field('Exercise', 'performance', { values: choices.length ? choices.map(exercise => [exercise.id, exercise.name]) : [['', 'No logged exercises']],
        value: preferences.performance, onchange: event => { preferences.performance = event.target.value; draw(); } }),
      field('Daily best', 'metric', { values: [['load', 'Load (kg)'], ['reps', 'Repetitions'], ['seconds', 'Duration (seconds)']],
        value: preferences.metric, onchange: event => { preferences.metric = event.target.value; draw(); } }),
    );
    const muscleValues = [...report.muscles];
    output.replaceChildren(
      actions(pill(bounds.label), pill(report.sessions.length + ' workouts'), pill(report.activeDays + ' training days'),
        pill(report.minutes + ' minutes')),
      grid(
        chart('Body weight (kg)', weight.map(record => dateTime(record.measured_at)), weight.map(record => Number(record.weight_kg)), { type: 'line' }),
        chart('Workout frequency', daily.map(([day]) => day), report.sessions.length ? daily.map(([, value]) => value.sessions) : []),
        chart('Training duration (minutes)', daily.map(([day]) => day), report.sessions.length ? daily.map(([, value]) => Math.round(value.minutes * 10) / 10) : []),
        chart('Sets by primary muscle group', muscleValues.map(([name]) => name), muscleValues.map(([, count]) => count)),
        chart('Current goal progress (%)', report.goals.map(goal => goal.title), report.goals.map(goal => Number(goal.progress_percent)),
          { max: 100, emptyMessage: 'Select Add goal above to start tracking a target.' }),
        chart('Exercise performance', performance.map(([day]) => day), performance.map(([, value]) => value[preferences.metric]),
          { type: 'line', minPoints: 2, controls: choices.length ? performanceFilters : null,
            emptyMessage: choices.length
              ? 'Choose a metric you logged for this exercise on at least two different days in the selected period.'
              : 'Use Workout Log to record sets for an exercise on two different days in the selected period.' }),
      ), h('h2', {}, 'Measurement history'), records('measurements', [...report.measurements].reverse()),
      h('h2', {}, 'Current goals'), records('goals', report.goals),
    );
  }
  const custom = grid(
    field('Start date', 'start', { type: 'date', value: preferences.start, onchange: event => { preferences.start = event.target.value; draw(); } }),
    field('End date', 'end', { type: 'date', value: preferences.end, onchange: event => { preferences.end = event.target.value; draw(); } }),
  );
  custom.hidden = preferences.period !== 'custom';
  const period = field('Reporting period', 'period', {
    values: [['7', 'Past 7 days'], ['30', 'Past 30 days'], ['90', 'Past 90 days'], ['all', 'All recorded dates'], ['custom', 'Custom range']],
    value: preferences.period, onchange: event => {
      preferences.period = event.target.value;
      custom.hidden = preferences.period !== 'custom';
      draw();
    },
  });
  draw();
  return stack(heading('Progress', 'Track measurements and training activity from your saved records.'),
    !context.data.sessions.length && panel(empty('Log a workout to see your training progress here.'),
      actions(button('Generate your first workout', () => context.open('recommendations'), 'accent'))),
    actions(button('Add measurement', () => showEditor('measurements'), 'accent'), button('Add goal', () => showEditor('goals'))),
    editor, grid(period, custom), output);
}

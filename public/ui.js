import { equipmentGroups, equipmentId, equipmentLabel, equipmentMatches, equipmentPresets } from './equipment.js';

export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) node.append(child instanceof Node ? child : String(child));
  }
  return node;
}
export const button = (label, onclick, style = 'outline-light') => h('button', {
  type: 'button', class: 'btn btn-' + style, onclick,
}, label);
export const submit = label => h('button', { type: 'submit', class: 'btn btn-accent' }, label);
export const heading = (title, description) => h('header', {}, h('h1', {}, title),
  description && h('p', { class: 'muted' }, description));
export const panel = (...children) => h('section', { class: 'panel stack' }, children);
export const empty = message => h('p', { class: 'muted mb-0' }, message);
export const actions = (...children) => h('div', { class: 'actions' }, children);
export const grid = (...children) => h('div', { class: 'grid' }, children);
export const stack = (...children) => h('div', { class: 'stack' }, children);
export const pill = value => h('span', { class: 'pill' }, value);

export function field(label, name, options = {}) {
  const { values, value, type = 'text', multiline, ...attrs } = options;
  let control;
  if (values) {
    control = h('select', { class: 'form-select', name, ...attrs }, values.map(option => {
      const [key, caption] = Array.isArray(option) ? option : [option, option];
      return h('option', { value: key }, caption);
    }));
  } else if (multiline) control = h('textarea', { class: 'form-control', rows: 3, name, ...attrs });
  else control = h('input', { class: 'form-control', name, type, ...attrs });
  if (value != null) control.value = value;
  return h('label', {}, h('span', { class: 'form-label d-block' }, label), control);
}

export function form(handler, ...children) {
  const feedback = h('p', { role: 'status', class: 'error mb-0', hidden: true });
  const element = h('form', { class: 'stack' }, children, feedback);
  element.addEventListener('submit', async event => {
    event.preventDefault();
    if (element.dataset.busy) return;
    const fields = new FormData(element);
    const buttons = [...element.querySelectorAll('button')].filter(button => !button.disabled);
    element.dataset.busy = 'true';
    element.setAttribute('aria-busy', 'true');
    buttons.forEach(button => { button.disabled = true; });
    feedback.hidden = false;
    feedback.classList.remove('error');
    feedback.textContent = 'Working…';
    try {
      await handler(fields, element, event.submitter);
      feedback.hidden = true;
    } catch (error) {
      feedback.classList.add('error');
      feedback.textContent = error.message || 'Action failed. Try again.';
    } finally {
      delete element.dataset.busy;
      element.removeAttribute('aria-busy');
      buttons.forEach(button => { button.disabled = false; });
    }
  });
  return element;
}

export function equipmentPicker(values = []) {
  const selected = new Set(values.map(equipmentId));
  const count = h('span', { role: 'status' });
  const selectedLabels = h('div', { class: 'actions mt-2' });
  const noMatches = empty('No equipment matches your search.');
  const preset = field('Equipment preset', 'equipment_preset', {
    values: [...equipmentPresets].map(([id, [label]]) => [id, label]), value: 'custom',
  });
  const presetControl = preset.querySelector('select');
  const groups = [['No equipment', [['none', 'Bodyweight']]], ...equipmentGroups].map(([title, equipment]) => {
    const rows = equipment.map(([id, label]) => {
      const input = h('input', { type: 'checkbox', name: 'equipment', value: id,
        checked: id === 'none' || selected.has(id), disabled: id === 'none' });
      return { id, label, input, node: h('label', { class: 'checkbox' }, input, h('span', {}, label)) };
    });
    return { rows, node: h('fieldset', { class: 'equipment-group' }, h('legend', { class: 'fs-6' }, title), rows.map(row => row.node)) };
  });
  const rows = groups.flatMap(group => group.rows);
  const syncPreset = () => {
    const chosen = new Set(rows.filter(row => row.id !== 'none' && row.input.checked).map(row => row.id));
    presetControl.value = [...equipmentPresets].find(([id, [, items]]) =>
      id !== 'custom' && chosen.size === items.length && items.every(item => chosen.has(item)))?.[0] ?? 'custom';
  };
  const updateCount = () => {
    const chosen = rows.filter(row => row.id !== 'none' && row.input.checked);
    count.textContent = chosen.length + ' equipment items selected';
    selectedLabels.replaceChildren(pill('Bodyweight'), ...chosen.map(row =>
      button('Remove ' + row.label, () => {
        row.input.checked = false;
        syncPreset();
        updateCount();
        search.querySelector('input').focus();
      })));
  };
  presetControl.addEventListener('change', () => {
    if (presetControl.value === 'custom') return;
    const choices = new Set(equipmentPresets.get(presetControl.value)[1]);
    for (const row of rows) row.input.checked = row.id === 'none' || choices.has(row.id);
    updateCount();
  });
  const search = field('Search equipment', 'equipment_search', { type: 'search', oninput: event => {
    const query = event.target.value.trim().toLowerCase();
    for (const group of groups) {
      for (const row of group.rows) row.node.hidden = !equipmentMatches(row.id, query);
      group.node.hidden = group.rows.every(row => row.node.hidden);
    }
    noMatches.hidden = groups.some(group => !group.node.hidden);
  } });
  noMatches.hidden = true;
  syncPreset();
  updateCount();
  const list = h('div', { class: 'equipment-list grid' }, groups.map(group => group.node));
  list.addEventListener('change', () => { syncPreset(); updateCount(); });
  return h('fieldset', { class: 'stack equipment-picker' }, h('legend', { class: 'fs-6' }, 'Available equipment'),
    grid(preset, search), h('details', {}, h('summary', {}, count), selectedLabels), list, noMatches);
}

export const numeric = (fields, name) => fields.get(name) ? Number(fields.get(name)) : null;
export const shortDate = value => new Date(value).toLocaleDateString();
export const dateTime = value => new Date(value).toLocaleString();
export const calendarDate = value => new Date(value + 'T12:00:00').toLocaleDateString('en-US', {
  month: 'short', day: '2-digit', year: 'numeric',
});
export function localValue(value = new Date()) {
  const time = new Date(value);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const today = () => localValue().slice(0, 10);

const exerciseTypeNames = new Map([
  ['adductors', 'Thighs'],
  ['hamstrings', 'Thighs'],
  ['quadriceps', 'Thighs'],
  ['lower-back', 'Lower Back'],
  ['upper-back', 'Upper Back'],
]);

export function exerciseSelect(catalog, selected) {
  const groups = new Map();
  let selectedType = '';
  for (const exercise of catalog) {
    if (exercise.archived_at && exercise.id !== selected) continue;
    const primary = exercise.exercise_muscle_groups?.find(item => item.is_primary)?.muscle_groups;
    const type = exerciseTypeNames.get(primary?.slug) ?? primary?.name ?? 'Uncategorized';
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type).push(exercise);
    if (exercise.id === selected) selectedType = type;
  }
  const exerciseField = field('Exercise', 'exercise_id', { values: [], required: true });
  const exerciseControl = exerciseField.querySelector('select');
  exerciseControl.addEventListener('change', () => {
    for (const option of exerciseControl.querySelectorAll('option[data-archived]')) {
      if (!option.selected) option.remove();
    }
  });
  const showExercises = (type, exerciseId = '') => {
    const exercises = (groups.get(type) ?? []).filter(exercise => !exercise.archived_at || exercise.id === exerciseId)
      .sort((a, b) => a.name.localeCompare(b.name));
    const prompt = type ? 'Choose an exercise' : 'Choose an exercise type first';
    exerciseControl.replaceChildren(h('option', { value: '' }, prompt), ...exercises.map(exercise =>
      h('option', { value: exercise.id, 'data-archived': Boolean(exercise.archived_at) },
        exercise.name + (exercise.archived_at ? ' (Archived)' : '') +
        (exercise.equipment === 'none' ? '' : ' / ' + equipmentLabel(exercise.equipment)))));
    exerciseControl.value = exerciseId;
    exerciseControl.disabled = !type;
  };
  const types = [...groups.keys()].sort((a, b) => a.localeCompare(b));
  const typeField = field('Exercise Type', null, {
    values: [['', types.length ? 'Choose an exercise type' : 'No exercises available'], ...types],
    value: selectedType, required: true,
    onchange: event => showExercises(event.target.value),
  });
  showExercises(selectedType, selectedType ? selected : '');
  return [typeField, exerciseField];
}

export function createFitnessChart(canvas, title, labels, values, { type = 'bar', max } = {}) {
  if (!window.Chart) return null;
  const theme = getComputedStyle(document.documentElement);
  const color = name => theme.getPropertyValue(name).trim();
  return new window.Chart(canvas, {
    type, data: { labels, datasets: [{ label: title, data: values, borderColor: color('--accent'),
      backgroundColor: color('--chart-fill'), pointRadius: 3, borderRadius: 3 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
      scales: { x: { ticks: { color: color('--muted'), maxTicksLimit: 6 } },
        y: { min: type === 'bar' ? 0 : undefined, max, ticks: { color: color('--muted') }, grid: { color: color('--border') } } } },
  });
}

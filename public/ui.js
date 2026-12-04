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

export function checkbox(label, name, checked = false) {
  return h('label', { class: 'checkbox' }, h('input', { type: 'checkbox', name, checked }), h('span', {}, label));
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
      await handler(fields, element);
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

export const numeric = (fields, name) => fields.get(name) ? Number(fields.get(name)) : null;
export const shortDate = value => new Date(value).toLocaleDateString();
export const dateTime = value => new Date(value).toLocaleString();
export function localValue(value = new Date()) {
  const time = new Date(value);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const today = () => localValue().slice(0, 10);

export function exerciseSelect(catalog, selected) {
  return field('Exercise', 'exercise_id', {
    values: [['', 'Choose an exercise'], ...catalog.map(exercise => [exercise.id, exercise.name])],
    value: selected ?? '', required: true,
  });
}

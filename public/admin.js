import { equipmentLabel, equipmentNames, requiredEquipment } from './equipment.js';
import { timedExercise } from './exercise-preferences.js';
import { actions, button, calendarDate, createFitnessChart, empty, field, form, grid, h, heading, panel, pill, stack, submit } from './ui.js';

const count = new Intl.NumberFormat('en');
const levels = ['beginner', 'intermediate', 'advanced'];
const exerciseName = item => item.name + (item.archived ? ' (Archived)' : '');

export function adminPage(context) {
  const sections = [['Activity', adminActivity], ['Exercise Catalog', adminCatalog], ['AI Models', adminModels],
    ['Knowledge', adminKnowledge], ['Exercise Requests', context => adminCatalog(context, true)]];
  const content = h('section', { id: 'admin-content', role: 'tabpanel', tabindex: 0 });
  const controls = sections.map(([label], index) => h('button', {
    id: 'admin-tab-' + index, type: 'button', role: 'tab', 'aria-controls': content.id,
    onclick: () => select(index),
    onkeydown: event => {
      const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      const target = direction ? (index + direction + sections.length) % sections.length
        : { Home: 0, End: sections.length - 1 }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      select(target);
      controls[target].focus();
    },
  }, label));
  let active;
  function select(index) {
    if (index === active) return;
    active = index;
    context.memory.cleanup?.();
    delete context.memory.cleanup;
    for (const [position, control] of controls.entries()) {
      const selected = position === index;
      control.className = selected ? 'btn btn-accent' : 'btn btn-outline-light';
      control.setAttribute('aria-selected', String(selected));
      control.tabIndex = selected ? 0 : -1;
    }
    content.setAttribute('aria-labelledby', controls[index].id);
    content.replaceChildren(sections[index][1](context));
  }
  select(0);
  return stack(heading('Admin'), h('div', { class: 'actions', role: 'tablist', 'aria-label': 'Admin sections' }, controls), content);
}

function adminKnowledge(context) {
  const output = h('div', { class: 'stack', 'aria-live': 'polite' });
  const status = h('p', { role: 'status' });
  const toolbar = actions();
  async function run(path, method = 'POST', data) {
    try {
      const response = await context.request('/admin/ai/knowledge/' + path, method, data);
      status.textContent = path === 'index' ? count.format(response.indexed) + ' indexed. ' +
        count.format(response.remaining) + ' remaining.' : path === 'review' ? 'Review saved.' :
        typeof response.updated === 'boolean' ? (response.updated ? 'Entry updated and ready for review.' : 'No content changed.') :
        count.format(response.staged) + ' chunks staged for review.';
      await load();
    } catch (error) {
      status.textContent = error.message;
    }
  }
  async function load() {
    try {
      const { rows, bundled, model, retrieval, gaps } = await context.request('/admin/ai/knowledge');
      if (!output.isConnected) return;
      toolbar.replaceChildren(button('Stage bundled knowledge', () => run('stage'), 'accent'),
        button('Index approved chunks', () => run('index')));
      output.replaceChildren(empty(bundled + ' bundled chunks available for local retrieval.'),
        panel(h('h2', {}, 'Retrieval since server startup'),
          empty(retrieval.lookups + ' lookups · ' + retrieval.grounded + ' grounded responses · ' +
            retrieval.insufficient + ' without evidence · ' + retrieval.vectorFailures + ' vector failures')),
        gaps?.length && panel(h('h2', {}, 'Recent knowledge gaps'), h('ul', {}, gaps.slice(0, 10).map(gap =>
          h('li', {}, new Date(gap.at).toLocaleString() + ' · ' + gap.intent + ' · ' + gap.reason +
            ' · ' + gap.evidenceCount + ' chunks')))),
        rows.length ? stack(rows.map(row => panel(
          h('h3', {}, row.source.title),
          actions(pill(row.topic), pill(!row.approved ? 'Not approved' :
            model && model === row.embedding_model ? 'Indexed' : 'Awaiting indexing')),
          h('p', {}, row.body), empty(row.source.url + ' · Reviewed ' + row.reviewed),
          button(row.approved ? 'Revoke approval' : 'Approve', () => run('review', 'PUT', {
            id: row.id, approved: !row.approved,
          })),
        ))) : empty('No chunks staged for review.'));
    } catch {
      if (output.isConnected) output.replaceChildren(panel(
        empty('Knowledge index is unavailable. Verify that migration 12 is applied.'), button('Retry', load)));
    }
  }
  const input = h('textarea', { class: 'form-control', rows: 4, required: true, maxlength: 45000 });
  const replace = h('input', { type: 'checkbox', class: 'form-check-input' });
  const importer = h('details', {}, h('summary', {}, 'Import prepared entries'),
    h('form', { onsubmit: async event => {
      event.preventDefault();
      let entries;
      try { entries = JSON.parse(input.value); } catch {
        status.textContent = 'Enter a valid JSON array.';
        return;
      }
      await run('import', 'POST', { entries, replace: replace.checked });
    } }, h('label', { class: 'form-label w-100' }, 'Prepared knowledge JSON', input),
    h('label', { class: 'form-label d-block' }, replace, ' Update one existing chunk'), submit('Stage entries')));
  queueMicrotask(load);
  return stack(heading('Knowledge'), toolbar, importer, status, output);
}

function adminModels(context) {
  const output = h('section', { class: 'stack', 'aria-live': 'polite' });
  async function load() {
    output.replaceChildren(empty('Loading model status…'));
    try {
      const data = await context.request('/admin/ai');
      if (!output.isConnected) return;
      if (data.state !== 'active') {
        output.replaceChildren(panel(h('h2', {}, 'Local model unavailable'),
          empty('Workout recommendations use the rule-based engine.')));
        return;
      }
      const percent = value => Number.isFinite(value) ? (100 * value).toFixed(1) + '%' : 'Unavailable';
      const sample = (size, label) => Number.isInteger(size) ? ' · ' + count.format(size) + ' ' + label : '';
      output.replaceChildren(
        panel(h('h2', {}, 'Active release'), actions(pill(data.version), pill('Local inference')),
          empty('Model releases require offline evaluation and manual deployment.'),
          h('details', {}, h('summary', {}, 'Release integrity'),
            h('div', { class: 'text-break muted' }, 'SHA-256 ' + data.model_sha256))),
        panel(h('h2', {}, 'Model components'),
          h('dl', {},
            h('dt', {}, 'Intent classification'), h('dd', {}, 'Logistic regression with TF-IDF text features'),
            h('dt', {}, 'Knowledge retrieval'), h('dd', {}, 'TF-IDF cosine similarity over approved answers'),
            h('dt', {}, 'Workout ranking'), h('dd', {}, 'Random forest scores compatible workout plans'))),
        grid(Object.entries(data.counts).map(([name, value]) =>
          panel(h('h3', {}, name[0].toUpperCase() + name.slice(1) + ' records'), h('div', { class: 'stat' }, count.format(value))))),
        panel(h('h2', {}, 'Held-out evaluation'),
          empty('Intent accuracy · ' + percent(data.chat.accuracy) + sample(data.chat.split_sizes?.test, 'test prompts')),
          empty('Intent macro F1 · ' + percent(data.chat.macro_f1)),
          empty('Knowledge retrieval accuracy · ' + percent(data.chat.retrieval_accuracy) +
            sample(data.chat.retrieval_test_size, 'test queries')),
          empty('Workout precision@3 · ' + percent(data.workout.ranking.precision_at_3) +
            sample(data.workout.split_sizes?.test, 'test candidates')),
          empty('Workout ranking uses synthetic suitability labels. These scores come from offline tests.')));
    } catch (error) {
      if (output.isConnected) output.replaceChildren(panel(empty(error.message), button('Retry', load)));
    }
  }
  queueMicrotask(load);
  return output;
}

function adminActivity(context) {
  const output = h('div', { class: 'stack', 'aria-live': 'polite' });
  const charts = [];
  const destroy = () => charts.splice(0).forEach(chart => chart.destroy());
  context.memory.cleanup = destroy;
  let revision = 0;
  const days = field('Reporting period', 'days', { values: [['7', 'Past 7 days'], ['30', 'Past 30 days'], ['90', 'Past 90 days']],
    value: context.memory.adminDays ?? '7', onchange: event => {
      context.memory.adminDays = event.target.value;
      void load();
    } });

  function ranking(title, items, selectMuscle) {
    if (!items.length) return panel(h('h2', {}, title), empty('No logged sets in this category.'));
    const top = items.slice(0, 8);
    const canvas = h('canvas', { role: 'img', 'aria-label': title + ' by set count' });
    queueMicrotask(() => {
      if (!canvas.isConnected) return;
      const chart = createFitnessChart(canvas, 'Logged sets', top.map(exerciseName), top.map(item => item.sets));
      if (chart) charts.push(chart);
    });
    return panel(h('h2', {}, title), h('div', { class: 'chart' }, canvas),
      h('ol', { class: 'admin-ranking' }, items.map(item => {
        const label = exerciseName(item);
        return h('li', {}, selectMuscle ? button(label, () => selectMuscle(item)) : h('span', {}, label),
          h('strong', {}, count.format(item.sets) + ' sets'));
      })));
  }

  async function load() {
    const ticket = ++revision;
    destroy();
    output.replaceChildren(empty('Loading activity…'));
    try {
      const report = await context.request('/admin/activity?days=' + (context.memory.adminDays ?? '7'));
      if (ticket !== revision || !output.isConnected) return;
      const drilldown = h('section', { class: 'panel stack', 'aria-live': 'polite' });
      const title = h('h2', { tabindex: -1 });
      function showMuscle(muscle, focus = false) {
        title.textContent = muscle.name + ' exercises';
        drilldown.replaceChildren(title, h('ol', { class: 'admin-ranking' }, muscle.exercises.map(item =>
          h('li', {}, h('span', {}, exerciseName(item)), h('strong', {}, count.format(item.sets) + ' sets')))));
        if (focus) title.focus();
      }
      if (report.muscles.length) showMuscle(report.muscles[0]);
      output.replaceChildren(
        h('p', { class: 'muted mb-0' }, calendarDate(report.startDate) + ' – ' + calendarDate(report.endDate) + ' · Asia/Manila'),
        grid([['Member accounts', report.memberAccounts], ['Members who trained', report.activeMembers],
          ['Completed workouts', report.completedWorkouts], ['Logged sets', report.loggedSets]]
          .map(([label, value]) => panel(h('h2', {}, label), h('div', { class: 'stat' }, count.format(value))))),
        report.completedWorkouts ? stack(
          empty('Members who trained completed at least one workout in this period. Each set counts once for every primary muscle it trains, so muscle totals can exceed logged sets.'),
          grid(ranking('Most-trained body parts', report.muscles, muscle => showMuscle(muscle, true)),
            ranking('Most-logged exercises', report.exercises)),
          report.muscles.length > 0 && drilldown,
        ) : panel(empty('No member workouts were completed in this period.')),
      );
    } catch (error) {
      if (ticket === revision && output.isConnected) {
        output.replaceChildren(panel(empty(error.message), actions(button('Retry', load))));
      }
    }
  }
  queueMicrotask(load);
  return stack(days, output);
}

function adminCatalog(context, reviewRequests = false) {
  const editor = h('div');
  const list = h('div', { class: 'stack', 'aria-live': 'polite' });
  const toolbar = actions();
  const filters = grid(field('Search exercises', 'search', { type: 'search' }),
    field('Status', 'status', { values: [['', 'All statuses'], ['active', 'Active'], ['archived', 'Archived']] }),
    field('Difficulty', 'difficulty', { values: [['', 'All levels'], ...levels] }),
    field('Equipment', 'equipment', { values: [['', 'All equipment'], ...equipmentNames] }));
  let data;
  const value = name => filters.querySelector('[name=' + name + ']').value;

  async function load() {
    toolbar.replaceChildren();
    list.replaceChildren(empty('Loading the exercise catalog…'));
    try {
      const response = await context.request(reviewRequests ? '/admin/exercise-requests' : '/admin/catalog');
      if (!list.isConnected) return;
      data = response;
      if (!reviewRequests) toolbar.replaceChildren(button('Add exercise', () => edit(), 'accent'));
      draw();
    } catch (error) {
      data = null;
      if (list.isConnected) list.replaceChildren(panel(empty(error.message), actions(button('Retry', load))));
    }
  }

  function edit(exercise, request) {
    if (request?.status !== undefined && request.status !== 'pending') return;
    const id = exercise?.id ?? crypto.randomUUID();
    const membership = new Map((exercise?.exercise_muscle_groups ?? [])
      .map(link => [link.muscle_groups?.slug, link.is_primary ? 'primary' : 'secondary']));
    const equipment = new Set(requiredEquipment(exercise?.equipment));
    const close = () => editor.replaceChildren();
    editor.replaceChildren(panel(h('h2', {}, request ? 'Review ' + request.name : exercise ? 'Edit exercise' : 'Add exercise'),
      form(async fields => {
        const primary = data.muscles.filter(group => fields.get('muscle-' + group.id) === 'primary').map(group => group.id);
        const secondary = data.muscles.filter(group => fields.get('muscle-' + group.id) === 'secondary').map(group => group.id);
        const equipmentIds = fields.getAll('equipment');
        const values = {
          editing: Boolean(exercise), name: fields.get('name'), instructions: fields.get('instructions'),
          difficulty: fields.get('difficulty'), exercise_type: fields.get('exercise_type'),
          equipment: equipmentIds.length ? equipmentIds : ['none'], primary, secondary,
        };
        if (request) {
          await context.request('/admin/exercise-requests/' + request.id, 'PUT', {
            ...values, status: 'approved', remarks: fields.get('remarks'),
          });
        } else await context.request('/admin/catalog/' + id, 'PUT', values);
        if (!list.isConnected) return;
        close();
        context.notify(request ? 'Request approved and published.' : 'Exercise saved.');
        await load();
      },
      grid(field('Name', 'name', { value: exercise?.name, maxlength: 100, required: true }),
        field('Difficulty', 'difficulty', { values: levels, value: exercise?.difficulty }),
        field('Exercise type', 'exercise_type', { values: [['repetitions', 'Repetitions'], ['timed', 'Timed']],
          value: exercise && timedExercise(exercise) ? 'timed' : 'repetitions' })),
      field('Instructions', 'instructions', { value: exercise?.instructions, multiline: true, maxlength: 2000, required: true }),
      h('fieldset', { class: 'equipment-group' },
        h('legend', { class: 'fs-6' }, 'Equipment'),
        empty('Leave all equipment unchecked for a bodyweight exercise.'),
        h('div', { class: 'admin-equipment equipment-list' }, [...equipmentNames].filter(([key]) => key !== 'none').map(([key, label]) =>
          h('label', { class: 'checkbox' }, h('input', { type: 'checkbox', name: 'equipment', value: key, checked: equipment.has(key) }), label)))),
      h('fieldset', { class: 'equipment-group' }, h('legend', { class: 'fs-6' }, 'Muscle groups'),
        empty('Choose at least one primary muscle.'),
        grid(data.muscles.map(group => field(group.name, 'muscle-' + group.id,
          { values: [['', 'None'], ['primary', 'Primary'], ['secondary', 'Secondary']], value: membership.get(group.slug) })))),
      request && field('Administrator remarks', 'remarks', { maxlength: 1000, multiline: true }),
      request && empty('Verify the exercise name, instructions, safety, equipment, and muscles before publishing.'),
      actions(submit(request ? 'Approve and publish' : 'Save exercise'), button('Cancel', close)))));
    editor.querySelector('[name=name]').focus();
  }

  async function archive(exercise, control) {
    const archive = !exercise.archived_at;
    control.disabled = true;
    try {
      await context.request('/admin/catalog/' + exercise.id + '/archive', 'PUT', { archive });
      if (!list.isConnected) return;
      editor.replaceChildren();
      context.notify(archive ? 'Exercise archived.' : 'Exercise restored.');
      await load();
    } catch (error) {
      if (list.isConnected) context.notify(error.message, true);
      control.disabled = false;
    }
  }

  function draw() {
    if (!data) return;
    if (reviewRequests) {
      list.replaceChildren(...(data.requests.length ? data.requests.map(request => panel(
        h('h2', {}, request.name), pill(request.status),
        empty(request.requester_name + ' · ' + new Date(request.requested_at).toLocaleDateString()),
        h('p', {}, request.description), h('p', {}, 'Reason for request · ' + request.reason),
        request.equipment && empty('Equipment · ' + request.equipment),
        request.reference && empty('Reference · ' + request.reference),
        request.remarks && empty('Administrator remarks · ' + request.remarks),
        request.reviewed_at && empty('Reviewed · ' + new Date(request.reviewed_at).toLocaleDateString()),
        request.status === 'pending' && actions(
          button('Accept', () => edit({ name: request.name, instructions: request.description }, request), 'accent'),
          button('Reject request', () => editor.replaceChildren(panel(h('h2', {}, 'Reject ' + request.name),
            form(async fields => {
              await context.request('/admin/exercise-requests/' + request.id, 'PUT',
                { status: 'rejected', remarks: fields.get('remarks') });
              editor.replaceChildren();
              context.notify('Request rejected.');
              await load();
            }, field('Administrator remarks', 'remarks', { maxlength: 1000, multiline: true, required: true }),
            submit('Reject request')))))),
      )) : [empty('No exercise requests.')]));
      return;
    }
    const search = value('search').trim().toLowerCase();
    const status = value('status');
    const difficulty = value('difficulty');
    const equipment = value('equipment');
    const matches = data.catalog.filter(exercise => {
      const groups = exercise.exercise_muscle_groups.map(link => link.muscle_groups?.name);
      return [exercise.name, equipmentLabel(exercise.equipment), ...groups].join(' ').toLowerCase().includes(search) &&
        (!status || Boolean(exercise.archived_at) === (status === 'archived')) &&
        (!difficulty || exercise.difficulty === difficulty) &&
        (!equipment || requiredEquipment(exercise.equipment).includes(equipment));
    });
    list.replaceChildren(empty(count.format(matches.length) + ' exercises'),
      matches.length ? grid(matches.map(exercise => panel(
        h('h2', {}, exercise.name),
        actions(pill(exercise.archived_at ? 'Archived' : 'Active'), pill(exercise.difficulty), pill(equipmentLabel(exercise.equipment)),
          pill(timedExercise(exercise) ? 'Timed' : 'Repetitions')),
        ...[true, false].map(primary => {
          const groups = exercise.exercise_muscle_groups.filter(link => link.is_primary === primary)
            .map(link => link.muscle_groups?.name).filter(Boolean);
          return groups.length > 0 && empty((primary ? 'Primary · ' : 'Secondary · ') + groups.join(', '));
        }),
        h('p', { class: 'mb-0' }, exercise.instructions),
        actions(button('Edit', () => edit(exercise)),
          button(exercise.archived_at ? 'Restore' : 'Archive', event => archive(exercise, event.currentTarget))),
      ))) : empty('No exercises match these filters.'));
  }
  filters.addEventListener('input', draw);
  queueMicrotask(load);
  return stack(!reviewRequests && filters, toolbar, editor, list);
}

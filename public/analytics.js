const dayKey = date => {
  const local = new Date(date);
  return new Date(local.getTime() - local.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
function moveDay(date, count) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

export function reportingBounds(period, start, end, now = new Date()) {
  if (period === 'all') return { start: null, end: null, label: 'All recorded dates' };
  if (period === 'custom') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
      throw new Error('Choose a valid start and end date.');
    }
    return { start: new Date(start + 'T00:00'), end: moveDay(new Date(end + 'T00:00'), 1), label: start + ' to ' + end };
  }
  const days = ['7', '30', '90'].includes(period) ? Number(period) : 30;
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return { start: moveDay(midnight, 1 - days), end: moveDay(midnight, 1), label: 'Past ' + days + ' days' };
}

export function trackedGoals(data, now = Date.now()) {
  return data.goals.map(goal => {
    if (!goal.tracking_type || goal.tracking_type === 'manual' || goal.status === 'cancelled') return goal;
    const started = Date.parse(goal.created_at);
    const sinceStart = time => Date.parse(time) >= started && Date.parse(time) <= now;
    const sessions = data.sessions.filter(session => sinceStart(session.completed_at));
    const current = goal.tracking_type === 'workouts' ? sessions.length
      : goal.tracking_type === 'training_minutes'
        ? sessions.reduce((total, session) => total + (Date.parse(session.completed_at) - Date.parse(session.started_at)) / 60000, 0)
        : data.progress.filter(record => sinceStart(record.measured_at)).length;
    const complete = current >= goal.target_value;
    return { ...goal, current_value: Math.floor(current), status: complete ? 'completed' : 'active',
      progress_percent: Math.min(100, Math.floor(current / goal.target_value * 10000) / 100) };
  });
}

export function summarize(data, bounds) {
  const within = time => {
    const value = Date.parse(time);
    return Number.isFinite(value) && (!bounds.start || value >= bounds.start.getTime()) &&
      (!bounds.end || value < bounds.end.getTime());
  };
  const sessions = data.sessions.filter(session => within(session.completed_at))
    .sort((a, b) => Date.parse(a.completed_at) - Date.parse(b.completed_at));
  const measurements = data.progress.filter(record => within(record.measured_at))
    .sort((a, b) => Date.parse(a.measured_at) - Date.parse(b.measured_at));
  const catalog = new Map(data.catalog.map(exercise => [exercise.id, exercise]));
  const daily = new Map();
  const muscles = new Map();
  const performance = new Map();
  let totalMinutes = 0;

  for (const session of sessions) {
    const duration = (Date.parse(session.completed_at) - Date.parse(session.started_at)) / 60000;
    const day = dayKey(session.completed_at);
    const summary = daily.get(day) ?? { sessions: 0, minutes: 0 };
    summary.sessions += 1;
    summary.minutes += duration;
    totalMinutes += duration;
    daily.set(day, summary);
    for (const entry of session.workout_entries) {
      const exercise = catalog.get(entry.exercise_id);
      if (!exercise) continue;
      const primary = exercise.exercise_muscle_groups.filter(link => link.is_primary && link.muscle_groups);
      for (const { muscle_groups: muscle } of primary) {
        muscles.set(muscle.name, (muscles.get(muscle.name) ?? 0) + 1);
      }
      const values = performance.get(exercise.id) ?? new Map();
      const previous = values.get(day) ?? {};
      const peak = (field, next) => next == null ? previous[field] : Math.max(previous[field] ?? 0, Number(next));
      values.set(day, {
        load: peak('load', entry.weight_kg), reps: peak('reps', entry.repetitions), seconds: peak('seconds', entry.duration_seconds),
      });
      performance.set(exercise.id, values);
    }
  }

  const calendar = new Map();
  if (bounds.start && bounds.end && (bounds.end - bounds.start) / 86400000 < 370) {
    for (let day = new Date(bounds.start); day < bounds.end; day = moveDay(day, 1)) {
      const key = dayKey(day);
      calendar.set(key, daily.get(key) ?? { sessions: 0, minutes: 0 });
    }
  } else {
    for (const [key, value] of daily) calendar.set(key, value);
  }

  const goals = trackedGoals(data);
  return { sessions, measurements, daily: calendar, muscles, performance,
    activeDays: daily.size, minutes: Math.round(totalMinutes),
    goals, completedGoals: goals.filter(goal => goal.status === 'completed').length };
}

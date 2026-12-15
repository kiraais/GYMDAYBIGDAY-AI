import { equipmentId, equipmentNames } from '../public/equipment.js';
import { injuryTags } from '../public/exercise-preferences.js';

export const objectives = ['Weight Management', 'Muscle Building', 'Strength Improvement', 'General Fitness', 'Endurance Improvement'];
export const levels = ['beginner', 'intermediate', 'advanced'];
export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function requireInput(condition, message) {
  if (!condition) throw new InputError(message);
}
export function text(value, label, max, optional = false) {
  if (optional && (value == null || value === '')) return null;
  requireInput(typeof value === 'string' && value.trim() && value.trim().length <= max, 'Enter a valid ' + label + '.');
  return value.trim();
}
export function number(value, label, min, max, integer = false, optional = false) {
  if (optional && (value == null || value === '')) return null;
  requireInput(typeof value === 'number' && Number.isFinite(value) && value >= min &&
    value <= max && (!integer || Number.isInteger(value)), 'Enter a valid ' + label + '.');
  return value;
}
export function choice(value, label, options) {
  requireInput(options.includes(value), 'Choose a valid ' + label + '.');
  return value;
}
export function uuid(value) {
  requireInput(typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value), 'Invalid record identifier.');
  return value;
}
export function date(value) {
  requireInput(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value, 'Enter a valid date.');
  return value;
}
export function timestamp(value) {
  requireInput(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value, 'Enter a valid date and time.');
  return value;
}
export function profile(body) {
  const preferences = body.workout_preferences ?? {};
  const injuries = preferences.injuries ?? [];
  requireInput(Array.isArray(injuries) && injuries.length <= injuryTags.length &&
    injuries.every(area => injuryTags.includes(area)), 'Choose valid physical limitations.');
  requireInput(Array.isArray(preferences.equipment) && preferences.equipment.every(value => equipmentNames.has(equipmentId(value))), 'Choose valid equipment.');
  return {
    display_name: text(body.display_name, 'display name', 80),
    age_years: number(body.age_years, 'adult age', 18, 120, true),
    height_cm: number(body.height_cm, 'height in centimeters', 30, 300),
    weight_kg: number(body.weight_kg, 'weight in kilograms', 2, 750),
    ...(Object.hasOwn(body, 'gender') ? {
      gender: body.gender === null ? null : choice(body.gender, 'gender', ['male', 'female', 'prefer-not-to-disclose']),
    } : {}),
    experience_level: choice(body.experience_level, 'experience level', levels),
    ...(Object.hasOwn(body, 'training_constraints') ? {
      training_constraints: text(body.training_constraints?.trim?.() ?? body.training_constraints, 'training constraints', 1000, true),
    } : {}),
    workout_preferences: {
      injuries: [...new Set(injuries)],
      injury_note: text(preferences.injury_note?.trim?.() ?? preferences.injury_note, 'injury note', 240, true),
      objective: choice(preferences.objective, 'objective', objectives),
      equipment: [...new Set(['none', ...preferences.equipment.map(equipmentId)])],
      frequency: number(preferences.frequency, 'workouts per week', 1, 7, true),
      minutes: number(preferences.minutes, 'workout duration', 5, 120, true),
    },
  };
}
export function workout(body, kind, id, editing) {
  const schedule = kind === 'schedule';
  const incomplete = !schedule && body.incomplete === true;
  requireInput(!incomplete || body.completed_at == null, 'An incomplete workout cannot have a completion time.');
  requireInput(Array.isArray(body.items) && body.items.length >= (incomplete ? 0 : 1) && body.items.length <= 80,
    incomplete ? 'Enter up to 80 sets.' : 'Enter 1 to 80 exercises or sets.');
  const params = {
    kind, record_id: uuid(id), editing,
    title_text: text(body.title, 'workout title', 100),
    plan_date: schedule ? date(body.scheduled_date) : null,
    linked_schedule: !schedule && body.schedule_id ? uuid(body.schedule_id) : null,
    session_start: schedule ? null : timestamp(body.started_at),
    session_end: schedule || incomplete ? null : timestamp(body.completed_at),
    note_text: text(body.notes, 'notes', 1000, true),
    items: body.items.map(item => {
      requireInput(item && typeof item === 'object', 'Invalid exercise row.');
      const exercise_id = uuid(item.exercise_id);
      const reps = number(item[schedule ? 'target_reps' : 'repetitions'], 'repetitions', 1, 1000, true, true);
      const seconds = number(item[schedule ? 'target_seconds' : 'duration_seconds'], 'duration', 1, 86400, true, true);
      requireInput(incomplete || reps !== null || seconds !== null, 'Enter repetitions or duration for every exercise row.');
      const rest_seconds = number(item.rest_seconds, 'rest time', 0, 3600, true, true);
      if (schedule) return { exercise_id, rest_seconds, target_reps: reps, target_seconds: seconds,
        target_sets: number(item.target_sets, 'sets', 1, 20, true) };
      const weight = number(item.weight_kg, 'load', 0, 750, false, true);
      requireInput(weight === null || /^\d+(\.\d{1,2})?$/.test(String(weight)), 'Use no more than two decimal places for load.');
      return { exercise_id, rest_seconds, repetitions: reps, duration_seconds: seconds, weight_kg: weight,
        notes: text(item.notes, 'set notes', 500, true) };
    }),
  };
  requireInput(schedule || incomplete || params.session_start <= params.session_end, 'Completion must be at or after the start time.');
  if (schedule) {
    const sets = params.items.reduce((total, item) => total + item.target_sets, 0);
    requireInput(sets <= 80, 'A schedule can contain up to 80 total sets.');
  }
  return params;
}
export function goal(body) {
  const tracking_type = choice(body.tracking_type ?? 'manual', 'goal tracking type',
    ['manual', 'workouts', 'training_minutes', 'measurements']);
  const manual = tracking_type === 'manual';
  const status = choice(body.status, 'goal status', manual ? ['active', 'completed', 'cancelled'] : ['active', 'cancelled']);
  const progress = manual ? number(body.progress_percent, 'goal progress percentage', 0, 100) : 0;
  requireInput(status !== 'completed' || progress === 100, 'Completed goals require 100% progress.');
  return { title: text(body.title, 'goal title', 100), description: text(body.description, 'description', 500, true),
    status, progress_percent: progress, target_date: body.target_date ? date(body.target_date) : null,
    tracking_type, target_value: manual ? null : number(body.target_value, 'goal target', 1, 100000, true) };
}
export function measurement(body) {
  const metrics = {
    weight_kg: number(body.weight_kg, 'weight', 2, 750, false, true),
    waist_cm: number(body.waist_cm, 'waist size', 20, 350, false, true),
    body_fat_percent: number(body.body_fat_percent, 'body fat', 0.01, 75, false, true),
  };
  requireInput(Object.values(metrics).some(value => value !== null), 'Enter at least one measurement.');
  return { ...metrics, measured_at: timestamp(body.measured_at) };
}

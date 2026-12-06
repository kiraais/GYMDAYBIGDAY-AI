import { h, button, actions, checkbox, empty, field, form, grid, heading, numeric, panel, submit } from './ui.js';
import { catalogPage, recommendationPage, assistantPage, overviewPage } from './pages.js';
import { workoutPage } from './workouts.js';
import { progressPage } from './progress.js';

const view = document.querySelector('#view');
const navigation = document.querySelector('#navigation');
const logout = document.querySelector('#logout');
const notice = document.querySelector('#notice');
let client;
let session;
let account;
let mode = 'login';
let recovery = false;
let passwordChanged = false;
let route = 'overview';
let revision = 0;
let workspace = null;
const memory = {};
const resetLink = new URL('/', location.origin);
resetLink.searchParams.set('reset', '1');
const startingReset = new URL(location.href).searchParams.has('reset');
const callbackError = new URLSearchParams(location.hash.slice(1)).has('error');

function notify(message, error = false) {
  notice.textContent = message || '';
  notice.hidden = !message;
  notice.classList.toggle('error', error);
}

async function request(path, method = 'GET', data, refreshed = false) {
  const current = session;
  if (!current) throw new Error('Sign in to continue.');
  const options = { method, headers: { Authorization: 'Bearer ' + current.access_token } };
  if (data !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(data);
  }
  const response = await fetch('/api' + path, options);
  if (response.status === 401 && !refreshed && session?.user.id === current.user.id) {
    const { data: refreshedData } = await client.auth.refreshSession();
    if (refreshedData.session?.user.id === current.user.id) {
      session = refreshedData.session;
      return request(path, method, data, true);
    }
    await client.auth.signOut({ scope: 'local' });
  }
  if (session?.user.id !== current.user.id) throw new Error('Your session changed. Please try again.');
  if (response.status === 204) return undefined;
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'The request failed.');
  return payload;
}

function authForm() {
  const labels = { login: 'Sign in', register: 'Create account', recovery: 'Request reset link', reset: 'Set new password' };
  const selected = mode;
  const email = selected !== 'reset' && field('Email address', 'email', { type: 'email', required: true, autocomplete: 'email', maxlength: 254 });
  const password = selected !== 'recovery' && field(selected === 'reset' ? 'New password' : 'Password', 'password', {
    type: 'password', required: true, autocomplete: selected === 'login' ? 'current-password' : 'new-password',
    minlength: selected === 'login' ? 1 : 8, maxlength: 72,
  });
  const authenticate = async fields => {
    const address = fields.get('email');
    const secret = fields.get('password');
    if (selected === 'reset') {
      if (!recovery || !session) throw new Error('Request a new reset link.');
      const { error } = await client.auth.updateUser({ password: secret });
      if (error) throw new Error('Password could not be updated. Request a fresh link and try again.');
      recovery = false;
      passwordChanged = true;
      history.replaceState(null, '', '/');
      await client.auth.signOut({ scope: 'local' });
      return;
    }
    if (selected === 'recovery') {
      const { error } = await client.auth.resetPasswordForEmail(address, { redirectTo: resetLink.href });
      if (error) throw new Error('Could not request a reset link. Try again later.');
      notify('If this email has an account, a reset link will be sent.');
      return;
    }
    if (selected === 'register') {
      const { data, error } = await client.auth.signUp({ email: address, password: secret,
        options: { emailRedirectTo: location.origin + '/' } });
      if (error) throw new Error('Registration failed. Check your email, password, and project registration settings.');
      if (!data.session) {
        changeMode('login');
        notify('Check your email for a confirmation link, then sign in.');
      }
      return;
    }
    const { error } = await client.auth.signInWithPassword({ email: address, password: secret });
    if (error) throw new Error('Sign-in failed. Check your credentials and confirm your email if required.');
  };
  return h('div', { class: 'grid auth-layout' },
    h('section', { class: 'hero auth-intro' }, heading('Build your next workout.',
      'Plan sessions, log your training, and track your fitness progress in one place.')),
    panel(h('h2', {}, labels[selected]), form(authenticate, email, password, actions(submit(labels[selected]))),
      selected !== 'reset' && actions(
        selected !== 'login' && button('Sign in', () => changeMode('login')),
        selected !== 'register' && button('Create account', () => changeMode('register')),
        selected !== 'recovery' && button('Forgot password', () => changeMode('recovery')),
      )));
}

function changeMode(value) {
  mode = value;
  notify('');
  view.replaceChildren(authForm());
}

function profilePage() {
  const current = account ?? {};
  const preferences = current.workout_preferences ?? {};
  return h('div', { class: 'stack' },
    heading(current.display_name ? 'Fitness profile' : 'Set up your fitness profile',
      'Choose the objective, equipment, and schedule that fit your training.'),
    panel(form(async fields => {
      const minutes = numeric(fields, 'session_hours') * 60 + numeric(fields, 'session_minutes');
      if (!Number.isInteger(minutes) || minutes < 5 || minutes > 120) {
        throw new Error('Choose a preferred session between 5 minutes and 2 hours.');
      }
      account = await request('/profile', 'PUT', {
        display_name: fields.get('display_name'), age_years: numeric(fields, 'age_years'),
        height_cm: numeric(fields, 'height_cm'), weight_kg: numeric(fields, 'weight_kg'),
        experience_level: fields.get('experience_level'),
        workout_preferences: { objective: fields.get('objective'), equipment: fields.has('dumbbell') ? ['dumbbell'] : [],
          frequency: numeric(fields, 'frequency'), minutes },
      });
      await open('overview', true, 'Profile saved.');
    }, grid(
      field('Display name', 'display_name', { value: current.display_name, required: true, maxlength: 80 }),
      field('Age (18+)', 'age_years', { type: 'number', value: current.age_years, min: 18, max: 120, required: true }),
      field('Height (cm)', 'height_cm', { type: 'number', value: current.height_cm, min: 30, max: 300, step: '.01', required: true }),
      field('Weight (kg)', 'weight_kg', { type: 'number', value: current.weight_kg, min: 2, max: 750, step: '.01', required: true }),
      field('Experience', 'experience_level', { values: [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']], value: current.experience_level }),
      field('Fitness objective', 'objective', { values: ['General Fitness', 'Weight Management', 'Muscle Building', 'Strength Improvement', 'Endurance Improvement'], value: preferences.objective }),
      field('Workouts per week', 'frequency', { type: 'number', value: preferences.frequency, min: 1, max: 7, required: true }),
    ), h('fieldset', { 'aria-describedby': 'session-duration-help' },
      h('legend', { class: 'fs-6' }, 'Preferred session duration'),
      grid(
        field('Hours', 'session_hours', { type: 'number', value: Math.floor((preferences.minutes ?? 0) / 60), min: 0, max: 2, required: true }),
        field('Minutes', 'session_minutes', { type: 'number', value: (preferences.minutes ?? 0) % 60, min: 0, max: 59, required: true }),
      ),
      h('p', { id: 'session-duration-help', class: 'muted mb-0 mt-2' }, 'Choose a total between 5 minutes and 2 hours.'),
    ), h('fieldset', {}, h('legend', { class: 'fs-6' }, 'Available equipment'),
      checkbox('Dumbbells', 'dumbbell', preferences.equipment?.includes('dumbbell')),
      empty('Bodyweight exercises are always available.')),
    actions(submit('Save profile')))));
}

function completeProfile() {
  const preferences = account?.workout_preferences;
  return Boolean(account?.display_name && account.age_years >= 18 && account.height_cm &&
    account.weight_kg && preferences?.objective && Array.isArray(preferences.equipment) &&
    preferences.frequency && preferences.minutes);
}

const pages = {
  overview: overviewPage, recommendations: recommendationPage, catalog: catalogPage,
  schedule: context => workoutPage(context, 'schedule'),
  workouts: context => workoutPage(context, 'session'),
  progress: progressPage, assistant: assistantPage, profile: profilePage,
};

async function open(name = route, reload = false, message = '') {
  if (!session || recovery) return;
  route = completeProfile() ? name : 'profile';
  const version = ++revision;
  memory.cleanup?.();
  delete memory.cleanup;
  navigation.hidden = !completeProfile();
  for (const link of navigation.querySelectorAll('button')) {
    if (link.dataset.page === route) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  notify(message);
  if (route === 'profile') {
    view.replaceChildren(profilePage());
    return;
  }
  if (reload) workspace = null;
  if (!workspace) {
    view.replaceChildren(empty('Loading your fitness data…'));
    try {
      const data = await request('/fitness');
      if (version !== revision) return;
      workspace = data;
    } catch (error) {
      if (version === revision) view.replaceChildren(panel(empty(error.message), actions(button('Retry', () => open(route, true)))));
      return;
    }
  }
  view.replaceChildren();
  const context = { data: workspace, account, request, open, memory, notify,
    refresh: message => open(route, true, message) };
  view.append(pages[route](context));
}

let renderedUser;
async function onSession(event, next) {
  session = next;
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return;
  if (event === 'PASSWORD_RECOVERY') {
    recovery = true;
    navigation.hidden = true;
    logout.hidden = false;
    changeMode('reset');
    return;
  }
  if (session?.user.id && renderedUser === session.user.id) return;
  if (session && recovery) return;
  const version = ++revision;
  renderedUser = session?.user.id;
  account = null;
  workspace = null;
  memory.cleanup?.();
  for (const key of Object.keys(memory)) delete memory[key];
  navigation.hidden = true;
  logout.hidden = !session;
  if (!session) {
    recovery = false;
    route = 'overview';
    changeMode('login');
    if (passwordChanged) {
      passwordChanged = false;
      notify('Password changed. Sign in with your new password.');
    } else if (callbackError || startingReset) notify('If your email link has expired, request a new link.', true);
    return;
  }

  view.replaceChildren(empty('Loading your profile…'));
  const loadProfile = async () => {
    try {
      const value = await request('/profile');
      if (version !== revision || !session || recovery) return;
      account = value;
      await open('overview');
    } catch (error) {
      if (version === revision) view.replaceChildren(panel(empty(error.message), actions(button('Retry', loadProfile))));
    }
  };
  await loadProfile();
}

navigation.addEventListener('click', event => {
  const name = event.target.closest('[data-page]')?.dataset.page;
  if (name) {
    open(name);
    document.querySelector('#main').focus();
  }
});
logout.addEventListener('click', async () => {
  logout.disabled = true;
  try {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) notify('Unable to sign out. Try again.', true);
  } finally {
    logout.disabled = false;
  }
});

try {
  const response = await fetch('/api/config');
  const config = await response.json();
  if (!response.ok) throw new Error(config.error);
  client = window.supabase.createClient(config.url, config.publishableKey);
  client.auth.onAuthStateChange((event, value) => setTimeout(() => onSession(event, value), 0));
} catch (error) {
  view.replaceChildren(heading('Service unavailable'), panel(empty(error.message || 'Unable to start the application.')));
}

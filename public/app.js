import { h, button, actions, equipmentPicker, empty, field, form, grid, heading, numeric, panel, submit } from './ui.js';
import { catalogPage, recommendationPage, assistantPanel, overviewPage } from './pages.js';
import { workoutPage } from './workouts.js';
import { progressPage } from './progress.js';
import { adminPage } from './admin.js';
import { injuryTags } from './exercise-preferences.js';
import { authLimitMessage } from './auth-errors.js';
import { missingProfileFields } from './profile-fields.js';

const view = document.querySelector('#view');
const navigation = document.querySelector('#navigation');
const logout = document.querySelector('#logout');
const notice = document.querySelector('#notice');
const identity = document.querySelector('#account-identity');
const shell = document.querySelector('#shell');
const navToggle = document.querySelector('#navigation-toggle');
function toggleSidebar(open) {
  shell.classList.toggle('without-rail', !open);
  navToggle.setAttribute('aria-expanded', String(open));
  const label = open ? 'Collapse navigation' : 'Expand navigation';
  navToggle.setAttribute('aria-label', label);
  navToggle.title = label;
}
navToggle.addEventListener('click', () => toggleSidebar(shell.classList.contains('without-rail')));
const assistant = document.querySelector('#assistant-panel');
const assistantToggle = document.querySelector('#assistant-toggle');

function toggleAssistant(open, focus = true) {
  assistant.hidden = !open;
  assistantToggle.setAttribute('aria-expanded', String(open));
  shell.classList.toggle('with-assistant', open);
  const log = open && assistant.querySelector('.chat-log');
  if (log) log.scrollTop = log.scrollHeight;
  if (focus) (open ? assistant.querySelector('textarea') : assistantToggle)?.focus();
}
assistantToggle.addEventListener('click', () => toggleAssistant(assistant.hidden));
assistant.addEventListener('keydown', event => {
  if (event.key === 'Escape') toggleAssistant(false);
});

function renderIdentity() {
  const name = account?.display_name?.trim();
  identity.hidden = !name;
  identity.replaceChildren();
  if (!name) return;
  const initials = name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  identity.append(h('span', { class: 'account-initials', 'aria-hidden': 'true' }, initials), h('span', {}, name));
}

let client;
let session;
let account;
let isAdmin = null;
let mode = 'login';
let recovery = false;
let passwordChanged = false;
let route = 'overview';
let revision = 0;
let workspace = null;
const memory = {};
const recoveryStorageKey = 'gymdaybigday:password-recovery';
const callback = new URLSearchParams(location.search);
const fragment = new URLSearchParams(location.hash.slice(1));
const recoveryToken = callback.get('type') === 'recovery' && callback.get('token_hash');
const startingReset = callback.has('reset') || Boolean(recoveryToken) || fragment.get('type') === 'recovery';
let awaitingRecovery = startingReset;
if (recoveryToken) history.replaceState(null, '', '/');
const callbackError = callback.has('error') || fragment.has('error');
const signupRedirect = () => location.origin + '/?verify=1';
let awaitingConfirmation = !startingReset && (callback.has('verify') || fragment.get('type') === 'signup');
let verificationAddress = '';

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
  const labels = { login: 'Sign in', register: 'Create account', verification: 'Resend verification email',
    recovery: 'Request reset link', reset: 'Set new password' };
  const selected = mode;
  const email = selected !== 'reset' && field('Email address', 'email', { type: 'email', required: true,
    autocomplete: 'email', maxlength: 254, value: ['verification', 'login'].includes(selected) ? verificationAddress : '' });
  const password = !['verification', 'recovery'].includes(selected) && field(selected === 'reset' ? 'New password' : 'Password', 'password', {
    type: 'password', required: true, autocomplete: selected === 'login' ? 'current-password' : 'new-password',
    minlength: selected === 'login' ? 1 : 8, maxlength: 72,
  });
  const confirmPassword = selected === 'reset' && field('Confirm new password', 'confirm_password', {
    type: 'password', required: true, autocomplete: 'new-password', minlength: 8, maxlength: 72,
  });
  const confirmation = selected === 'recovery' && h('div', { class: 'stack', role: 'status', hidden: true });
  const authenticate = async (fields, element) => {
    const address = fields.get('email')?.trim();
    const secret = fields.get('password');
    if (selected === 'reset') {
      if (!recovery || !session) throw new Error('Request a new reset link.');
      if (secret !== fields.get('confirm_password')) throw new Error('The new passwords do not match.');
      const { error } = await client.auth.updateUser({ password: secret });
      if (error) throw new Error(authLimitMessage(error) ?? (error.code === 'same_password' ? 'Choose a different password.' :
        error.code === 'weak_password' ? 'Choose a stronger password.' : 'Password could not be updated. Request a fresh link and try again.'));
      recovery = false;
      sessionStorage.removeItem(recoveryStorageKey);
      passwordChanged = true;
      history.replaceState(null, '', '/');
      await client.auth.signOut({ scope: 'local' });
      return;
    }
    if (selected === 'recovery') {
      confirmation.hidden = true;
      confirmation.replaceChildren();
      const response = await fetch('/api/forgot-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: address }),
      });
      const result = await response.json().catch(() => null);
      if (!element.isConnected) return;
      if (!response.ok || !result) throw new Error(result?.error || 'Recovery service unavailable. Please retry.');
      confirmation.hidden = false;
      if (!result.token) {
        confirmation.textContent = 'If an eligible account exists for this email address, a password reset link will be sent.';
        confirmation.append(h('p', { class: 'muted mb-0' },
          'Check spam if it does not arrive. Wait a minute before requesting another link.'));
        return;
      }
      const reset = button('Set new password', async () => {
        reset.disabled = true;
        try {
          const { error } = await client.auth.verifyOtp({ token_hash: result.token, type: 'recovery' });
          if (error) throw error;
        } catch (error) {
          confirmation.textContent = authLimitMessage(error) ?? 'Demo link unavailable or expired. Request a new link.';
        }
      }, 'accent');
      confirmation.append('Demo account only. No email was sent.', reset);
      return;
    }
    if (selected === 'verification') {
      const { error } = await client.auth.resend({ type: 'signup', email: address,
        options: { emailRedirectTo: signupRedirect() } });
      if (error && !['user_not_found', 'email_already_confirmed'].includes(error.code)) {
        throw new Error(authLimitMessage(error) ?? 'A verification email could not be sent right now. Check your address and try again later.');
      }
      verificationAddress = address;
      notify('If verification is pending, check your inbox and spam folder for the newest link.');
      return;
    }
    if (selected === 'register') {
      const { data, error } = await client.auth.signUp({ email: address, password: secret,
        options: { emailRedirectTo: signupRedirect() } });
      if (error) {
        if (['user_already_exists', 'email_exists'].includes(error.code)) {
          verificationAddress = address;
          changeMode('login');
          notify('Check your inbox if verification is pending. You can also sign in or request a password reset.');
          return;
        }
        const messages = new Map([
          ['email_address_not_authorized', 'This site cannot send a confirmation email to that address yet. Contact the site administrator.'],
          ['over_email_send_rate_limit', 'The confirmation email limit has been reached. Please try again later.'],
          ['over_request_rate_limit', 'Too many sign-up attempts. Please wait and try again.'],
          ['signup_disabled', 'New account registration is currently closed.'],
          ['email_provider_disabled', 'Email registration is currently unavailable.'],
          ['email_address_invalid', 'Enter a valid email address.'],
          ['weak_password', 'Choose a stronger password and try again.'],
        ]);
        throw new Error(authLimitMessage(error) ?? messages.get(error.code) ??
          'Registration is unavailable. Try again later or contact the site administrator.');
      }
      if (!data.session) {
        verificationAddress = address;
        changeMode('login');
        notify('Check your email for a confirmation link, then sign in.');
      }
      return;
    }
    const { error } = await client.auth.signInWithPassword({ email: address, password: secret });
    if (error?.code === 'email_not_confirmed') {
      verificationAddress = address;
      changeMode('verification');
      notify('Confirm your email before signing in. You can request a fresh verification link here.');
      return;
    }
    if (error) throw new Error(authLimitMessage(error) ?? (error.code === 'invalid_credentials'
      ? 'Check your email and password, or use Forgot password.'
      : 'Sign-in is temporarily unavailable. Please try again.'));
  };
  const brand = shell.querySelector('.rail .brand').cloneNode(true);
  brand.classList.add('auth-brand');
  const resetMode = selected === 'recovery' || selected === 'reset';
  return h('div', { class: resetMode ? 'auth-layout password-recovery' : 'auth-layout' }, brand,
    panel(h('h1', { class: 'auth-title' }, labels[selected]), form(authenticate, email, password, confirmPassword, actions(submit(labels[selected]))),
      confirmation,
      selected === 'reset' ? actions(button('Sign out', () => logout.click())) : actions(
        selected !== 'login' && button('Sign in', () => changeMode('login')),
        selected !== 'register' && button('Create account', () => changeMode('register')),
        selected !== 'recovery' && button('Forgot password', () => changeMode('recovery')),
        selected === 'login' && button('Resend verification email', () => changeMode('verification')),
      )));
}

function changeMode(value) {
  shell.classList.add('auth-shell');
  mode = value;
  notify('');
  view.replaceChildren(authForm());
}

function preferredDuration(savedMinutes = 0) {
  const hours = field('Hours', 'session_hours', { type: 'number', value: Math.floor(savedMinutes / 60), min: 0, max: 2, step: 1, required: true });
  const minutes = field('Minutes', 'session_minutes', { type: 'number', value: savedMinutes % 60, min: 0, max: 59, step: 1, required: true });
  const hourInput = hours.querySelector('input');
  const minuteInput = minutes.querySelector('input');
  const total = () => hourInput.validity.valid && minuteInput.validity.valid
    ? hourInput.valueAsNumber * 60 + minuteInput.valueAsNumber : null;
  const output = h('output', { id: 'session-duration-total', class: 'd-block mt-2', 'aria-live': 'polite' });
  const feedback = h('p', { id: 'session-duration-error', class: 'error mb-0', role: 'status', hidden: true });
  const update = () => {
    const value = total();
    output.textContent = value === null ? '' : 'Total duration: ' + value + ' minutes';
    feedback.textContent = value === null ? 'Enter whole hours and minutes.'
      : value > 120 ? value + ' minutes exceeds the 120-minute limit.'
      : value < 5 ? 'Enter at least 5 minutes.' : '';
    feedback.hidden = !feedback.textContent;
  };
  const node = h('fieldset', { 'aria-describedby': 'session-duration-help session-duration-total session-duration-error', oninput: update },
    h('legend', { class: 'fs-6' }, 'Preferred session duration'), grid(hours, minutes), output,
    h('p', { id: 'session-duration-help', class: 'muted mb-0' }, 'Session length: 5–120 minutes total.'), feedback);
  update();
  return { node, total };
}

function injuryPicker(preferences) {
  const inputs = ['None', ...injuryTags].map(value => h('input', {
    type: 'checkbox', class: 'btn-check', id: 'injury-' + value.replace(/\W/g, '-'),
    name: 'injuries', value, checked: value === 'None' ? !preferences.injuries?.length : preferences.injuries?.includes(value),
  }));
  const [none, ...areas] = inputs;
  return h('fieldset', { class: 'stack', onchange: event => {
    if (event.target === none) areas.forEach(input => { input.checked = false; });
    none.checked = !areas.some(input => input.checked);
  } }, h('legend', { class: 'h6' }, 'Injuries / Physical Limitations'),
  actions(inputs.map(input => [input, h('label', { class: 'btn btn-outline-light', for: input.id }, input.value)])),
  field('Optional note (for your reference only)', 'injury_note', { maxlength: 240, value: preferences.injury_note }));
}

function profilePage() {
  const current = account ?? {};
  const preferences = current.workout_preferences ?? {};
  const duration = preferredDuration(preferences.minutes);
  return h('div', { class: 'stack' },
    heading(completeProfile() ? 'Fitness profile' : 'Set up your fitness profile',
      'Fields marked * are required. Bodyweight is available with every equipment preset.'),
    panel(form(async fields => {
      const minutes = duration.total();
      if (minutes === null || minutes < 5 || minutes > 120) {
        throw new Error('Session length must be 5–120 minutes total.');
      }
      account = await request('/profile', 'PUT', {
        display_name: fields.get('display_name'), age_years: numeric(fields, 'age_years'),
        height_cm: numeric(fields, 'height_cm'), weight_kg: numeric(fields, 'weight_kg'),
        ...(fields.get('gender') || Object.hasOwn(current, 'gender') ? { gender: fields.get('gender') } : {}),
        experience_level: fields.get('experience_level'),
        ...(Object.hasOwn(current, 'training_constraints') || fields.get('training_constraints')?.trim()
          ? { training_constraints: fields.get('training_constraints') } : {}),
        workout_preferences: { objective: fields.get('objective'), equipment: fields.getAll('equipment'),
          injuries: fields.getAll('injuries').filter(value => value !== 'None'), injury_note: fields.get('injury_note'),
          frequency: numeric(fields, 'frequency'), minutes },
      });
      renderIdentity();
      await open('overview', true, 'Profile saved.');
    }, grid(
      field('Display name *', 'display_name', { value: current.display_name, required: true, maxlength: 80 }),
      field('Age (18+) *', 'age_years', { type: 'number', value: current.age_years, min: 18, max: 120, required: true }),
      field('Gender *', 'gender', { required: true, values: [['', 'Select gender'], ['male', 'Male'], ['female', 'Female'],
        ['prefer-not-to-disclose', 'Prefer not to disclose']], value: current.gender ?? '' }),
      field('Height (cm) *', 'height_cm', { type: 'number', value: current.height_cm, min: 30, max: 300, step: '.01', required: true }),
      field('Weight (kg) *', 'weight_kg', { type: 'number', value: current.weight_kg, min: 2, max: 750, step: '.01', required: true }),
      field('Exercise experience *', 'experience_level', { required: true, values: [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']], value: current.experience_level }),
      field('Fitness objective *', 'objective', { required: true, values: ['', 'General Fitness', 'Weight Management', 'Muscle Building', 'Strength Improvement', 'Endurance Improvement'], value: preferences.objective ?? '' }),
      field('Workouts per week', 'frequency', { type: 'number', value: preferences.frequency, min: 1, max: 7, required: true }),
    ), duration.node, equipmentPicker(preferences.equipment),
    injuryPicker(preferences),
    field('Additional exercise or muscle exclusions', 'training_constraints', {
      value: current.training_constraints, multiline: true, maxlength: 1000,
      'aria-describedby': 'training-constraints-help',
    }),
    h('p', { id: 'training-constraints-help', class: 'muted mb-0' },
      'Separate exercise names or muscle groups with commas or new lines. Use names from the Exercise Library, such as Glute bridge or Quadriceps. Other limitations need clarification before workouts can be generated.'),
    actions(submit('Save profile')))));
}

function completeProfile() {
  return missingProfileFields(account).length === 0;
}

const pages = {
  overview: overviewPage, recommendations: recommendationPage, catalog: catalogPage,
  schedule: context => workoutPage(context, 'schedule'),
  workouts: context => workoutPage(context, 'session'),
  progress: progressPage, profile: profilePage,
};

async function open(name = route, reload = false, message = '') {
  if (!session || recovery || isAdmin === null || (!isAdmin && name === 'admin')) return;
  if (memory.hasUnsavedWorkout?.() && !window.confirm('Discard your unsaved workout changes?')) return;
  delete memory.hasUnsavedWorkout;
  const ready = !isAdmin && completeProfile();
  route = isAdmin ? 'admin' : ready ? name : 'profile';
  const version = ++revision;
  memory.cleanup?.();
  delete memory.cleanup;
  navigation.hidden = !ready && !isAdmin;
  for (const link of navigation.querySelectorAll('button')) {
    link.hidden = (link.dataset.page === 'admin') !== isAdmin;
    if (link.dataset.page === route) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  notify(message);
  if (isAdmin) {
    view.replaceChildren(adminPage({ request, memory, notify }));
    return;
  }
  if (route === 'profile') {
    view.replaceChildren(profilePage());
    return;
  }
  if (reload) workspace = null;
  if (route === 'catalog' && workspace) {
    try {
      const catalog = await request('/catalog');
      if (version !== revision) return;
      workspace.catalog = catalog;
    } catch (error) {
      if (version === revision) view.replaceChildren(panel(empty(error.message), actions(button('Retry', () => open('catalog', true)))));
      return;
    }
  }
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
  if (awaitingConfirmation) return;
  session = next;
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return;
  const resumeRecovery = event === 'INITIAL_SESSION' && !startingReset && next?.user &&
    sessionStorage.getItem(recoveryStorageKey) === next.user.id;
  if ((event === 'PASSWORD_RECOVERY' && next?.user) || resumeRecovery) {
    awaitingRecovery = false;
    ++revision;
    sessionStorage.setItem(recoveryStorageKey, next.user.id);
    history.replaceState(null, '', '/');
    recovery = true;
    isAdmin = null;
    assistantToggle.hidden = true;
    navToggle.hidden = true;
    toggleSidebar(true);
    toggleAssistant(false, false);
    assistant.replaceChildren();
    account = null;
    renderIdentity();
    navigation.hidden = true;
    logout.hidden = false;
    changeMode('reset');
    return;
  }
  if (awaitingRecovery || (startingReset && event === 'INITIAL_SESSION')) return;
  if (!next || event === 'SIGNED_IN') sessionStorage.removeItem(recoveryStorageKey);
  if (session?.user.id && renderedUser === session.user.id) return;
  if (session && recovery) return;
  const version = ++revision;
  renderedUser = session?.user.id;
  account = null;
  isAdmin = null;
  renderIdentity();
  toggleAssistant(false, false);
  assistant.replaceChildren();
  assistantToggle.hidden = true;
  navToggle.hidden = true;
  toggleSidebar(true);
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
    } else if (callbackError && !startingReset) {
      history.replaceState(null, '', '/');
      changeMode('verification');
      notify('This email link is invalid or expired. Request a fresh verification email.', true);
    }
    return;
  }

  shell.classList.remove('auth-shell');
  const loadDashboard = async () => {
    try {
      view.replaceChildren(empty('Checking account access…'));
      const access = await request('/access');
      if (version !== revision || !session || recovery) return;
      if (typeof access?.admin !== 'boolean') throw new Error('Account access could not be verified.');
      if (access.admin) {
        isAdmin = true;
        assistant.append(assistantPanel({ request, close: () => toggleAssistant(false), endpoint: '/admin/ai/chat' }));
        assistantToggle.hidden = false;
        navToggle.hidden = false;
        await open('admin');
        return;
      }
      const value = await request('/profile');
      if (version !== revision || !session || recovery) return;
      account = value;
      isAdmin = false;
      renderIdentity();
      assistant.append(assistantPanel({ request, close: () => toggleAssistant(false) }));
      assistantToggle.hidden = false;
      navToggle.hidden = false;
      await open('overview');
    } catch (error) {
      if (version === revision) view.replaceChildren(panel(empty(error.message), actions(button('Retry', loadDashboard))));
    }
  };
  await loadDashboard();
}

window.addEventListener('beforeunload', event => {
  if (!memory.hasUnsavedWorkout?.()) return;
  event.preventDefault();
  event.returnValue = '';
});

window.addEventListener('hashchange', () => {
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.get('type') === 'recovery' && params.has('access_token')) location.reload();
});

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

function showRecoveryLinkError(error) {
  awaitingRecovery = false;
  changeMode('recovery');
  notify(authLimitMessage(error) ?? 'This link is invalid or expired. Request a new reset link.', true);
}

async function finishConfirmation() {
  const { error } = await client.auth.initialize();
  const { data } = await client.auth.getSession();
  const verified = !callbackError && !error && fragment.get('type') === 'signup' &&
    fragment.has('access_token') && data.session?.access_token === fragment.get('access_token') &&
    data.session.user?.email_confirmed_at;
  if (verified) {
    const signedOut = await client.auth.signOut({ scope: 'local' });
    if (signedOut.error) {
      view.replaceChildren(panel(empty('Email verified. Retry to finish and return to sign in.'),
        button('Retry', finishConfirmation)));
      return;
    }
  }
  history.replaceState(null, '', '/');
  if (!verified) {
    awaitingConfirmation = false;
    if (data.session) {
      await onSession('INITIAL_SESSION', data.session);
      notify('This verification link is invalid or expired.', true);
    } else {
      changeMode('verification');
      notify('This email link is invalid or expired. Request a fresh verification email.', true);
    }
    return;
  }
  shell.classList.add('auth-shell');
  const brand = shell.querySelector('.rail .brand').cloneNode(true);
  brand.classList.add('auth-brand');
  view.replaceChildren(h('div', { class: 'auth-layout' }, brand,
    panel(h('h1', { class: 'auth-title' }, 'Account Successfully Created!'),
      h('p', {}, 'Your email has been verified. You can now log in to GymDayBigDay AI and complete your fitness profile.'),
      button('Go to Login', () => {
        awaitingConfirmation = false;
        changeMode('login');
      }, 'accent'))));
}

async function startAuth() {
  if (startingReset) {
    view.replaceChildren(heading('Reset password'), panel(empty('Checking your reset link…')));
  }
  try {
    const response = await fetch('/api/config', { signal: AbortSignal.timeout(15000) });
    const config = await response.json();
    if (!response.ok) throw new Error(config.error);
    client = window.supabase.createClient(config.url, config.publishableKey);
  } catch (error) {
    view.replaceChildren(heading(startingReset ? 'Reset password' : 'Service unavailable'),
      panel(empty(startingReset ? 'Unable to connect to verify your reset link. Please retry.' :
        error.message || 'Unable to start the application.'), actions(button('Retry', startAuth))));
    return;
  }
  client.auth.onAuthStateChange((event, value) => setTimeout(() => onSession(event, value), 0));
  if (awaitingConfirmation) {
    view.replaceChildren(heading('Verifying your email'), panel(empty('Checking your verification link…')));
    await finishConfirmation();
    return;
  }
  if (startingReset) {
    try {
      const implicitRecovery = fragment.get('type') === 'recovery' &&
        fragment.has('access_token') && fragment.has('refresh_token');
      if (callbackError || (!recoveryToken && !implicitRecovery)) {
        showRecoveryLinkError();
        return;
      }
      const { error } = recoveryToken
        ? await client.auth.verifyOtp({ token_hash: recoveryToken, type: 'recovery' })
        : await client.auth.initialize();
      if (error) showRecoveryLinkError(error);
    } catch (error) {
      showRecoveryLinkError(error);
    }
  }
}

await startAuth();

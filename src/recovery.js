import { createClient } from '@supabase/supabase-js';
import { authLimitMessage } from '../public/auth-errors.js';
import { publicConfig } from './supabase.js';

const demoEmail = 'gymday-reset@example.com';
export function recoveryUrl(req, env = process.env) {
  const hosted = env.NODE_ENV === 'production' || env.RENDER === 'true' || env.RENDER_EXTERNAL_URL;
  const production = 'https://gymdaybigday-ai.onrender.com';
  for (const base of [env.APP_URL, env.RENDER_EXTERNAL_URL, hosted ? production : req.protocol + '://' + req.get('host')]) {
    if (!base || !URL.canParse(base)) continue;
    const url = new URL(base);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (hosted && local) continue;
    if (url.protocol === 'https:' || (!hosted && local && url.protocol === 'http:')) {
      return url.origin + '/?reset=1';
    }
  }
  throw new Error('Set APP_URL to a trusted HTTPS origin');
}
const auth = { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false };

export async function requestReset(req, res) {
  res.set('Cache-Control', 'no-store');
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.warn('[recovery] Missing or invalid email address');
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  const config = publicConfig();
  if (!config) return res.status(503).json({ error: 'Supabase Auth is not configured.' });
  const demo = process.env.RESET_DEMO === 'true' && email.toLowerCase() === demoEmail;
  try {
    if (demo) {
      const key = process.env.SUPABASE_SECRET_KEY;
      if (!key) throw new Error('Missing SUPABASE_SECRET_KEY for RESET_DEMO');
      const client = createClient(config.url, key, { auth });
      const { data, error } = await client.auth.admin.generateLink({ type: 'recovery', email: demoEmail });
      if (error) throw error;
      const token = data.properties?.hashed_token;
      if (!token) throw new Error('Supabase returned no recovery token');
      return res.json({ token });
    }
    const redirectTo = recoveryUrl(req);
    const client = createClient(config.url, config.publishableKey, { auth });
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    return res.json({ ok: true });
  } catch (error) {
    const message = String(error.message).replace(/https?:\/\/\S+|\S+@\S+|sb_\S+|[\w.-]{40,}/gi, '[redacted]');
    console.error('[recovery]', { operation: demo ? 'generateLink' : 'resetPasswordForEmail',
      status: error.status, code: error.code || error.cause?.code, message });
    const limit = authLimitMessage(error);
    if (limit) return res.status(429).json({ error: limit });
    return res.status(502).json({ error: demo ? 'Demo reset unavailable. Check the demo account and server settings.'
      : 'Password recovery is unavailable. Ask the administrator to check Supabase Auth and email delivery logs.' });
  }
}

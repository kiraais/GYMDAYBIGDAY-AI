import { createClient } from '@supabase/supabase-js';
import { publicConfig } from './supabase.js';

const demoEmail = 'gymday-reset@example.com';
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
    const base = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL ||
      (process.env.RENDER !== 'true' && 'http://localhost:' + req.socket.localPort);
    if (!base) throw new Error('Missing APP_URL or RENDER_EXTERNAL_URL');
    const redirectTo = new URL('/?reset=1', base).href;
    const client = createClient(config.url, config.publishableKey, { auth });
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    return res.json({ ok: true });
  } catch (error) {
    const message = String(error.message).replace(/https?:\/\/\S+|\S+@\S+|sb_\S+|[\w.-]{40,}/gi, '[redacted]');
    console.error('[recovery]', { operation: demo ? 'generateLink' : 'resetPasswordForEmail',
      status: error.status, code: error.code || error.cause?.code, message });
    if (error.status === 429) return res.status(429).json({ error: 'Reset limit reached. Wait before requesting another link.' });
    return res.status(502).json({ error: demo ? 'Demo reset unavailable. Check the demo account and server settings.'
      : 'Password recovery is unavailable. Ask the administrator to check Supabase Auth and email delivery logs.' });
  }
}

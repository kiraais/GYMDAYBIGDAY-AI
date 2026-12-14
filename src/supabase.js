import { createClient } from '@supabase/supabase-js';

export function publicConfig() {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = process.env;
  try {
    const url = new URL(SUPABASE_URL);
    if (url.protocol !== 'https:' || url.href !== url.origin + '/' ||
        !/^sb_publishable_[A-Za-z0-9_-]+$/.test(SUPABASE_PUBLISHABLE_KEY ?? '')) return null;
    return { url: url.origin, publishableKey: SUPABASE_PUBLISHABLE_KEY };
  } catch {
    return null;
  }
}

export function createUserClient(accessToken, timeZone) {
  const config = publicConfig();
  if (!config) throw new Error('Missing Supabase configuration');
  return createClient(config.url, config.publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}`,
      ...(timeZone ? { 'x-gdbd-time-zone': timeZone } : {}) } },
  });
}

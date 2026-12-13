export function authLimitMessage(error) {
  const limited = error?.status === 429 || /^over_.*rate_limit$/.test(error?.code ?? '') ||
    /rate limit|too many requests|for security purposes.*seconds/i.test(error?.message ?? '');
  return limited ? error.message || 'Supabase Auth returned HTTP 429 (Too Many Requests).' : null;
}

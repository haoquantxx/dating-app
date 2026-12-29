'use strict';

async function deleteAccount({
  accessToken,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!accessToken) {
    return { ok: false, status: 401, error: 'Sign in to delete your account.' };
  }
  const explicit = String(process.env.ACCOUNT_DELETE_URL || '').trim();
  const baseUrl = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const target = explicit || (baseUrl ? `${baseUrl}/functions/v1/delete-account` : '');
  if (!target) {
    return { ok: false, status: 503, error: 'Account deletion is not available yet.' };
  }
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.SUPABASE_ANON_KEY) headers.apikey = process.env.SUPABASE_ANON_KEY;
    headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetchImpl(target, {
      method: 'POST',
      headers,
      body: JSON.stringify({ confirm: true }),
    });
    if (!res.ok) {
      return { ok: false, status: 503, error: 'Account deletion is not available yet.' };
    }
    return { ok: true, status: 200 };
  } catch {
    return { ok: false, status: 503, error: 'Account deletion is not available yet.' };
  }
}

module.exports = { deleteAccount };

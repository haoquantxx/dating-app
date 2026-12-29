'use strict';

function createAuthAdapter({
  url = process.env.SUPABASE_URL || '',
  anonKey = process.env.SUPABASE_ANON_KEY || '',
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  const baseUrl = String(url).replace(/\/+$/, '');

  function configured() {
    return Boolean(baseUrl && anonKey);
  }

  function confirmRedirect(intent) {
    const base = String(process.env.APP_BASE_URL || '').replace(/\/+$/, '');
    if (!base) return '';
    const url = new URL(`${base}/auth/confirm`);
    if (intent === 'waitlist') url.searchParams.set('intent', 'waitlist');
    return url.toString();
  }

  async function authRequest(endpoint, { method = 'POST', body = null, accessToken = '' } = {}) {
    if (!configured()) {
      return { ok: false, configured: false, status: 503, data: { error: 'not_configured' } };
    }
    const headers = { apikey: anonKey, 'Content-Type': 'application/json' };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    try {
      const res = await fetchImpl(`${baseUrl}/auth/v1/${endpoint}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { error: text };
      }
      return { ok: res.ok, configured: true, status: res.status, data };
    } catch {
      return { ok: false, configured: true, status: 503, data: { error: 'network' } };
    }
  }

  async function signUp({ email, password, intent = '' }) {
    const redirectTo = confirmRedirect(intent);
    const endpoint = redirectTo ? `signup?redirect_to=${encodeURIComponent(redirectTo)}` : 'signup';
    return authRequest(endpoint, { body: { email, password } });
  }

  async function signIn({ email, password }) {
    return authRequest('token?grant_type=password', { body: { email, password } });
  }

  async function signOut(accessToken) {
    if (!accessToken) return { ok: true, configured: configured(), status: 204, data: null };
    return authRequest('logout', { accessToken });
  }

  async function getUser(accessToken) {
    if (!accessToken) return null;
    const res = await authRequest('user', { method: 'GET', accessToken });
    if (!res.ok || !res.data?.email) return null;
    return { email: res.data.email, id: res.data.id || null };
  }

  async function refresh(refreshToken) {
    return authRequest('token?grant_type=refresh_token', { body: { refresh_token: refreshToken } });
  }

  async function recover(email) {
    const redirectTo = confirmRedirect();
    const endpoint = redirectTo ? `recover?redirect_to=${encodeURIComponent(redirectTo)}` : 'recover';
    return authRequest(endpoint, { body: { email } });
  }

  async function verify({ tokenHash, type }) {
    return authRequest('verify', { body: { token_hash: tokenHash, type } });
  }

  async function updatePassword(accessToken, password) {
    return authRequest('user', { method: 'PUT', accessToken, body: { password } });
  }

  function onAuthChange() {
    return function unsubscribe() {};
  }

  return {
    configured,
    signUp,
    signIn,
    signOut,
    getUser,
    refresh,
    recover,
    verify,
    updatePassword,
    onAuthChange,
  };
}

module.exports = { createAuthAdapter };

'use strict';

const PRODUCT = 'dating-app';
const joinedUsers = new Set();

function rememberJoin(userId) {
  if (userId) joinedUsers.add(String(userId));
}

function alreadyJoined(userId) {
  return Boolean(userId) && joinedUsers.has(String(userId));
}

function resetJoinedUsers() {
  joinedUsers.clear();
}

function createWaitlistClient({
  url = process.env.SUPABASE_URL || '',
  anonKey = process.env.SUPABASE_ANON_KEY || '',
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  const baseUrl = String(url).replace(/\/+$/, '');

  function configured() {
    return Boolean(baseUrl && anonKey);
  }

  async function joinWaitlist({ accessToken, product = PRODUCT }) {
    if (!configured()) {
      return { ok: false, configured: false, status: 503, error: 'Waitlist is not open yet.' };
    }
    if (!accessToken) {
      return { ok: false, configured: true, status: 401, error: 'Sign in to join the waitlist.' };
    }
    let res;
    try {
      res = await fetchImpl(`${baseUrl}/rest/v1/rpc/join_waitlist`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_product: product }),
      });
    } catch {
      return { ok: false, configured: true, status: 503, error: 'Waitlist is not open yet.' };
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const missing = res.status === 404 || /could not find|does not exist|PGRST202/i.test(String(text));
      return {
        ok: false,
        configured: true,
        status: missing ? 503 : res.status,
        error: missing ? 'Waitlist is not open yet.' : 'Could not join the waitlist.',
        data,
      };
    }
    const status = data && typeof data === 'object' && data.status === 'already_on_list'
      ? 'already_on_list'
      : 'added';
    return { ok: true, configured: true, status: 200, waitlistStatus: status, data };
  }

  return { configured, joinWaitlist };
}

const hits = new Map();

function rateLimit(ip, { limit = Number(process.env.WAITLIST_RATE_LIMIT || 5), windowMs = Number(process.env.WAITLIST_RATE_WINDOW_MS || 900000) } = {}) {
  const now = Date.now();
  const row = hits.get(ip) || [];
  const recent = row.filter((ts) => now - ts < windowMs);
  if (recent.length >= limit) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

module.exports = { createWaitlistClient, rateLimit, PRODUCT, rememberJoin, alreadyJoined, resetJoinedUsers };

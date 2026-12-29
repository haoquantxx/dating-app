'use strict';

const crypto = require('node:crypto');
const { parseCookies } = require('../lib/http');

const CSRF_COOKIE = 'da_csrf';

function cookieSecure() {
  return String(process.env.APP_BASE_URL || '').startsWith('https://');
}

function serializeCsrfCookie(token, { clear = false } = {}) {
  const parts = [
    `${CSRF_COOKIE}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (cookieSecure()) parts.push('Secure');
  parts.push(`Max-Age=${clear ? 0 : 60 * 60 * 24 * 7}`);
  return parts.join('; ');
}

function readCsrfCookie(req) {
  return parseCookies(req.headers.cookie)[CSRF_COOKIE] || '';
}

function issueCsrfToken(req) {
  const existing = readCsrfCookie(req);
  if (existing && /^[a-f0-9]{64}$/.test(existing)) {
    return { token: existing, cookie: '' };
  }
  const token = crypto.randomBytes(32).toString('hex');
  return { token, cookie: serializeCsrfCookie(token) };
}

function allowedOrigins() {
  const origins = new Set();
  const base = String(process.env.APP_BASE_URL || '').trim();
  if (base) {
    try {
      origins.add(new URL(base).origin);
    } catch {
      // Ignore a malformed APP_BASE_URL and fall through to localhost checks.
    }
  }
  return origins;
}

function isLocalDevOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function requestOrigin(req) {
  const origin = String(req.headers.origin || '').trim();
  if (origin) return origin;
  const referer = String(req.headers.referer || '').trim();
  if (!referer) return '';
  try {
    return new URL(referer).origin;
  } catch {
    return '';
  }
}

function originAllowed(req) {
  const origin = requestOrigin(req);
  if (!origin) return false;
  if (allowedOrigins().has(origin)) return true;
  return isLocalDevOrigin(origin);
}

function csrfTokenFromRequest(req, body = {}) {
  return String(req.headers['x-csrf-token'] || body.csrf || body.csrfToken || '').trim();
}

function csrfValid(req, body = {}) {
  const cookie = readCsrfCookie(req);
  const sent = csrfTokenFromRequest(req, body);
  if (!cookie || !sent) return false;
  const a = Buffer.from(cookie);
  const b = Buffer.from(sent);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function rejectCsrf(req, body = {}) {
  if (!originAllowed(req)) return { status: 403, error: 'Request origin is not allowed.' };
  if (!csrfValid(req, body)) return { status: 403, error: 'Missing or invalid CSRF token.' };
  return null;
}

module.exports = {
  CSRF_COOKIE,
  issueCsrfToken,
  readCsrfCookie,
  serializeCsrfCookie,
  originAllowed,
  csrfValid,
  rejectCsrf,
};

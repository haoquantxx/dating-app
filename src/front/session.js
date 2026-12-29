'use strict';

const { parseCookies } = require('../lib/http');

const ACCESS_COOKIE = 'da_access';
const REFRESH_COOKIE = 'da_refresh';
const WAITLIST_COOKIE = 'da_waitlist';

function cookieSecure() {
  return String(process.env.APP_BASE_URL || '').startsWith('https://');
}

function serializeCookie(name, value, { maxAge = 60 * 60 * 24 * 7, clear = false, sameSite = 'Lax' } = {}) {
  const parts = [
    `${name}=${clear ? '' : encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
  ];
  if (cookieSecure()) parts.push('Secure');
  parts.push(`Max-Age=${clear ? 0 : maxAge}`);
  return parts.join('; ');
}

function readSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  return {
    accessToken: cookies[ACCESS_COOKIE] || '',
    refreshToken: cookies[REFRESH_COOKIE] || '',
  };
}

function sessionCookies({ accessToken, refreshToken }) {
  return [
    serializeCookie(ACCESS_COOKIE, accessToken || '', { maxAge: 60 * 60 }),
    serializeCookie(REFRESH_COOKIE, refreshToken || '', { maxAge: 60 * 60 * 24 * 30 }),
    serializeCookie(WAITLIST_COOKIE, '', { clear: true }),
  ];
}

function clearSessionCookies() {
  return [
    serializeCookie(ACCESS_COOKIE, '', { clear: true }),
    serializeCookie(REFRESH_COOKIE, '', { clear: true }),
    serializeCookie(WAITLIST_COOKIE, '', { clear: true }),
  ];
}

function clearWaitlistCookie() {
  return serializeCookie(WAITLIST_COOKIE, '', { clear: true });
}

module.exports = {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  WAITLIST_COOKIE,
  readSession,
  sessionCookies,
  clearSessionCookies,
  clearWaitlistCookie,
};

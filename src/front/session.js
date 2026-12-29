'use strict';

const { parseCookies } = require('../lib/http');

const ACCESS_COOKIE = 'da_access';
const REFRESH_COOKIE = 'da_refresh';
const WAITLIST_COOKIE = 'da_waitlist';

function cookieSecure() {
  return String(process.env.APP_BASE_URL || '').startsWith('https://');
}

function serializeCookie(name, value, { maxAge = 60 * 60 * 24 * 7, clear = false } = {}) {
  const parts = [
    `${name}=${clear ? '' : encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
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
    waitlistJoined: cookies[WAITLIST_COOKIE] === 'dating-app',
  };
}

function sessionCookies({ accessToken, refreshToken, waitlistJoined = false }) {
  const cookies = [
    serializeCookie(ACCESS_COOKIE, accessToken || '', { maxAge: 60 * 60 }),
    serializeCookie(REFRESH_COOKIE, refreshToken || '', { maxAge: 60 * 60 * 24 * 30 }),
  ];
  if (waitlistJoined) cookies.push(serializeCookie(WAITLIST_COOKIE, 'dating-app'));
  return cookies;
}

function clearSessionCookies() {
  return [
    serializeCookie(ACCESS_COOKIE, '', { clear: true }),
    serializeCookie(REFRESH_COOKIE, '', { clear: true }),
    serializeCookie(WAITLIST_COOKIE, '', { clear: true }),
  ];
}

function waitlistCookie() {
  return serializeCookie(WAITLIST_COOKIE, 'dating-app');
}

module.exports = {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  WAITLIST_COOKIE,
  readSession,
  sessionCookies,
  clearSessionCookies,
  waitlistCookie,
};

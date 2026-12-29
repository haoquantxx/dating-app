'use strict';

const { readJson, sendJson } = require('../lib/http');
const { createAuthAdapter } = require('./auth-adapter');
const {
  createWaitlistClient,
  allowWaitlistAttempt,
  PRODUCT,
  rememberJoin,
  joinRecord,
} = require('./waitlist');
const { deleteAccount } = require('./account');
const {
  readSession,
  sessionCookies,
  clearSessionCookies,
  clearWaitlistCookie,
} = require('./session');
const { issueCsrfToken, rejectCsrf } = require('./csrf');

function billingEnabled() {
  return String(process.env.BILLING_ENABLED || '0') === '1';
}

function auth() {
  return createAuthAdapter();
}

function waitlist() {
  return createWaitlistClient();
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').split(',')[0].trim();
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function validPassword(password) {
  const value = String(password || '');
  return value.length >= 10 && /[A-Za-z]/.test(value) && /[0-9]/.test(value);
}

function tokensFromAuth(data) {
  return {
    accessToken: data?.access_token || data?.session?.access_token || '',
    refreshToken: data?.refresh_token || data?.session?.refresh_token || '',
    email: data?.user?.email || data?.email || '',
  };
}

async function currentUser(req) {
  const adapter = auth();
  const session = readSession(req);
  if (!adapter.configured() || !session.accessToken) return { user: null, session, cookies: [clearWaitlistCookie()] };
  let user = await adapter.getUser(session.accessToken);
  if (user) return { user, session, cookies: [clearWaitlistCookie()] };
  if (!session.refreshToken) return { user: null, session, cookies: [clearWaitlistCookie()] };
  const refreshed = await adapter.refresh(session.refreshToken);
  const tokens = tokensFromAuth(refreshed.data);
  if (!refreshed.ok || !tokens.accessToken) return { user: null, session, cookies: clearSessionCookies() };
  user = await adapter.getUser(tokens.accessToken);
  return {
    user,
    session: { ...session, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken || session.refreshToken },
    cookies: user ? sessionCookies(tokens) : clearSessionCookies(),
  };
}

function send(res, status, body, cookies = []) {
  const headers = {};
  if (cookies.length) headers['set-cookie'] = cookies;
  return sendJson(res, status, body, headers);
}

function redirect(res, location, cookies = []) {
  const headers = { location, 'cache-control': 'no-store' };
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(302, headers);
  res.end();
}

function withCsrf(req, cookies = []) {
  const issued = issueCsrfToken(req);
  return {
    token: issued.token,
    cookies: issued.cookie ? [...cookies, issued.cookie] : cookies,
  };
}

async function readBodySafe(req) {
  try {
    return await readJson(req);
  } catch {
    return {};
  }
}

function guardStateChange(req, res, body) {
  const rejected = rejectCsrf(req, body);
  if (!rejected) return false;
  send(res, rejected.status, { error: rejected.error });
  return true;
}

function waitlistPayload(user, record) {
  return {
    ok: true,
    onList: Boolean(record),
    already: Boolean(record && record.already),
    email: user.email,
  };
}

async function joinSignedInUser({ user, accessToken, ip }) {
  if (!user || !accessToken) return { ok: false, status: 401, error: 'Sign in to join the waitlist.' };
  if (!allowWaitlistAttempt({ ip, userId: user.id })) {
    return { ok: false, status: 429, error: 'Too many attempts. Please wait and try again.' };
  }
  const result = await waitlist().joinWaitlist({ accessToken, product: PRODUCT });
  if (!result.ok) return result;
  const prior = joinRecord(user.id);
  const already = Boolean(prior) || Boolean(result.already);
  rememberJoin(user.id, already);
  return { ok: true, already, user };
}

async function sendConfirmError(req, res) {
  const fs = require('node:fs');
  const path = require('node:path');
  let html = await fs.promises.readFile(path.resolve(__dirname, '../../public/auth-confirm.html'), 'utf8');
  const csrf = issueCsrfToken(req);
  const guestLinks = [
    '<a class="btn btn-ghost" href="/signin?product=dating-app&amp;intent=waitlist">Sign in</a>',
    '<a class="btn btn-primary" href="/signup?product=dating-app&amp;intent=waitlist">Create account</a>',
  ].join('\n        ');
  html = html.replaceAll('<!-- AUTH_LINKS -->', guestLinks);
  if (html.includes('</head>')) {
    html = html.replace('</head>', `  <meta name="csrf-token" content="${csrf.token}">\n</head>`);
  }
  const cookies = [clearWaitlistCookie()];
  if (csrf.cookie) cookies.push(csrf.cookie);
  res.writeHead(400, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'set-cookie': cookies,
  });
  res.end(html);
}

async function handleConfirm(req, res, url) {
  const adapter = auth();
  const tokenHash = String(url.searchParams.get('token_hash') || '').trim();
  const type = String(url.searchParams.get('type') || '').trim();
  const allowed = new Set(['signup', 'recovery', 'email_change']);
  if (!adapter.configured() || !tokenHash || !allowed.has(type)) {
    return sendConfirmError(req, res);
  }
  const result = await adapter.verify({ tokenHash, type });
  const tokens = tokensFromAuth(result.data);
  if (!result.ok || !tokens.accessToken) {
    return sendConfirmError(req, res);
  }
  const cookies = sessionCookies(tokens);
  if (type === 'recovery') return redirect(res, '/reset-password', cookies);
  const waitlistIntent = String(url.searchParams.get('intent') || '') === 'waitlist';
  if (waitlistIntent) {
    const user = await adapter.getUser(tokens.accessToken);
    if (user) {
      await joinSignedInUser({ user, accessToken: tokens.accessToken, ip: clientIp(req) });
    }
    return redirect(res, '/waitlist/confirmed?product=dating-app&intent=waitlist', cookies);
  }
  return redirect(res, '/account', cookies);
}

async function handleSignup(req, res) {
  const adapter = auth();
  const body = await readBodySafe(req);
  if (guardStateChange(req, res, body)) return;
  if (!adapter.configured()) return send(res, 503, { error: "Sign-in isn't open yet." });
  if (body.ageConfirmed !== true) return send(res, 400, { error: 'Confirm that you are 18 or older.' });
  if (!validEmail(body.email)) return send(res, 400, { error: 'Enter a valid email address.' });
  if (!validPassword(body.password)) return send(res, 400, { error: 'Password must be at least 10 characters and include a letter and a number.' });
  const intent = String(body.intent || '') === 'waitlist' ? 'waitlist' : '';
  const result = await adapter.signUp({ email: String(body.email).trim(), password: body.password, intent });
  if (!result.ok) {
    const exists = result.status === 422 || /already|registered|exists/i.test(JSON.stringify(result.data || {}));
    return send(res, exists ? 409 : result.status || 400, {
      error: exists ? 'An account with this email already exists.' : 'Could not create the account.',
    });
  }
  const tokens = tokensFromAuth(result.data);
  if (!tokens.accessToken) {
    return send(res, 201, { ok: true, signedIn: false, needsVerification: true });
  }
  const cookies = sessionCookies(tokens);
  const payload = { ok: true, signedIn: true, email: tokens.email || body.email, joined: false, already: false };
  if (intent === 'waitlist') {
    const user = await adapter.getUser(tokens.accessToken);
    const joined = await joinSignedInUser({
      user: user || { id: result.data?.user?.id, email: tokens.email || body.email },
      accessToken: tokens.accessToken,
      ip: clientIp(req),
    });
    if (joined.ok) {
      payload.joined = true;
      payload.already = Boolean(joined.already);
    }
  }
  return send(res, 201, payload, cookies);
}

async function handleFrontApi(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  const adapter = auth();

  if (route === 'GET /api/public-config') {
    return send(res, 200, {
      product: PRODUCT,
      authConfigured: adapter.configured(),
      billingEnabled: billingEnabled(),
    });
  }

  if (route === 'GET /auth/csrf' || route === 'GET /auth/session') {
    const csrf = withCsrf(req, [clearWaitlistCookie()]);
    if (route === 'GET /auth/csrf') {
      return send(res, 200, { csrfToken: csrf.token }, csrf.cookies);
    }
    const { user, cookies } = await currentUser(req);
    return send(res, 200, {
      configured: adapter.configured(),
      user: user ? { email: user.email } : null,
      csrfToken: csrf.token,
    }, [...csrf.cookies, ...cookies]);
  }

  if (route === 'GET /waitlist/status') {
    const { user, cookies } = await currentUser(req);
    if (!user) return send(res, 401, { error: 'Sign in to view waitlist status.' }, cookies);
    return send(res, 200, waitlistPayload(user, joinRecord(user.id)), cookies);
  }

  if (route === 'POST /signup' || route === 'POST /auth/signup') {
    return handleSignup(req, res);
  }

  if (route === 'POST /auth/signin') {
    const body = await readBodySafe(req);
    if (guardStateChange(req, res, body)) return;
    if (!adapter.configured()) return send(res, 503, { error: "Sign-in isn't open yet." });
    const result = await adapter.signIn({ email: String(body.email || '').trim(), password: body.password || '' });
    const tokens = tokensFromAuth(result.data);
    if (!result.ok || !tokens.accessToken) {
      return send(res, 401, { error: "Email or password didn't match. Check both and try again, or reset your password." });
    }
    return send(res, 200, { ok: true, email: tokens.email }, sessionCookies(tokens));
  }

  if (route === 'POST /auth/signout') {
    const body = await readBodySafe(req);
    if (guardStateChange(req, res, body)) return;
    const session = readSession(req);
    if (session.accessToken) await adapter.signOut(session.accessToken);
    return send(res, 200, { ok: true }, clearSessionCookies());
  }

  if (route === 'POST /auth/forgot') {
    const body = await readBodySafe(req);
    if (guardStateChange(req, res, body)) return;
    if (!adapter.configured()) return send(res, 503, { error: "Sign-in isn't open yet." });
    if (validEmail(body.email)) await adapter.recover(String(body.email).trim());
    return send(res, 200, { ok: true });
  }

  if (route === 'POST /auth/reset') {
    const body = await readBodySafe(req);
    if (guardStateChange(req, res, body)) return;
    if (!adapter.configured()) return send(res, 503, { error: "Sign-in isn't open yet." });
    if (!validPassword(body.password)) return send(res, 400, { error: 'Password must be at least 10 characters and include a letter and a number.' });
    const { user, session, cookies } = await currentUser(req);
    if (!user || !session.accessToken) return send(res, 401, { error: 'This link has expired.' }, cookies);
    const result = await adapter.updatePassword(session.accessToken, body.password);
    if (!result.ok) return send(res, 400, { error: 'This link has expired.' }, cookies);
    return send(res, 200, { ok: true }, cookies);
  }

  if (route === 'POST /waitlist') {
    const body = await readBodySafe(req);
    if (guardStateChange(req, res, body)) return;
    const ip = clientIp(req);
    const { user, session, cookies } = await currentUser(req);
    if (!user) {
      if (!allowWaitlistAttempt({ ip })) {
        return send(res, 429, { error: 'Too many attempts. Please wait and try again.' }, cookies);
      }
      return send(res, 401, { error: 'Sign in to join the waitlist.' }, cookies);
    }
    const product = body.product || PRODUCT;
    if (product !== PRODUCT) return send(res, 400, { error: 'Unknown product.' }, cookies);
    const joined = await joinSignedInUser({ user, accessToken: session.accessToken, ip });
    if (!joined.ok) return send(res, joined.status || 503, { error: joined.error || 'Waitlist is not open yet.' }, cookies);
    return send(res, 200, waitlistPayload(user, joinRecord(user.id)), cookies);
  }

  if (route === 'POST /account/delete') {
    const body = await readBodySafe(req);
    if (guardStateChange(req, res, body)) return;
    const { user, session, cookies } = await currentUser(req);
    if (!user) return send(res, 401, { error: 'Sign in to delete your account.' }, cookies);
    const typed = String(body.confirm || '').trim() === 'DELETE';
    let passwordOk = false;
    if (body.password) {
      const check = await adapter.signIn({ email: user.email, password: body.password });
      passwordOk = Boolean(check.ok);
    }
    if (!typed && !passwordOk) {
      return send(res, 400, { error: 'Type DELETE or re-enter your password to confirm.' }, cookies);
    }
    const result = await deleteAccount({ accessToken: session.accessToken });
    if (!result.ok) return send(res, result.status || 503, { error: result.error }, cookies);
    await adapter.signOut(session.accessToken);
    return send(res, 200, { ok: true }, clearSessionCookies());
  }

  return false;
}

module.exports = { handleFrontApi, handleConfirm, currentUser, billingEnabled, guardStateChange };

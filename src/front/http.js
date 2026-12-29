'use strict';

const { readJson, sendJson } = require('../lib/http');
const { createAuthAdapter } = require('./auth-adapter');
const { createWaitlistClient, rateLimit, PRODUCT, rememberJoin, alreadyJoined } = require('./waitlist');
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

  if (route === 'POST /auth/signup') {
    const body = await readBodySafe(req);
    if (guardStateChange(req, res, body)) return;
    if (!adapter.configured()) return send(res, 503, { error: "Sign-in isn't open yet." });
    if (body.ageConfirmed !== true) return send(res, 400, { error: 'Confirm that you are 18 or older.' });
    if (!validEmail(body.email)) return send(res, 400, { error: 'Enter a valid email address.' });
    if (!validPassword(body.password)) return send(res, 400, { error: 'Password must be at least 10 characters and include a letter and a number.' });
    const result = await adapter.signUp({ email: String(body.email).trim(), password: body.password });
    if (!result.ok) {
      const exists = result.status === 422 || /already|registered|exists/i.test(JSON.stringify(result.data || {}));
      return send(res, exists ? 409 : result.status || 400, {
        error: exists ? 'An account with this email already exists.' : 'Could not create the account.',
      });
    }
    const tokens = tokensFromAuth(result.data);
    if (tokens.accessToken) {
      return send(res, 201, { ok: true, signedIn: true, email: tokens.email || body.email }, sessionCookies(tokens));
    }
    return send(res, 201, { ok: true, signedIn: false, needsVerification: true });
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
    const token = body.token || readSession(req).accessToken;
    const result = await adapter.updatePassword(token, body.password);
    if (!result.ok) return send(res, 400, { error: 'This link has expired.' });
    return send(res, 200, { ok: true });
  }

  if (route === 'POST /waitlist') {
    const body = await readBodySafe(req);
    if (guardStateChange(req, res, body)) return;
    const ip = clientIp(req);
    if (!rateLimit(ip)) return send(res, 429, { error: 'Too many attempts. Please wait and try again.' });
    const { user, session, cookies } = await currentUser(req);
    if (!user) return send(res, 401, { error: 'Sign in to join the waitlist.' }, cookies);
    const product = body.product || PRODUCT;
    if (product !== PRODUCT) return send(res, 400, { error: 'Unknown product.' }, cookies);
    const result = await waitlist().joinWaitlist({ accessToken: session.accessToken, product });
    if (!result.ok) return send(res, result.status || 503, { error: result.error || 'Waitlist is not open yet.' }, cookies);
    const already = alreadyJoined(user.id) || result.waitlistStatus === 'already_on_list';
    rememberJoin(user.id);
    return send(res, 200, {
      ok: true,
      status: already ? 'already_on_list' : 'added',
      email: user.email,
    }, cookies);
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

module.exports = { handleFrontApi, currentUser, billingEnabled };

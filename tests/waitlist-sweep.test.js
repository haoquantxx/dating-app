'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { resetJoinedUsers } = require('../src/front/waitlist');

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function request(port, { method = 'GET', path: reqPath = '/', body = null, cookie = '', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text || '{}') });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cookieHeader(setCookie) {
  const list = Array.isArray(setCookie) ? setCookie : (setCookie ? [setCookie] : []);
  return list.map((row) => row.split(';')[0]).join('; ');
}

function mergeCookies(...parts) {
  const map = new Map();
  for (const part of parts) {
    for (const piece of String(part || '').split(';')) {
      const trimmed = piece.trim();
      if (!trimmed) continue;
      const i = trimmed.indexOf('=');
      if (i < 0) continue;
      map.set(trimmed.slice(0, i), trimmed.slice(i + 1));
    }
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function csrfContext(port, cookie = '') {
  const res = await request(port, { path: '/auth/csrf', cookie });
  return {
    token: res.json().csrfToken,
    cookie: mergeCookies(cookie, cookieHeader(res.headers['set-cookie'])),
    origin: `http://127.0.0.1:${port}`,
  };
}

async function postJson(port, pathName, { cookie = '', body = {}, headers = {}, origin, csrf } = {}) {
  const ctx = csrf === undefined ? await csrfContext(port, cookie) : { token: csrf, cookie, origin: origin || `http://127.0.0.1:${port}` };
  return request(port, {
    method: 'POST',
    path: pathName,
    cookie: ctx.cookie || cookie,
    body: csrf === null ? body : { ...body, csrf: ctx.token },
    headers: {
      ...(origin === null ? {} : { Origin: origin || ctx.origin }),
      ...(csrf === null ? {} : { 'X-CSRF-Token': ctx.token || '' }),
      ...headers,
    },
  });
}

function startMock(handler) {
  return http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      handler(req, res, body);
    });
  });
}

async function withServers({ mockHandler, env = {} }, fn) {
  const mock = startMock(mockHandler);
  const mockPort = await listen(mock);
  process.env.SUPABASE_URL = `http://127.0.0.1:${mockPort}`;
  process.env.SUPABASE_ANON_KEY = 'anon-test';
  process.env.BILLING_ENABLED = '0';
  process.env.WAITLIST_RATE_LIMIT = env.rateLimit || '50';
  if (env.baseUrl) process.env.APP_BASE_URL = env.baseUrl;
  resetJoinedUsers();
  delete require.cache[require.resolve('../src/server')];
  const { server } = require('../src/server');
  const port = await listen(server);
  if (!env.baseUrl) process.env.APP_BASE_URL = `http://127.0.0.1:${port}`;
  try {
    await fn({ port, mockPort });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.WAITLIST_RATE_LIMIT;
  }
}

function defaultAuthMock(req, res, body, state = {}) {
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/auth/v1/signup')) {
    res.end(JSON.stringify({
      access_token: 'tok-signup',
      refresh_token: 'ref-signup',
      user: { email: 'new@example.com', id: 'u-signup' },
    }));
    return true;
  }
  if (req.url.startsWith('/auth/v1/token?grant_type=password')) {
    const parsed = JSON.parse(body || '{}');
    const second = parsed.email === 'second@example.com';
    res.end(JSON.stringify({
      access_token: second ? 'tok-two' : 'tok-one',
      refresh_token: second ? 'ref-two' : 'ref-one',
      user: { email: parsed.email, id: second ? 'u-two' : 'u-one' },
    }));
    return true;
  }
  if (req.url === '/auth/v1/user' && req.method === 'GET') {
    if (req.headers.authorization === 'Bearer tok-one') {
      res.end(JSON.stringify({ email: 'one@example.com', id: 'u-one' }));
      return true;
    }
    if (req.headers.authorization === 'Bearer tok-two') {
      res.end(JSON.stringify({ email: 'second@example.com', id: 'u-two' }));
      return true;
    }
    if (req.headers.authorization === 'Bearer tok-signup') {
      res.end(JSON.stringify({ email: 'new@example.com', id: 'u-signup' }));
      return true;
    }
    if (req.headers.authorization === 'Bearer tok-verify') {
      res.end(JSON.stringify({ email: 'verify@example.com', id: 'u-verify' }));
      return true;
    }
    if (req.headers.authorization === 'Bearer tok-recovery') {
      res.end(JSON.stringify({ email: 'reset@example.com', id: 'u-reset' }));
      return true;
    }
    res.statusCode = 401;
    res.end(JSON.stringify({ error: 'no' }));
    return true;
  }
  if (req.url === '/auth/v1/user' && req.method === 'PUT') {
    state.passwordUpdated = JSON.parse(body || '{}').password;
    res.end(JSON.stringify({ email: 'reset@example.com', id: 'u-reset' }));
    return true;
  }
  if (req.url === '/auth/v1/logout') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (req.url === '/auth/v1/verify') {
    const parsed = JSON.parse(body || '{}');
    state.verify = parsed;
    if (parsed.token_hash === 'bad-hash') {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: 'invalid' }));
      return true;
    }
    if (parsed.type === 'recovery') {
      res.end(JSON.stringify({
        access_token: 'tok-recovery',
        refresh_token: 'ref-recovery',
        user: { email: 'reset@example.com', id: 'u-reset' },
      }));
      return true;
    }
    res.end(JSON.stringify({
      access_token: 'tok-verify',
      refresh_token: 'ref-verify',
      user: { email: 'verify@example.com', id: 'u-verify' },
    }));
    return true;
  }
  if (req.url === '/rest/v1/rpc/join_waitlist') {
    const token = req.headers.authorization;
    state.joins = state.joins || {};
    state.joins[token] = (state.joins[token] || 0) + 1;
    res.end(JSON.stringify({ status: state.joins[token] > 1 ? 'already_on_list' : 'added' }));
    return true;
  }
  return false;
}

test('A: /app and dashboard stay off the waitlist site, billing routes 404', async () => {
  process.env.BILLING_ENABLED = '0';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  delete require.cache[require.resolve('../src/server')];
  const { server } = require('../src/server');
  const port = await listen(server);
  try {
    for (const route of ['/app', '/app/grid', '/dashboard', '/dashboard.html']) {
      const guest = await request(port, { path: route });
      assert.equal(guest.status, 302, route);
      assert.equal(guest.headers.location, '/', route);
    }
    for (const route of ['/js/dashboard.js', '/js/dashboard-billing.js', '/dashboard-billing.html']) {
      const asset = await request(port, { path: route });
      assert.equal(asset.status, 404, route);
    }
    const home = await request(port, { path: '/' });
    assert.doesNotMatch(home.text, /Upgrade Pro|Plan: Free|Plan: Pro|dashboard\.html/);
    assert.doesNotMatch(home.text, /PDF|Word document|screenshot upload/i);

    for (const route of [
      ['GET', '/api/billing/status'],
      ['POST', '/api/billing/checkout'],
      ['POST', '/api/billing/webhook'],
      ['GET', '/api/billing/unknown'],
    ]) {
      const res = await request(port, { method: route[0], path: route[1], body: route[0] === 'POST' ? {} : null });
      assert.equal(res.status, 404, `${route[0]} ${route[1]}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('B: waitlist rate limit, server state, duplicate shape, and cookie ignored', async () => {
  const state = {};
  await withServers({
    env: { rateLimit: '5' },
    mockHandler(req, res, body) {
      if (!defaultAuthMock(req, res, body, state)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'missing' }));
      }
    },
  }, async ({ port }) => {
    const signin = await postJson(port, '/auth/signin', {
      body: { email: 'one@example.com', password: 'GoodPass12' },
    });
    const cookie = cookieHeader(signin.headers['set-cookie']);

    const first = await postJson(port, '/waitlist', { cookie, body: { product: 'dating-app' } });
    assert.equal(first.status, 200);
    assert.equal(first.json().ok, true);
    assert.equal(first.json().already, false);

    const duplicate = await postJson(port, '/waitlist', { cookie, body: { product: 'dating-app' } });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.json().ok, true);
    assert.equal(duplicate.json().already, true);
    assert.deepEqual(Object.keys(duplicate.json()).sort(), Object.keys(first.json()).sort());

    const guestState = await request(port, { path: '/waitlist/confirmed?state=already' });
    assert.equal(guestState.status, 302);
    assert.match(guestState.headers.location, /\/signin/);

    const confirmed = await request(port, {
      path: '/waitlist/confirmed?state=new',
      cookie,
    });
    assert.equal(confirmed.status, 200);
    assert.match(confirmed.text, /You’re already on the list for the dating app/);
    assert.doesNotMatch(confirmed.text, /data-wl-already hidden/);
    assert.match(confirmed.text, /data-wl-join hidden/);

    const status = await request(port, { path: '/waitlist/status', cookie });
    assert.equal(status.status, 200);
    assert.equal(status.json().already, true);
    assert.equal(status.json().onList, true);

    const spoof = await request(port, {
      path: '/waitlist/status',
      cookie: 'da_waitlist=dating-app',
    });
    assert.equal(spoof.status, 401);

    resetJoinedUsers();
    process.env.WAITLIST_RATE_LIMIT = '5';
    let limited = null;
    for (let i = 0; i < 6; i += 1) {
      limited = await postJson(port, '/waitlist', { cookie, body: { product: 'dating-app' } });
    }
    assert.equal(limited.status, 429);
    assert.match(limited.json().error, /Too many attempts/);

    const signout = await postJson(port, '/auth/signout', { cookie });
    assert.equal(signout.status, 200);
    assert.match(String(signout.headers['set-cookie']), /da_waitlist=/);
  });
});

test('C: header swaps on public and auth pages', async () => {
  await withServers({
    mockHandler(req, res, body) {
      if (!defaultAuthMock(req, res, body)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'missing' }));
      }
    },
  }, async ({ port }) => {
    const pages = ['/', '/privacy', '/terms', '/contact', '/signin', '/signup', '/forgot-password', '/reset-password', '/check-email'];
    function headerOf(html) {
      const match = html.match(/<header[\s\S]*?<\/header>/);
      return match ? match[0] : '';
    }
    for (const route of pages) {
      const guest = await request(port, { path: route });
      assert.equal(guest.status, 200, route);
      const header = headerOf(guest.text);
      assert.match(header, />Sign in<\/a>/, route);
      assert.match(header, />Create account<\/a>/, route);
      assert.doesNotMatch(header, /Sign out/, route);
      assert.doesNotMatch(guest.text, /data-sign-out/, route);
    }

    const signin = await postJson(port, '/auth/signin', {
      body: { email: 'one@example.com', password: 'GoodPass12' },
    });
    const cookie = cookieHeader(signin.headers['set-cookie']);
    for (const route of pages) {
      const signedIn = await request(port, { path: route, cookie });
      assert.equal(signedIn.status, 200, route);
      const header = headerOf(signedIn.text);
      assert.match(header, />Account<\/a>/, route);
      assert.match(header, /Sign out/, route);
      assert.doesNotMatch(header, />Sign in<\/a>/, route);
      assert.doesNotMatch(header, />Create account<\/a>/, route);
    }

    const guestAccount = await request(port, { path: '/account' });
    assert.equal(guestAccount.status, 302);
    assert.match(guestAccount.headers.location, /\/signin/);
    const guestConfirmed = await request(port, { path: '/waitlist/confirmed' });
    assert.equal(guestConfirmed.status, 302);
    assert.match(guestConfirmed.headers.location, /\/signin/);
  });
});

test('D: token_hash confirm and recovery reset work with mocked Supabase', async () => {
  const state = {};
  await withServers({
    mockHandler(req, res, body) {
      if (!defaultAuthMock(req, res, body, state)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'missing' }));
      }
    },
  }, async ({ port }) => {
    const signupConfirm = await request(port, {
      path: '/auth/confirm?token_hash=hash-signup&type=signup',
    });
    assert.equal(signupConfirm.status, 302);
    assert.equal(signupConfirm.headers.location, '/account');
    assert.equal(state.verify.token_hash, 'hash-signup');
    assert.equal(state.verify.type, 'signup');
    const signupCookie = cookieHeader(signupConfirm.headers['set-cookie']);
    assert.match(signupCookie, /da_access=tok-verify/);

    const emailChange = await request(port, {
      path: '/auth/confirm?token_hash=hash-email&type=email_change',
    });
    assert.equal(emailChange.status, 302);
    assert.equal(emailChange.headers.location, '/account');

    const recovery = await request(port, {
      path: '/auth/confirm?token_hash=hash-recovery&type=recovery',
    });
    assert.equal(recovery.status, 302);
    assert.equal(recovery.headers.location, '/reset-password');
    const recoveryCookie = cookieHeader(recovery.headers['set-cookie']);
    assert.match(recoveryCookie, /da_access=tok-recovery/);

    const resetPage = await request(port, { path: '/reset-password', cookie: recoveryCookie });
    assert.equal(resetPage.status, 200);

    const reset = await postJson(port, '/auth/reset', {
      cookie: recoveryCookie,
      body: { password: 'NewPass1234' },
    });
    assert.equal(reset.status, 200);
    assert.equal(state.passwordUpdated, 'NewPass1234');

    const noSession = await postJson(port, '/auth/reset', {
      body: { password: 'NewPass1234' },
    });
    assert.equal(noSession.status, 401);

    const bad = await request(port, {
      path: '/auth/confirm?token_hash=bad-hash&type=signup',
    });
    assert.equal(bad.status, 400);
    assert.match(bad.text, /This confirmation link did not work/);
    assert.doesNotMatch(bad.text, /You’re on the list/);
  });
});

test('E: every state-changing POST needs Origin and CSRF', async () => {
  await withServers({
    mockHandler(req, res, body) {
      if (!defaultAuthMock(req, res, body)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'missing' }));
      }
    },
  }, async ({ port }) => {
    const signin = await postJson(port, '/auth/signin', {
      body: { email: 'one@example.com', password: 'GoodPass12' },
    });
    const cookie = cookieHeader(signin.headers['set-cookie']);
    const routes = [
      ['/signup', { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: true }],
      ['/auth/signup', { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: true }],
      ['/auth/signin', { email: 'one@example.com', password: 'GoodPass12' }],
      ['/auth/signout', {}],
      ['/auth/forgot', { email: 'one@example.com' }],
      ['/auth/reset', { password: 'NewPass1234' }],
      ['/waitlist', { product: 'dating-app' }],
      ['/account/delete', { confirm: 'DELETE' }],
    ];
    for (const [route, body] of routes) {
      const evil = await postJson(port, route, {
        cookie,
        body,
        origin: 'https://evil.example',
      });
      assert.equal(evil.status, 403, `${route} evil origin`);
      const missing = await postJson(port, route, {
        cookie,
        body,
        csrf: null,
      });
      assert.equal(missing.status, 403, `${route} missing csrf`);
    }

    const apiEvil = await postJson(port, '/api/profile', {
      cookie,
      body: { displayName: 'Pat' },
      origin: 'https://evil.example',
    });
    assert.equal(apiEvil.status, 403);
    const apiMissing = await postJson(port, '/api/profile', {
      cookie,
      body: { displayName: 'Pat' },
      csrf: null,
    });
    assert.equal(apiMissing.status, 403);
    const apiOk = await postJson(port, '/api/profile', {
      cookie,
      body: { displayName: 'Pat' },
    });
    assert.equal(apiOk.status, 200);
  });
});

test('F: dating sign-up rejects a missing 18+ confirmation on the server', async () => {
  await withServers({
    mockHandler(req, res, body) {
      if (!defaultAuthMock(req, res, body)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'missing' }));
      }
    },
  }, async ({ port }) => {
    const page = await request(port, { path: '/signup' });
    assert.match(page.text, /I confirm I am 18 or older/);
    assert.doesNotMatch(page.text, /I'm 16 or older/);

    const missing = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12' },
    });
    assert.equal(missing.status, 400);
    assert.match(missing.json().error, /18 or older/);

    const denied = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: false },
    });
    assert.equal(denied.status, 400);

    const ok = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: true },
    });
    assert.equal(ok.status, 201);
  });
});

test('signup goes through POST /signup and waitlist join is not automatic on sign-in', async () => {
  const calls = [];
  await withServers({
    mockHandler(req, res, body) {
      calls.push({ url: req.url, method: req.method });
      if (!defaultAuthMock(req, res, body)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'missing' }));
      }
    },
  }, async ({ port }) => {
    const authPage = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../public/js/auth-page.js'), 'utf8');
    assert.match(authPage, /postJson\('\/signup'/);
    assert.doesNotMatch(authPage, /\/auth\/v1\/signup|supabase\.co/);

    const missingOrigin = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: true, intent: 'waitlist' },
      origin: 'https://evil.example',
    });
    assert.equal(missingOrigin.status, 403);
    assert.equal(calls.filter((c) => String(c.url).startsWith('/auth/v1/signup')).length, 0);

    const noAge = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12', intent: 'waitlist' },
    });
    assert.equal(noAge.status, 400);
    assert.equal(calls.filter((c) => String(c.url).startsWith('/auth/v1/signup')).length, 0);

    const signup = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: true, intent: 'waitlist' },
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.json().signedIn, true);
    assert.equal(signup.json().joined, true);
    assert.equal(calls.filter((c) => String(c.url).startsWith('/auth/v1/signup')).length, 1);
    assert.equal(calls.filter((c) => c.url === '/rest/v1/rpc/join_waitlist').length, 1);

    const signin = await postJson(port, '/auth/signin', {
      body: { email: 'one@example.com', password: 'GoodPass12' },
    });
    const cookie = cookieHeader(signin.headers['set-cookie']);
    const beforeJoin = calls.filter((c) => c.url === '/rest/v1/rpc/join_waitlist').length;
    const confirmed = await request(port, {
      path: '/waitlist/confirmed?state=already&intent=waitlist',
      cookie,
    });
    assert.equal(confirmed.status, 200);
    assert.match(confirmed.text, /Join the waitlist/);
    assert.match(confirmed.text, /data-wl-join>/);
    assert.match(confirmed.text, /data-wl-already hidden/);
    const status = await request(port, { path: '/waitlist/status', cookie });
    assert.equal(status.json().onList, false);
    assert.equal(calls.filter((c) => c.url === '/rest/v1/rpc/join_waitlist').length, beforeJoin);

    const confirmedJs = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../public/js/waitlist-confirmed.js'), 'utf8');
    assert.match(confirmedJs, /\/waitlist\/status/);
    assert.doesNotMatch(confirmedJs, /searchParams|state=/);
    assert.match(confirmedJs, /data-wl-join-btn/);
  });
});

test('POST /account/delete CSRF failures never reach a mocked delete backend', async () => {
  let deleteHits = 0;
  const deleteMock = http.createServer((req, res) => {
    deleteHits += 1;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
  });
  const deletePort = await listen(deleteMock);
  process.env.ACCOUNT_DELETE_URL = `http://127.0.0.1:${deletePort}/delete`;
  try {
    await withServers({
      mockHandler(req, res, body) {
        if (!defaultAuthMock(req, res, body)) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'missing' }));
        }
      },
    }, async ({ port }) => {
      const signin = await postJson(port, '/auth/signin', {
        body: { email: 'one@example.com', password: 'GoodPass12' },
      });
      const cookie = cookieHeader(signin.headers['set-cookie']);

      const evil = await postJson(port, '/account/delete', {
        cookie,
        body: { confirm: 'DELETE' },
        origin: 'https://evil.example',
      });
      assert.equal(evil.status, 403);
      assert.equal(deleteHits, 0);

      const missing = await postJson(port, '/account/delete', {
        cookie,
        body: { confirm: 'DELETE' },
        csrf: null,
      });
      assert.equal(missing.status, 403);
      assert.equal(deleteHits, 0);

      const wrong = await postJson(port, '/account/delete', {
        cookie,
        body: { confirm: 'DELETE' },
        csrf: '0'.repeat(64),
      });
      assert.equal(wrong.status, 403);
      assert.equal(deleteHits, 0);

      const ok = await postJson(port, '/account/delete', {
        cookie,
        body: { confirm: 'DELETE' },
      });
      assert.equal(ok.status, 200);
      assert.equal(deleteHits, 1);
    });
  } finally {
    delete process.env.ACCOUNT_DELETE_URL;
    await new Promise((resolve) => deleteMock.close(resolve));
  }
});

test('GET /auth/confirm shows an honest error unless verify succeeds', async () => {
  await withServers({
    mockHandler(req, res, body) {
      if (!defaultAuthMock(req, res, body)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'missing' }));
      }
    },
  }, async ({ port }) => {
    const missing = await request(port, { path: '/auth/confirm' });
    assert.equal(missing.status, 400);
    assert.match(missing.text, /This confirmation link did not work/);

    const bad = await request(port, { path: '/auth/confirm?token_hash=bad-hash&type=recovery' });
    assert.equal(bad.status, 400);
    assert.match(bad.text, /invalid or has expired/);
    assert.doesNotMatch(bad.headers.location || '', /reset-password|waitlist\/confirmed/);

    const ok = await request(port, { path: '/auth/confirm?token_hash=hash-signup&type=signup' });
    assert.equal(ok.status, 302);
    assert.equal(ok.headers.location, '/account');
  });
});

test('auth confirm joins the waitlist only when intent=waitlist is carried through', async () => {
  const calls = [];
  await withServers({
    mockHandler(req, res, body) {
      calls.push({ url: req.url, method: req.method });
      if (!defaultAuthMock(req, res, body)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'missing' }));
      }
    },
  }, async ({ port }) => {
    const plain = await request(port, {
      path: '/auth/confirm?token_hash=hash-signup&type=signup',
    });
    assert.equal(plain.status, 302);
    assert.equal(plain.headers.location, '/account');
    const plainCookie = cookieHeader(plain.headers['set-cookie']);
    const plainStatus = await request(port, { path: '/waitlist/status', cookie: plainCookie });
    assert.equal(plainStatus.status, 200);
    assert.equal(plainStatus.json().onList, false);
    assert.equal(calls.filter((c) => c.url === '/rest/v1/rpc/join_waitlist').length, 0);

    const waitlistConfirm = await request(port, {
      path: '/auth/confirm?token_hash=hash-signup&type=signup&intent=waitlist',
    });
    assert.equal(waitlistConfirm.status, 302);
    assert.match(waitlistConfirm.headers.location, /\/waitlist\/confirmed/);
    const waitlistCookie = cookieHeader(waitlistConfirm.headers['set-cookie']);
    const waitlistStatus = await request(port, { path: '/waitlist/status', cookie: waitlistCookie });
    assert.equal(waitlistStatus.status, 200);
    assert.equal(waitlistStatus.json().onList, true);
    assert.equal(calls.filter((c) => c.url === '/rest/v1/rpc/join_waitlist').length, 1);

    const signup = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: true, intent: 'waitlist' },
    });
    assert.equal(signup.status, 201);
    const signupCall = calls.find((c) => String(c.url).startsWith('/auth/v1/signup') && String(c.url).includes('redirect_to'));
    assert.ok(signupCall, 'signup should carry a confirm redirect');
    assert.match(decodeURIComponent(signupCall.url), /\/auth\/confirm\?intent=waitlist/);
  });
});

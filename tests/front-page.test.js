'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createAuthAdapter } = require('../src/front/auth-adapter');
const { createWaitlistClient, resetJoinedUsers } = require('../src/front/waitlist');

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

test('public pages render and keep required plumbing routes', async () => {
  process.env.HOST = '127.0.0.1';
  process.env.DATING_APP_PORT = '0';
  process.env.BILLING_ENABLED = '0';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  const { server } = require('../src/server');
  const port = await listen(server);
  try {
    for (const route of ['/', '/signin', '/signup', '/privacy', '/terms', '/contact', '/forgot-password', '/check-email']) {
      const res = await request(port, { path: route });
      assert.equal(res.status, 200, route);
      assert.match(res.text, /dating app/i);
      assert.doesNotMatch(res.text, /MutualGrid|mutualgrid/);
      assert.doesNotMatch(res.text, /\[PLACEHOLDER\]|\[CONFIRM\]/);
    }
    const home = await request(port, { path: '/' });
    assert.match(home.text, /If you can see them, they can see you/);
    assert.match(home.text, /A dating grid sorted by mutual compatibility. If your filters hide someone, you'll be hidden from them too./);
    assert.match(home.text, /Dating app: a dating grid where you only see who sees you/);
    assert.match(home.text, /Two-way filters and message requests. Join the waitlist./);
    assert.doesNotMatch(home.text, /\[CONFIRM\]|\[PLACEHOLDER\]/);
    assert.match(home.text, /Why you’re seeing this person/);
    assert.match(home.text, /Every card explains why that person appears/);
    assert.match(home.text, /Every card will explain why that person appears/);
    assert.doesNotMatch(home.text, /you're hidden from them too/);
    assert.match(home.text, /\/signup\?product=dating-app&amp;intent=waitlist/);
    assert.match(home.text, /Sign in/);
    assert.match(home.text, /data-menu-toggle/);
    assert.match(home.text, /aria-controls="site-nav"/);
    assert.doesNotMatch(home.text, /href="\/privacy"/);
    assert.doesNotMatch(home.text, /href="\/terms"/);
    assert.doesNotMatch(home.text, /hear when it opens|tell you when it opens|free likes|Likes are free/i);
    assert.doesNotMatch(home.text, /\$[0-9]/);
    assert.doesNotMatch(home.text, /download/i);

    const signin = await request(port, { path: '/signin' });
    assert.match(signin.text, /Create account/);
    assert.match(signin.text, />Sign in<\/a>/);
    assert.doesNotMatch(signin.text, /Sign out/);

    const signup = await request(port, { path: '/signup' });
    assert.match(signup.text, /I confirm I am 18 or older/);
    assert.match(signup.text, />Sign in<\/a>/);
    assert.match(signup.text, /Create account/);
    assert.doesNotMatch(signup.text, /Sign out/);
    assert.match(signup.text, /By creating an account you agree to the/);
    assert.match(signup.text, /href="\/terms"/);
    assert.match(signup.text, /href="\/privacy"/);

    const privacy = await request(port, { path: '/privacy' });
    assert.match(privacy.text, /being finalised/);
    const terms = await request(port, { path: '/terms' });
    assert.match(terms.text, /being finalised/);

    const app = await request(port, { path: '/app' });
    assert.equal(app.status, 302);
    assert.equal(app.headers.location, '/');

    const confirmed = await request(port, { path: '/waitlist/confirmed' });
    assert.equal(confirmed.status, 302);
    const account = await request(port, { path: '/account' });
    assert.equal(account.status, 302);

    const cfg = await request(port, { path: '/api/public-config' });
    assert.equal(cfg.json().billingEnabled, false);
    assert.equal(cfg.json().authConfigured, false);

    const billing = await request(port, { path: '/api/billing/status' });
    assert.equal(billing.status, 404);

    const closed = await postJson(port, '/auth/signin', { body: { email: 'a@example.com', password: 'password12' } });
    assert.equal(closed.status, 503);
    assert.match(closed.json().error, /isn't open yet/);

    const dash = await request(port, { path: '/dashboard.html' });
    assert.equal(dash.status, 302);
    assert.equal(dash.headers.location, '/');
    const dashJs = await request(port, { path: '/js/dashboard.js' });
    assert.equal(dashJs.status, 404);
    const billingJs = await request(port, { path: '/js/dashboard-billing.js' });
    assert.equal(billingJs.status, 404);
    const billingCheckout = await request(port, { method: 'POST', path: '/api/billing/checkout', body: {} });
    assert.equal(billingCheckout.status, 404);
    const billingHook = await request(port, { method: 'POST', path: '/api/billing/webhook', body: {} });
    assert.equal(billingHook.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('auth adapter talks to mocked Supabase and waitlist RPC stays on the server', async () => {
  const calls = [];
  const mock = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization || '', body });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/auth/v1/signup') {
        res.end(JSON.stringify({ access_token: 'tok-signup', refresh_token: 'ref-signup', user: { email: 'new@example.com', id: 'u1' } }));
        return;
      }
      if (req.url === '/auth/v1/token?grant_type=password') {
        const parsed = JSON.parse(body || '{}');
        if (parsed.password !== 'GoodPass12') {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'invalid' }));
          return;
        }
        res.end(JSON.stringify({ access_token: 'tok-user', refresh_token: 'ref-user', user: { email: parsed.email, id: 'u1' } }));
        return;
      }
      if (req.url === '/auth/v1/user') {
        if (req.headers.authorization === 'Bearer tok-user' || req.headers.authorization === 'Bearer tok-signup') {
          res.end(JSON.stringify({ email: 'pat@example.com', id: 'u1' }));
          return;
        }
        res.statusCode = 401;
        res.end(JSON.stringify({ error: 'no' }));
        return;
      }
      if (req.url === '/auth/v1/logout') {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.url === '/rest/v1/rpc/join_waitlist') {
        const parsed = JSON.parse(body || '{}');
        assert.equal(parsed.p_product, 'dating-app');
        assert.equal(parsed.p_email, undefined);
        assert.match(req.headers.authorization || '', /^Bearer tok-/);
        const token = req.headers.authorization;
        const seen = calls.filter((c) => c.url === '/rest/v1/rpc/join_waitlist' && c.auth === token).length;
        res.end(JSON.stringify({ status: seen > 1 ? 'already_on_list' : 'added' }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'missing' }));
    });
  });
  const mockPort = await listen(mock);
  process.env.SUPABASE_URL = `http://127.0.0.1:${mockPort}`;
  process.env.SUPABASE_ANON_KEY = 'anon-test';
  process.env.BILLING_ENABLED = '0';
  process.env.WAITLIST_RATE_LIMIT = '20';
  resetJoinedUsers();

  const adapter = createAuthAdapter({
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
  });
  const signed = await adapter.signIn({ email: 'pat@example.com', password: 'GoodPass12' });
  assert.equal(signed.ok, true);
  const user = await adapter.getUser('tok-user');
  assert.equal(user.email, 'pat@example.com');
  const bad = await adapter.signIn({ email: 'pat@example.com', password: 'nope' });
  assert.equal(bad.ok, false);

  const client = createWaitlistClient({
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
  });
  const joined = await client.joinWaitlist({ accessToken: 'tok-adapter', product: 'dating-app' });
  assert.equal(joined.ok, true);

  delete require.cache[require.resolve('../src/server')];
  const { server } = require('../src/server');
  const port = await listen(server);
  try {
    const signup = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: true },
    });
    assert.equal(signup.status, 201);
    const cookie = cookieHeader(signup.headers['set-cookie']);
    assert.match(cookie, /da_access=/);

    const noAge = await postJson(port, '/signup', {
      body: { email: 'new@example.com', password: 'GoodPass12', ageConfirmed: false },
    });
    assert.equal(noAge.status, 400);

    const signin = await postJson(port, '/auth/signin', {
      body: { email: 'pat@example.com', password: 'GoodPass12' },
    });
    assert.equal(signin.status, 200);
    const sessionCookie = cookieHeader(signin.headers['set-cookie']);

    const browserRpc = calls.filter((c) => c.url.includes('join_waitlist')).length;
    const wait = await postJson(port, '/waitlist', {
      cookie: sessionCookie,
      body: { product: 'dating-app' },
    });
    assert.equal(wait.status, 200);
    assert.equal(wait.json().already, false);
    assert.equal(wait.json().ok, true);
    assert.equal(calls.filter((c) => c.url.includes('join_waitlist')).length, browserRpc + 1);
    assert.doesNotMatch(cookieHeader(wait.headers['set-cookie']), /da_waitlist=dating-app/);

    const again = await postJson(port, '/waitlist', {
      cookie: mergeCookies(sessionCookie, cookieHeader(wait.headers['set-cookie'])),
      body: { product: 'dating-app' },
    });
    assert.equal(again.status, 200);
    assert.equal(again.json().ok, true);
    assert.equal(again.json().already, true);
    assert.deepEqual(Object.keys(again.json()).sort(), Object.keys(wait.json()).sort());

    const anonWait = await postJson(port, '/waitlist', { body: { product: 'dating-app' } });
    assert.equal(anonWait.status, 401);

    const del = await postJson(port, '/account/delete', {
      cookie: sessionCookie,
      body: { confirm: 'DELETE' },
    });
    assert.equal(del.status, 503);
    assert.match(del.json().error, /not available yet/);

    const frontJs = fs.readFileSync(path.resolve(__dirname, '../public/js/auth-page.js'), 'utf8')
      + fs.readFileSync(path.resolve(__dirname, '../public/js/waitlist-confirmed.js'), 'utf8');
    assert.doesNotMatch(frontJs, /rpc\/join_waitlist/);
    assert.match(frontJs, /\/waitlist/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
  }
});

function publicSiteFiles() {
  const roots = [
    '../public/index.html',
    '../public/signin.html',
    '../public/signup.html',
    '../public/forgot-password.html',
    '../public/reset-password.html',
    '../public/check-email.html',
    '../public/verify-email.html',
    '../public/waitlist-confirmed.html',
    '../public/auth-confirm.html',
    '../public/account.html',
    '../public/privacy.html',
    '../public/terms.html',
    '../public/contact.html',
    '../public/copy.json',
    '../public/js/front.js',
    '../public/js/auth-page.js',
    '../public/js/waitlist-confirmed.js',
    '../public/js/account.js',
  ];
  return roots.map((rel) => ({ rel, src: fs.readFileSync(path.resolve(__dirname, rel), 'utf8') }));
}

test('public site files omit held-back copy, prices, downloads, and the old brand name', () => {
  for (const { rel, src } of publicSiteFiles()) {
    assert.doesNotMatch(src, /\[CONFIRM\]|\[PLACEHOLDER\]/, rel);
    assert.doesNotMatch(src, /Available now \(opt-in\)|Available now \/ Time-boxed/i, rel);
    assert.doesNotMatch(src, /\$[0-9]/, rel);
    assert.doesNotMatch(src, /download/i, rel);
    assert.doesNotMatch(src, /MutualGrid|mutualgrid/, rel);
    assert.doesNotMatch(src, /email you/i, rel);
    assert.doesNotMatch(src, /we'll email/i, rel);
    assert.doesNotMatch(src, /Likes are free/i, rel);
    assert.doesNotMatch(src, /never behind a paywall/i, rel);
    assert.doesNotMatch(src, /Why this matters/i, rel);
    assert.doesNotMatch(src, /hear when it opens|tell you when it opens/i, rel);
    assert.doesNotMatch(src, /free likes/i, rel);
  }
});

test('POST /waitlist covers new, already-on-list, and error cases', async () => {
  let rpcMode = 'added';
  const mock = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/auth/v1/token?grant_type=password') {
        res.end(JSON.stringify({ access_token: 'tok-wait', refresh_token: 'ref-wait', user: { email: 'pat@example.com', id: 'u1' } }));
        return;
      }
      if (req.url === '/auth/v1/user') {
        if (req.headers.authorization === 'Bearer tok-wait') {
          res.end(JSON.stringify({ email: 'pat@example.com', id: 'u1' }));
          return;
        }
        res.statusCode = 401;
        res.end(JSON.stringify({ error: 'no' }));
        return;
      }
      if (req.url === '/rest/v1/rpc/join_waitlist') {
        if (rpcMode === 'error') {
          res.statusCode = 500;
          res.end(JSON.stringify({ message: 'rpc failed' }));
          return;
        }
        res.end(JSON.stringify({ status: rpcMode }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'missing' }));
    });
  });
  const mockPort = await listen(mock);
  process.env.SUPABASE_URL = `http://127.0.0.1:${mockPort}`;
  process.env.SUPABASE_ANON_KEY = 'anon-test';
  process.env.WAITLIST_RATE_LIMIT = '50';
  resetJoinedUsers();
  delete require.cache[require.resolve('../src/server')];
  const { server } = require('../src/server');
  const port = await listen(server);
  try {
    const signedOut = await postJson(port, '/waitlist', { body: { product: 'dating-app' } });
    assert.equal(signedOut.status, 401);

    const signin = await postJson(port, '/auth/signin', {
      body: { email: 'pat@example.com', password: 'GoodPass12' },
    });
    const cookie = cookieHeader(signin.headers['set-cookie']);

    rpcMode = 'added';
    const added = await postJson(port, '/waitlist', { cookie, body: { product: 'dating-app' } });
    assert.equal(added.status, 200);
    assert.equal(added.json().already, false);

    rpcMode = 'already_on_list';
    const already = await postJson(port, '/waitlist', {
      cookie: mergeCookies(cookie, cookieHeader(added.headers['set-cookie'])),
      body: { product: 'dating-app' },
    });
    assert.equal(already.status, 200);
    assert.equal(already.json().already, true);
    assert.deepEqual(Object.keys(already.json()).sort(), Object.keys(added.json()).sort());

    rpcMode = 'error';
    const failed = await postJson(port, '/waitlist', { cookie, body: { product: 'dating-app' } });
    assert.equal(failed.status, 500);
    assert.match(failed.json().error, /Could not join the waitlist/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
  }
});

test('waitlist confirmed states, signed-out redirects, and account delete honest error', async () => {
  const mock = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/auth/v1/token?grant_type=password') {
      res.end(JSON.stringify({ access_token: 'tok-acct', refresh_token: 'ref-acct', user: { email: 'pat@example.com', id: 'u1' } }));
      return;
    }
    if (req.url === '/auth/v1/user' && req.headers.authorization === 'Bearer tok-acct') {
      res.end(JSON.stringify({ email: 'pat@example.com', id: 'u1' }));
      return;
    }
    if (req.url === '/rest/v1/rpc/join_waitlist') {
      res.end(JSON.stringify({ status: 'added' }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'missing' }));
  });
  const mockPort = await listen(mock);
  process.env.SUPABASE_URL = `http://127.0.0.1:${mockPort}`;
  process.env.SUPABASE_ANON_KEY = 'anon-test';
  delete process.env.ACCOUNT_DELETE_URL;
  resetJoinedUsers();
  delete require.cache[require.resolve('../src/server')];
  const { server } = require('../src/server');
  const port = await listen(server);
  try {
    const app = await request(port, { path: '/app' });
    assert.equal(app.status, 302);
    assert.equal(app.headers.location, '/');
    for (const route of ['/account', '/waitlist/confirmed', '/waitlist/confirmed?state=already']) {
      const res = await request(port, { path: route });
      assert.equal(res.status, 302, route);
      assert.match(res.headers.location, /\/signin/);
    }

    const signin = await postJson(port, '/auth/signin', {
      body: { email: 'pat@example.com', password: 'GoodPass12' },
    });
    const cookie = cookieHeader(signin.headers['set-cookie']);

    const confirmed = await request(port, { path: '/waitlist/confirmed?product=dating-app&state=already', cookie });
    assert.equal(confirmed.status, 200);
    assert.match(confirmed.text, /Join the waitlist/);
    assert.match(confirmed.text, /You’re on the list for the dating app/);
    assert.match(confirmed.text, /You’re already on the list for the dating app/);
    assert.doesNotMatch(confirmed.text, /email you|we'll email/i);
    assert.match(confirmed.text, /<div data-wl-join>/);
    assert.match(confirmed.text, /data-wl-new hidden/);
    assert.match(confirmed.text, /data-wl-already hidden/);

    const account = await request(port, { path: '/account', cookie });
    assert.equal(account.status, 200);
    assert.match(account.text, /Delete my account/);
    assert.match(account.text, /csrf-token/);

    const del = await postJson(port, '/account/delete', {
      cookie,
      body: { confirm: 'DELETE' },
    });
    assert.equal(del.status, 503);
    assert.match(del.json().error, /not available yet/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
  }
});

test('CSRF and Origin checks reject cross-site and missing-token posts', async () => {
  const mock = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/auth/v1/token?grant_type=password') {
      res.end(JSON.stringify({ access_token: 'tok-csrf', refresh_token: 'ref-csrf', user: { email: 'pat@example.com', id: 'u-csrf' } }));
      return;
    }
    if (req.url === '/auth/v1/user' && req.headers.authorization === 'Bearer tok-csrf') {
      res.end(JSON.stringify({ email: 'pat@example.com', id: 'u-csrf' }));
      return;
    }
    if (req.url === '/rest/v1/rpc/join_waitlist') {
      res.end(JSON.stringify({ status: 'added' }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'missing' }));
  });
  const mockPort = await listen(mock);
  process.env.SUPABASE_URL = `http://127.0.0.1:${mockPort}`;
  process.env.SUPABASE_ANON_KEY = 'anon-test';
  process.env.APP_BASE_URL = 'http://127.0.0.1';
  delete process.env.ACCOUNT_DELETE_URL;
  delete require.cache[require.resolve('../src/server')];
  const { server } = require('../src/server');
  const port = await listen(server);
  process.env.APP_BASE_URL = `http://127.0.0.1:${port}`;
  try {
    const signin = await postJson(port, '/auth/signin', {
      body: { email: 'pat@example.com', password: 'GoodPass12' },
    });
    const cookie = cookieHeader(signin.headers['set-cookie']);

    const evil = await postJson(port, '/account/delete', {
      cookie,
      body: { confirm: 'DELETE' },
      origin: 'https://evil.example',
    });
    assert.equal(evil.status, 403);

    const missing = await postJson(port, '/account/delete', {
      cookie,
      body: { confirm: 'DELETE' },
      csrf: null,
    });
    assert.equal(missing.status, 403);

    const waitEvil = await postJson(port, '/waitlist', {
      cookie,
      body: { product: 'dating-app' },
      origin: 'https://evil.example',
    });
    assert.equal(waitEvil.status, 403);

    const ok = await postJson(port, '/account/delete', {
      cookie,
      body: { confirm: ' DELETE ' },
    });
    assert.equal(ok.status, 503);
    assert.match(ok.json().error, /not available yet/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
  }
});

test('a second account does not inherit the first account waitlist state', async () => {
  const mock = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      res.setHeader('content-type', 'application/json');
      if (req.url === '/auth/v1/token?grant_type=password') {
        const parsed = JSON.parse(body || '{}');
        const second = parsed.email === 'second@example.com';
        res.end(JSON.stringify({
          access_token: second ? 'tok-two' : 'tok-one',
          refresh_token: second ? 'ref-two' : 'ref-one',
          user: { email: parsed.email, id: second ? 'u-two' : 'u-one' },
        }));
        return;
      }
      if (req.url === '/auth/v1/user') {
        if (req.headers.authorization === 'Bearer tok-one') {
          res.end(JSON.stringify({ email: 'one@example.com', id: 'u-one' }));
          return;
        }
        if (req.headers.authorization === 'Bearer tok-two') {
          res.end(JSON.stringify({ email: 'second@example.com', id: 'u-two' }));
          return;
        }
        res.statusCode = 401;
        res.end(JSON.stringify({ error: 'no' }));
        return;
      }
      if (req.url === '/rest/v1/rpc/join_waitlist') {
        res.end(JSON.stringify({ status: 'added' }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'missing' }));
    });
  });
  const mockPort = await listen(mock);
  process.env.SUPABASE_URL = `http://127.0.0.1:${mockPort}`;
  process.env.SUPABASE_ANON_KEY = 'anon-test';
  process.env.WAITLIST_RATE_LIMIT = '50';
  delete require.cache[require.resolve('../src/server')];
  resetJoinedUsers();
  const { server } = require('../src/server');
  const port = await listen(server);
  try {
    const first = await postJson(port, '/auth/signin', {
      body: { email: 'one@example.com', password: 'GoodPass12' },
    });
    const firstCookie = cookieHeader(first.headers['set-cookie']);
    const firstJoin = await postJson(port, '/waitlist', { cookie: firstCookie, body: { product: 'dating-app' } });
    assert.equal(firstJoin.json().already, false);
    const firstAgain = await postJson(port, '/waitlist', { cookie: firstCookie, body: { product: 'dating-app' } });
    assert.equal(firstAgain.json().already, true);

    const second = await postJson(port, '/auth/signin', {
      body: { email: 'second@example.com', password: 'GoodPass12' },
    });
    const secondCookie = mergeCookies(cookieHeader(second.headers['set-cookie']), 'da_waitlist=dating-app');
    const secondJoin = await postJson(port, '/waitlist', { cookie: secondCookie, body: { product: 'dating-app' } });
    assert.equal(secondJoin.status, 200);
    assert.equal(secondJoin.json().already, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mock.close(resolve));
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
  }
});

test('new public files do not mention retired tags or brand names', () => {
  const files = [
    '../public/index.html',
    '../public/signin.html',
    '../public/signup.html',
    '../public/privacy.html',
    '../public/terms.html',
    '../public/contact.html',
    '../public/waitlist-confirmed.html',
    '../public/account.html',
    '../public/copy.json',
    '../src/front/http.js',
    '../src/front/waitlist.js',
    '../src/server.js',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
    assert.doesNotMatch(src, /MutualGrid|GeoTeleport|Face Enhanced/);
    assert.doesNotMatch(src, /sex-worker|Sex-Worker|adult content creator/i);
  }
});

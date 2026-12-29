'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv } = require('./lib/config');
loadEnv();

const { sendJson } = require('./lib/http');
const api = require('./api/routes');
const { handleFrontApi, handleConfirm, currentUser, billingEnabled } = require('./front/http');
const { issueCsrfToken, rejectCsrf } = require('./front/csrf');
const { clearWaitlistCookie } = require('./front/session');
const { joinRecord } = require('./front/waitlist');

const PUBLIC = path.resolve(__dirname, '../public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const PAGE_ROUTES = {
  '/': 'index.html',
  '/signin': 'signin.html',
  '/signup': 'signup.html',
  '/forgot-password': 'forgot-password.html',
  '/reset-password': 'reset-password.html',
  '/check-email': 'check-email.html',
  '/verify-email': 'verify-email.html',
  '/waitlist/confirmed': 'waitlist-confirmed.html',
  '/account': 'account.html',
  '/privacy': 'privacy.html',
  '/terms': 'terms.html',
  '/contact': 'contact.html',
};

const STATIC_ALLOW = new Set([
  'copy.json',
  'favicon.ico',
  'css/landing.css',
  'css/app.css',
  'css/auth.css',
  'css/shared.css',
  'css/tokens.css',
  'js/landing.js',
  'js/auth-ui.js',
  'js/front.js',
  'js/auth-page.js',
  'js/waitlist-confirmed.js',
  'js/account.js',
]);

function isAllowedStatic(rel) {
  if (STATIC_ALLOW.has(rel)) return true;
  if (rel.startsWith('assets/fonts/') || rel.startsWith('assets/logos/')) {
    return !rel.includes('..');
  }
  return false;
}

function isAppOrDashboard(pathname) {
  return pathname === '/app'
    || pathname.startsWith('/app/')
    || pathname === '/dashboard'
    || pathname === '/dashboard.html'
    || pathname.startsWith('/dashboard/');
}

function redirect(res, location, cookies = []) {
  const headers = { location, 'cache-control': 'no-store' };
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(302, headers);
  res.end();
}

function guestAuthLinks() {
  return [
    '<a class="btn btn-ghost" href="/signin?product=dating-app&amp;intent=waitlist">Sign in</a>',
    '<a class="btn btn-primary" href="/signup?product=dating-app&amp;intent=waitlist">Create account</a>',
  ].join('\n        ');
}

function userAuthLinks() {
  return [
    '<a class="btn btn-ghost" href="/account">Account</a>',
    '<button class="btn" type="button" data-sign-out>Sign out</button>',
  ].join('\n        ');
}

function applyAuthLinks(html, user) {
  const links = user ? userAuthLinks() : guestAuthLinks();
  if (html.includes('<!-- AUTH_LINKS -->')) {
    return html.replaceAll('<!-- AUTH_LINKS -->', links);
  }
  return html;
}

function applyWaitlistState(html, user) {
  if (!html.includes('data-wl-join')) return html;
  const record = user ? joinRecord(user.id) : null;
  const onList = Boolean(record);
  const already = Boolean(record && record.already);
  let next = html.replace('<div data-wl-join>', onList ? '<div data-wl-join hidden>' : '<div data-wl-join>');
  next = next.replace('<div data-wl-new hidden>', onList && !already ? '<div data-wl-new>' : '<div data-wl-new hidden>');
  next = next.replace('<div data-wl-already hidden>', already ? '<div data-wl-already>' : '<div data-wl-already hidden>');
  return next;
}

async function sendFile(res, rel, extraHeaders = {}) {
  const content = await fs.promises.readFile(path.join(PUBLIC, rel));
  res.writeHead(200, {
    'content-type': MIME[path.extname(rel)] || 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-cache',
    ...extraHeaders,
  });
  res.end(content);
}

async function sendPage(req, res, rel) {
  let html = await fs.promises.readFile(path.join(PUBLIC, rel), 'utf8');
  const csrf = issueCsrfToken(req);
  const { user, cookies: userCookies } = await currentUser(req);
  html = applyAuthLinks(html, user);
  html = applyWaitlistState(html, user);
  if (html.includes('</head>')) {
    html = html.replace('</head>', `  <meta name="csrf-token" content="${csrf.token}">\n</head>`);
  }
  const cookies = [clearWaitlistCookie(), ...userCookies];
  if (csrf.cookie) cookies.push(csrf.cookie);
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-cache',
    'set-cookie': cookies,
  });
  res.end(html);
}

function guardApiPost(req, res) {
  if (req.method !== 'POST') return false;
  const rejected = rejectCsrf(req, {});
  if (!rejected) return false;
  sendJson(res, rejected.status, { error: rejected.error });
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1:8791'}`);

    if (url.pathname === '/auth/confirm' && (req.method === 'GET' || req.method === 'HEAD')) {
      return await handleConfirm(req, res, url);
    }

    if (
      url.pathname.startsWith('/auth/')
      || (url.pathname === '/signup' && req.method === 'POST')
      || url.pathname === '/waitlist'
      || url.pathname === '/waitlist/status'
      || url.pathname === '/account/delete'
      || url.pathname === '/api/public-config'
      || url.pathname === '/auth/csrf'
      || url.pathname === '/auth/session'
    ) {
      const handled = await handleFrontApi(req, res, url);
      if (handled !== false) return;
    }

    if (url.pathname.startsWith('/api/billing/') && !billingEnabled()) {
      return sendJson(res, 404, { error: 'Not found.' });
    }

    if (url.pathname.startsWith('/api/')) {
      const stripeWebhook = url.pathname === '/api/billing/webhook' && billingEnabled();
      if (!stripeWebhook && guardApiPost(req, res)) return;
      return await api.handle(req, res, url);
    }

    if (isAppOrDashboard(url.pathname)) {
      const { user, cookies } = await currentUser(req);
      if (!user) return redirect(res, '/', cookies);
      return redirect(res, '/waitlist/confirmed?product=dating-app', cookies);
    }

    if (
      url.pathname === '/js/dashboard.js'
      || url.pathname === '/js/dashboard-billing.js'
      || url.pathname === '/dashboard-billing.html'
    ) {
      return sendJson(res, 404, { error: 'Not found.' });
    }

    if (url.pathname === '/waitlist/confirmed' || url.pathname === '/account') {
      const { user, cookies } = await currentUser(req);
      if (!user) return redirect(res, '/signin?product=dating-app&intent=waitlist', cookies);
    }

    if (PAGE_ROUTES[url.pathname] && (req.method === 'GET' || req.method === 'HEAD')) {
      return await sendPage(req, res, PAGE_ROUTES[url.pathname]);
    }

    if (url.pathname === '/privacy.html') return redirect(res, '/privacy');
    if (url.pathname === '/terms.html') return redirect(res, '/terms');
    if (url.pathname === '/auth.html') return redirect(res, '/signin');

    const rel = url.pathname.replace(/^\//, '');
    if (!isAllowedStatic(rel)) return sendJson(res, 404, { error: 'Not found.' });
    return await sendFile(res, rel);
  } catch (error) {
    sendJson(res, error.status || 500, { error: error.message || 'Server error.' });
  }
});

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.DATING_APP_PORT || process.env.PORT || 8791);

function startServer() {
  server.listen(port, host, () => console.log(`dating app listening at http://${host}:${port}`));
  return server;
}

if (require.main === module) startServer();
module.exports = { server, startServer };

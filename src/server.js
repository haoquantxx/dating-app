'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv } = require('./lib/config');
loadEnv();

const { sendJson } = require('./lib/http');
const api = require('./api/routes');
const { handleFrontApi, currentUser } = require('./front/http');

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
};

const STATIC_ALLOW = new Set([
  'dashboard.html',
  'copy.json',
  'favicon.ico',
  'css/landing.css',
  'css/app.css',
  'css/auth.css',
  'css/shared.css',
  'css/tokens.css',
  'js/landing.js',
  'js/dashboard.js',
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

function redirect(res, location) {
  res.writeHead(302, { location, 'cache-control': 'no-store' });
  res.end();
}

async function sendFile(res, rel) {
  const content = await fs.promises.readFile(path.join(PUBLIC, rel));
  res.writeHead(200, {
    'content-type': MIME[path.extname(rel)] || 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-cache',
  });
  res.end(content);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1:8791'}`);

    if (
      url.pathname.startsWith('/auth/')
      || url.pathname === '/waitlist'
      || url.pathname === '/account/delete'
      || url.pathname === '/api/public-config'
    ) {
      const handled = await handleFrontApi(req, res, url);
      if (handled !== false) return;
    }

    if (url.pathname.startsWith('/api/')) {
      return await api.handle(req, res, url);
    }

    if (url.pathname === '/app') {
      const { user } = await currentUser(req);
      if (!user) return redirect(res, '/signin?product=dating-app&intent=waitlist');
      return redirect(res, '/waitlist/confirmed?product=dating-app');
    }

    if (url.pathname === '/waitlist/confirmed' || url.pathname === '/account') {
      const { user } = await currentUser(req);
      if (!user) return redirect(res, '/signin?product=dating-app&intent=waitlist');
    }

    if (PAGE_ROUTES[url.pathname]) {
      return await sendFile(res, PAGE_ROUTES[url.pathname]);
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

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (error) { reject(error); }
      });
    }).on('error', reject);
  });
}

async function withChrome(fn) {
  const debugPort = 9400 + Math.floor(Math.random() * 400);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dating-header-'));
  const chrome = spawn('google-chrome', [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ], { stdio: 'ignore' });
  try {
    let ready = false;
    for (let i = 0; i < 50; i += 1) {
      try {
        await getJson(`http://127.0.0.1:${debugPort}/json/version`);
        ready = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    assert.equal(ready, true, 'Chrome debugging port did not start');
    const targets = await getJson(`http://127.0.0.1:${debugPort}/json/list`);
    const page = targets.find((row) => row.type === 'page') || targets[0];
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg);
    });
    function send(method, params = {}) {
      const thisId = ++id;
      ws.send(JSON.stringify({ id: thisId, method, params }));
      return new Promise((resolve) => pending.set(thisId, resolve));
    }
    try {
      await fn(send);
    } finally {
      ws.close();
    }
  } finally {
    chrome.kill('SIGKILL');
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

async function measureHeader(send, { port, width, pathName = '/' }) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await send('Page.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${port}${pathName}` });
  await new Promise((resolve) => setTimeout(resolve, 700));
  const result = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const header = document.querySelector('.site-header, .auth-header');
      const create = [...document.querySelectorAll('.header-actions a, .header-actions button')]
        .find((el) => /Create account|Sign out/.test(el.textContent));
      const rect = create ? create.getBoundingClientRect() : null;
      return {
        viewport: window.innerWidth,
        headerScroll: header ? header.scrollWidth : null,
        docScroll: document.documentElement.scrollWidth,
        createRight: rect ? rect.right : null,
        createText: create ? create.textContent.trim() : null,
      };
    })()`,
  });
  return result.result.result.value;
}

test('home header scrollWidth is no wider than the viewport at 390', async () => {
  process.env.HOST = '127.0.0.1';
  process.env.BILLING_ENABLED = '0';
  delete require.cache[require.resolve('../src/server')];
  const { server } = require('../src/server');
  const port = await listen(server);
  try {
    await withChrome(async (send) => {
      const measured = await measureHeader(send, { port, width: 390 });
      assert.equal(measured.viewport, 390);
      assert.ok(
        measured.headerScroll <= measured.viewport,
        `header scrollWidth ${measured.headerScroll} exceeds viewport ${measured.viewport}`,
      );
      assert.ok(measured.createRight <= measured.viewport, 'Create account is clipped');
      assert.equal(measured.createText, 'Create account');

      for (const width of [360, 390, 768]) {
        const home = await measureHeader(send, { port, width, pathName: '/' });
        assert.ok(home.docScroll <= width, `home page scrolls horizontally at ${width}`);
        assert.ok(home.headerScroll <= width, `home header overflows at ${width}`);
      }
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

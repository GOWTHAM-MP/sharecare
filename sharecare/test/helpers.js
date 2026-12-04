'use strict';
// Shared test helpers. Call setupEnv() BEFORE requiring anything from ../src or ../server.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function setupEnv(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharecare-test-'));
  Object.assign(process.env, { DATA_DIR: dir, LOG_LEVEL: 'silent', SEED_DEMO: '1', NODE_ENV: 'test', BASE_URL: 'http://sharecare.test' }, extra);
  return dir;
}

/** A tiny browser: keeps the session cookie and sends the CSRF header like the real app. */
function makeClient(base) {
  return () => {
    let cookie = '';
    const call = async (method, url, body, headers = {}) => {
      const res = await fetch(base() + url, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sharecare', ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const type = res.headers.get('content-type') || '';
      const data = type.includes('json') ? await res.json().catch(() => ({})) : Buffer.from(await res.arrayBuffer());
      return { status: res.status, data, headers: res.headers };
    };
    return call;
  };
}

// Valid file signatures with a little padding, enough to pass the real-file check.
const dataUrl = {
  png: () => 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]).toString('base64'),
  jpeg: () => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]).toString('base64'),
  pdf: () => 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n% fake but valid header\n').toString('base64'),
  fakePng: () => 'data:image/png;base64,' + Buffer.from('this is not really a png file at all').toString('base64'),
};

const LOGINS = {
  coordinator: { email: 'coordinator@sharecare.demo', password: 'Coordinator@123' },
  arun: { email: 'arun@sharecare.demo', password: 'Demo@1234' },
  priya: { email: 'priya@sharecare.demo', password: 'Demo@1234' },
  anbu: { email: 'anbuillam@sharecare.demo', password: 'Demo@1234' },
  hope: { email: 'hopetrust@sharecare.demo', password: 'Demo@1234' },
  sunrise: { email: 'sunrise@sharecare.demo', password: 'Demo@1234' },
  leaf: { email: 'greenleaf@sharecare.demo', password: 'Demo@1234' },
};

module.exports = { setupEnv, makeClient, dataUrl, LOGINS };

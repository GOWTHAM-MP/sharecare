'use strict';
// ShareCare web server. No frameworks: Node's http module plus the small modules in ./src.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const config = require('./src/config');
const log = require('./src/log');
const { db, UPLOAD_DIR } = require('./src/db');
const auth = require('./src/auth');
const mailer = require('./src/mailer');
const rate = require('./src/ratelimit');
const { Router, PUBLIC } = require('./src/router');
const { HttpError } = require('./src/http');
const { seedIfEmpty } = require('./src/seed');
const { MIGRATIONS } = require('./src/migrations');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
};
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.txt', '.svg']);

/* ---------- routes ---------- */
const router = new Router();
['auth', 'items', 'requests', 'orgs', 'admin', 'notifications'].forEach((name) => require('./src/routes/' + name)(router));
router.add('GET', '/healthz', PUBLIC, () => ({
  ok: true,
  uptime: Math.round(process.uptime()),
  schema: db.prepare('PRAGMA user_version').get().user_version,
  latestSchema: MIGRATIONS[MIGRATIONS.length - 1].version,
}));

/* ---------- helpers ---------- */
function clientIp(req) {
  if (config.trustProxy) {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded) return forwarded;
  }
  return req.socket.remoteAddress || 'unknown';
}

function sendJson(res, status, body, headers = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(data), ...headers,
  });
  res.end(data);
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com', "img-src 'self' data: blob:", "connect-src 'self'",
    "base-uri 'self'", "form-action 'self'", "object-src 'none'", "frame-ancestors 'none'",
  ].join('; '),
  ...(config.production ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
};

/* ---------- static files ---------- */
const gzipCache = new Map();

async function serveStatic(req, res, pathname) {
  let file;
  const isUpload = pathname.startsWith('/uploads/');
  if (isUpload) {
    file = path.join(UPLOAD_DIR, path.basename(pathname));
  } else {
    file = path.normalize(path.join(PUBLIC_DIR, pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  }
  let stat;
  try { stat = await fs.promises.stat(file); } catch { stat = null; }
  if (!stat || !stat.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }

  const ext = path.extname(file).toLowerCase();
  const etag = `W/"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`;
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream', ETag: etag,
    'Cache-Control': isUpload ? 'public, max-age=604800, immutable' : pathname.startsWith('/img/') ? 'public, max-age=86400' : 'no-cache',
  };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }

  let data = await fs.promises.readFile(file);
  if (COMPRESSIBLE.has(ext) && data.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    const key = file + '|' + etag;
    if (!gzipCache.has(key)) gzipCache.set(key, zlib.gzipSync(data));
    data = gzipCache.get(key);
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  }
  headers['Content-Length'] = data.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : data);
}

/* ---------- app ---------- */
function createApp() {
  seedIfEmpty();
  return http.createServer(async (req, res) => {
    const started = Date.now();
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    res.on('finish', () => {
      const ms = Date.now() - started;
      const line = `${req.method} ${req.url.split('?')[0]} ${res.statusCode} ${ms}ms`;
      if (res.statusCode >= 500) log.error(line);
      else if (res.statusCode >= 400) log.warn(line);
      else log.debug(line);
    });

    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
    catch { res.writeHead(400); return res.end('Bad request'); }
    const url = new URL(req.url, 'http://localhost');

    const matched = router.match(req.method, pathname);
    if (!matched) {
      if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found.' });
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      return serveStatic(req, res, pathname).catch((err) => { log.error('Static error', { error: err.message }); res.writeHead(500); res.end(); });
    }

    try {
      const { route, params } = matched;
      const ip = clientIp(req);
      if (pathname.startsWith('/api/')) {
        rate.limit('ip:' + ip, 900, 60e3);
        // A custom header cannot be sent by another website without our permission, which blocks CSRF.
        if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-requested-with'] !== 'sharecare') {
          throw new HttpError(403, 'Missing security header.');
        }
      }
      const token = auth.parseCookies(req.headers.cookie)[auth.COOKIE];
      const user = auth.userFromToken(token);
      if (route.opts.auth && !user) throw new HttpError(401, 'Please log in first.');
      if (route.opts.roles && !route.opts.roles.includes(user.role)) throw new HttpError(403, 'Your account type cannot do this.');

      const out = await route.handler({ req, res, params, query: Object.fromEntries(url.searchParams), user, token, ip });
      if (out && out.buffer) {
        res.writeHead(out.status || 200, { 'Content-Length': out.buffer.length, ...out.headers });
        return res.end(out.buffer);
      }
      if (out && out.body !== undefined) return sendJson(res, out.status || 200, out.body, out.headers);
      return sendJson(res, 200, out);
    } catch (err) {
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      log.error('Unhandled error', { path: pathname, error: err.stack || String(err) });
      return sendJson(res, 500, { error: 'Something went wrong on our side.' });
    }
  });
}

/* ---------- start ---------- */
function main() {
  const server = createApp();
  server.listen(config.port, () => {
    log.info(`ShareCare is running at http://localhost:${config.port}`);
    log.info(`Email mode: ${mailer.mode()} | Item moderation: ${config.moderateItems ? 'on' : 'off'}`);
    if (config.production && config.usingDefaultAdminPassword) {
      log.warn('ADMIN_PASSWORD is not set. Change the default coordinator password before going live.');
    }
  });
  mailer.start();
  const housekeeping = setInterval(() => {
    try {
      auth.purgeExpiredSessions();
      db.prepare("DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < datetime('now', '-90 days')").run();
      db.prepare("DELETE FROM outbox WHERE sent_at IS NOT NULL AND sent_at < datetime('now', '-30 days')").run();
    } catch (err) { log.error('Housekeeping failed', { error: err.message }); }
  }, 3600e3);
  housekeeping.unref();

  const shutdown = (signal) => {
    log.info(`${signal} received, shutting down`);
    mailer.stop();
    server.close(() => { try { db.close(); } catch { /* already closed */ } process.exit(0); });
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (err) => log.error('Unhandled rejection', { error: String(err && err.stack || err) }));
  return server;
}

if (require.main === module) main();

module.exports = { createApp };

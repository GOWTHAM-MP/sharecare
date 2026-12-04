'use strict';
// Email: messages are first saved in the `outbox` table, then a background worker sends them.
// With SMTP_HOST set, mail goes out over SMTP (implicit TLS, STARTTLS or plain).
// Without it, "console mode" prints the email link in the terminal, which is perfect for local demos.
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');
const crypto = require('node:crypto');
const config = require('./config');
const log = require('./log');
const { db, now } = require('./db');

const MAX_ATTEMPTS = 5;
const RESERVED_DOMAIN = /\.(demo|invalid|test|example|local)$/i;

const mode = () => (config.smtp.host ? 'smtp' : 'console');

/** Saves an email to send later. Returns immediately. */
function queue(to, subject, body) {
  db.prepare('INSERT INTO outbox (to_email, subject, body, attempts, next_at, created_at) VALUES (?,?,?,?,?,?)')
    .run(to, String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200), body, 0, now(), now());
}

/* ---------- SMTP client (small, no dependencies) ---------- */
function connect({ host, port, secure }) {
  return new Promise((resolve, reject) => {
    const socket = (secure ? tls : net).connect({ host, port, servername: host }, () => resolve(socket));
    socket.setTimeout(15000, () => socket.destroy(new Error('SMTP timeout')));
    socket.once('error', reject);
  });
}

function makeSession(socket) {
  let buf = '';
  let waiter = null;
  let failure = null;
  const settle = () => {
    if (!waiter) return;
    if (failure) { const w = waiter; waiter = null; w.reject(failure); return; }
    if (!buf.endsWith('\r\n')) return;
    const lines = buf.split('\r\n').filter(Boolean);
    const last = lines[lines.length - 1] || '';
    if (!/^\d{3}( |$)/.test(last)) return; // multi-line reply still arriving
    buf = '';
    const w = waiter; waiter = null;
    w.resolve({ code: Number(last.slice(0, 3)), lines });
  };
  socket.on('data', (d) => { buf += d.toString('utf8'); settle(); });
  socket.on('error', (e) => { failure = e; settle(); });
  socket.on('close', () => { failure = failure || new Error('SMTP connection closed'); settle(); });
  return {
    read: () => new Promise((resolve, reject) => { waiter = { resolve, reject }; settle(); }),
    send: (line) => socket.write(line + '\r\n'),
    raw: (data) => socket.write(data),
  };
}

async function command(session, line, okCodes, label) {
  session.send(line);
  const reply = await session.read();
  if (!okCodes.includes(reply.code)) throw new Error(`SMTP ${label} failed (${reply.code}): ${reply.lines.join(' ').slice(0, 200)}`);
  return reply;
}

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const headerText = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const addressOf = (s) => (/<([^>]+)>/.exec(s) || [null, s])[1].trim();

function buildMessage(cfg, to, subject, body) {
  const wrapped = b64(body).replace(/(.{76})/g, '$1\r\n');
  return [
    `From: ${cfg.from}`,
    `To: <${to}>`,
    `Subject: ${headerText(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@sharecare>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapped,
  ].join('\r\n');
}

async function smtpSend(cfg, to, subject, body) {
  const socket = await connect(cfg);
  let session = makeSession(socket);
  try {
    let reply = await session.read();
    if (reply.code !== 220) throw new Error(`SMTP greeting failed (${reply.code})`);
    const me = os.hostname() || 'localhost';
    reply = await command(session, `EHLO ${me}`, [250], 'EHLO');

    if (!cfg.secure && cfg.starttls && reply.lines.join('\n').toUpperCase().includes('STARTTLS')) {
      await command(session, 'STARTTLS', [220], 'STARTTLS');
      socket.removeAllListeners('data');
      socket.removeAllListeners('close');
      socket.removeAllListeners('error');
      socket.on('error', () => {});
      const secured = tls.connect({ socket, servername: cfg.host });
      await new Promise((resolve, reject) => { secured.once('secureConnect', resolve); secured.once('error', reject); });
      session = makeSession(secured);
      await command(session, `EHLO ${me}`, [250], 'EHLO');
    }

    if (cfg.user) {
      await command(session, 'AUTH LOGIN', [334], 'AUTH');
      await command(session, b64(cfg.user), [334], 'AUTH user');
      await command(session, b64(cfg.pass), [235], 'AUTH password');
    }
    await command(session, `MAIL FROM:<${addressOf(cfg.from)}>`, [250], 'MAIL FROM');
    await command(session, `RCPT TO:<${to}>`, [250, 251], 'RCPT TO');
    await command(session, 'DATA', [354], 'DATA');
    session.raw(buildMessage(cfg, to, subject, body) + '\r\n.\r\n');
    reply = await session.read();
    if (reply.code !== 250) throw new Error(`SMTP message rejected (${reply.code})`);
    session.send('QUIT');
  } finally {
    socket.destroy();
  }
}

/* ---------- delivery ---------- */
async function deliver(row) {
  const domain = row.to_email.slice(row.to_email.lastIndexOf('@') + 1);
  if (mode() === 'console') {
    const link = (/https?:\/\/\S+/.exec(row.body) || [''])[0];
    log.info('Email (console mode, not sent)', { to: row.to_email, subject: row.subject, link });
    return;
  }
  if (RESERVED_DOMAIN.test(domain)) {
    log.debug('Email skipped for reserved domain', { to: row.to_email });
    return;
  }
  await smtpSend(config.smtp, row.to_email, row.subject, row.body);
}

let running = false;

/** Sends every email that is due. Safe to call from a timer or a test. */
async function processOutbox() {
  if (running) return 0;
  running = true;
  let handled = 0;
  try {
    const due = db.prepare('SELECT * FROM outbox WHERE sent_at IS NULL AND attempts < ? AND next_at <= ? ORDER BY id LIMIT 10')
      .all(MAX_ATTEMPTS, now());
    for (const row of due) {
      try {
        await deliver(row);
        db.prepare('UPDATE outbox SET sent_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?').run(now(), row.id);
      } catch (err) {
        const attempts = row.attempts + 1;
        const wait = Math.pow(attempts, 2) * 60000; // 1, 4, 9, 16 minutes
        db.prepare('UPDATE outbox SET attempts = ?, last_error = ?, next_at = ? WHERE id = ?')
          .run(attempts, String(err.message).slice(0, 300), new Date(Date.now() + wait).toISOString(), row.id);
        log.warn('Email failed', { id: row.id, attempts, error: err.message });
      }
      handled += 1;
    }
  } finally {
    running = false;
  }
  return handled;
}

let timer = null;
function start() {
  if (timer) return;
  timer = setInterval(() => { processOutbox().catch((e) => log.error('Outbox worker error', { error: e.message })); }, 5000);
  timer.unref();
}
function stop() { if (timer) { clearInterval(timer); timer = null; } }

module.exports = { mode, queue, processOutbox, start, stop };

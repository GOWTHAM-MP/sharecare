'use strict';
// Sends real SMTP traffic to a fake local mail server and checks what arrives.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const fs = require('node:fs');
const { setupEnv } = require('./helpers');

let smtp, received = [], rejectRecipient = null, sawAuth = false;

function startFakeSmtp() {
  return new Promise((resolve) => {
    smtp = net.createServer((socket) => {
      let mode = 'cmd', data = '', mail = { to: '' };
      socket.write('220 fake.smtp ESMTP ready\r\n');
      let buf = '';
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        while (true) {
          if (mode === 'data') {
            const end = buf.indexOf('\r\n.\r\n');
            if (end === -1) return;
            data = buf.slice(0, end);
            buf = buf.slice(end + 5);
            received.push({ to: mail.to, raw: data });
            mode = 'cmd';
            socket.write('250 queued\r\n');
            continue;
          }
          const nl = buf.indexOf('\r\n');
          if (nl === -1) return;
          const line = buf.slice(0, nl);
          buf = buf.slice(nl + 2);
          if (/^EHLO/i.test(line)) socket.write('250-fake.smtp\r\n250-AUTH LOGIN\r\n250 8BITMIME\r\n');
          else if (/^AUTH LOGIN/i.test(line)) { sawAuth = true; socket.write('334 VXNlcm5hbWU6\r\n'); mode = 'auth1'; }
          else if (mode === 'auth1') { mode = 'auth2'; socket.write('334 UGFzc3dvcmQ6\r\n'); }
          else if (mode === 'auth2') { mode = 'cmd'; socket.write('235 ok\r\n'); }
          else if (/^MAIL FROM/i.test(line)) socket.write('250 ok\r\n');
          else if (/^RCPT TO/i.test(line)) {
            mail.to = /<([^>]+)>/.exec(line)[1];
            if (rejectRecipient && mail.to === rejectRecipient) socket.write('550 no such user\r\n');
            else socket.write('250 ok\r\n');
          } else if (/^DATA/i.test(line)) { mode = 'data'; socket.write('354 go ahead\r\n'); }
          else if (/^QUIT/i.test(line)) { socket.write('221 bye\r\n'); socket.end(); }
          else socket.write('500 unknown\r\n');
        }
      });
    });
    smtp.listen(0, '127.0.0.1', () => resolve(smtp.address().port));
  });
}

let dir, server, base, mailer, db;

before(async () => {
  const port = await startFakeSmtp();
  dir = setupEnv({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_SECURE: '0', SMTP_STARTTLS: '0', SMTP_USER: 'robot', SMTP_PASS: 'secret', SMTP_FROM: 'ShareCare <hello@sharecare.test>' });
  ({ createApp: global.__createApp } = require('../server'));
  server = global.__createApp();
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
  mailer = require('../src/mailer');
  db = require('../src/db').db;
});
after(() => { server.close(); smtp.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sharecare' }, body: JSON.stringify(body) });

test('password reset email is delivered over SMTP with the right link', async () => {
  assert.equal(mailer.mode(), 'smtp');
  await post('/api/register', { role: 'donor', name: 'Mail Tester', email: 'mail.tester@example.org', password: 'tester-pass-1', phone: '+91 90000 33333', city: 'Salem' });
  await post('/api/forgot', { email: 'mail.tester@example.org' });
  const handled = await mailer.processOutbox();
  assert.ok(handled >= 1);
  const mail = received.find((m) => m.to === 'mail.tester@example.org');
  assert.ok(mail, 'the fake server received the message');
  assert.ok(sawAuth, 'logged in with AUTH LOGIN');
  assert.match(mail.raw, /^From: ShareCare <hello@sharecare\.test>/m);
  assert.match(mail.raw, /^Subject: Reset your ShareCare password/m);
  const body = Buffer.from(mail.raw.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(body, /http:\/\/sharecare\.test\/#\/reset\/[a-f0-9]{64}/);
  const row = db.prepare("SELECT sent_at, attempts FROM outbox WHERE to_email = 'mail.tester@example.org'").get();
  assert.ok(row.sent_at);
  assert.equal(row.attempts, 1);
});

test('notification emails go to real addresses, demo addresses are skipped', async () => {
  const before = received.length;
  const notify = require('../src/notify');
  const arun = db.prepare("SELECT id FROM users WHERE email = 'arun@sharecare.demo'").get().id;
  const real = db.prepare("SELECT id FROM users WHERE email = 'mail.tester@example.org'").get().id;
  notify.create(arun, 'test', 'For a demo user', 'Nothing should be sent.', '/my');
  notify.create(real, 'test', 'For a real user', 'This one should be sent.', '/my');
  await mailer.processOutbox();
  const got = received.slice(before);
  assert.equal(got.length, 1);
  assert.equal(got[0].to, 'mail.tester@example.org');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM outbox WHERE sent_at IS NULL").get().n, 0, 'the demo email was marked done without sending');
});

test('users who turned emails off get bell notifications only', async () => {
  const notify = require('../src/notify');
  const real = db.prepare("SELECT id FROM users WHERE email = 'mail.tester@example.org'").get().id;
  db.prepare('UPDATE users SET email_notifications = 0 WHERE id = ?').run(real);
  const before = received.length;
  notify.create(real, 'test', 'Quiet please', 'In-app only.', '/my');
  await mailer.processOutbox();
  assert.equal(received.length, before);
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND title = 'Quiet please'").get(real));
});

test('a failing recipient is retried later with backoff, then left alone after the limit', async () => {
  rejectRecipient = 'bounce@example.org';
  mailer.queue('bounce@example.org', 'Will bounce', 'Hello');
  await mailer.processOutbox();
  let row = db.prepare("SELECT * FROM outbox WHERE to_email = 'bounce@example.org'").get();
  assert.equal(row.sent_at, null);
  assert.equal(row.attempts, 1);
  assert.match(row.last_error, /RCPT TO failed \(550\)/);
  assert.ok(new Date(row.next_at) > new Date(), 'next try is in the future');

  assert.equal(await mailer.processOutbox(), 0, 'not retried before it is due');
  db.prepare("UPDATE outbox SET next_at = '2000-01-01T00:00:00Z' WHERE id = ?").run(row.id);
  await mailer.processOutbox();
  row = db.prepare('SELECT * FROM outbox WHERE id = ?').get(row.id);
  assert.equal(row.attempts, 2);

  db.prepare("UPDATE outbox SET attempts = 5, next_at = '2000-01-01T00:00:00Z' WHERE id = ?").run(row.id);
  assert.equal(await mailer.processOutbox(), 0, 'gives up after 5 attempts');
});

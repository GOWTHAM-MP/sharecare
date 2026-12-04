'use strict';
// Accounts: register, login, password reset, profile, delete account.
const crypto = require('node:crypto');
const { db, tx, now, PRIVATE_DIR } = require('../db');
const auth = require('../auth');
const config = require('../config');
const mailer = require('../mailer');
const notify = require('../notify');
const { PUBLIC, LOGGED_IN } = require('../router');
const { limit, exceeded, record } = require('../ratelimit');
const {
  HttpError, readJson, UPLOAD_LIMIT, text, oneOf, email, password, phone, saveDataUrl, removeFile,
} = require('../http');
const { CATEGORIES, CONDITIONS, ORG_TYPES } = require('../models');

const DOC_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const DUMMY_HASH = auth.hashPassword('not-a-real-password-1');
const secure = () => config.production;

function startSession(user_id, status = 200) {
  const s = auth.createSession(user_id);
  return { status, body: { user: auth.userById(user_id) }, headers: { 'Set-Cookie': auth.sessionCookie(s.token, s.expires, secure()) } };
}

module.exports = (r) => {
  r.add('GET', '/api/config', PUBLIC, () => ({
    demo: !!db.prepare("SELECT 1 FROM users WHERE email = 'arun@sharecare.demo' AND deleted_at IS NULL").get(),
    categories: CATEGORIES, conditions: CONDITIONS, orgTypes: ORG_TYPES,
    moderation: config.moderateItems, requireOrgDocument: config.requireOrgDocument, mailMode: mailer.mode(),
  }));

  r.add('GET', '/api/me', PUBLIC, ({ user }) => ({ user }));

  /* ---------- register / login / logout ---------- */
  r.add('POST', '/api/register', PUBLIC, async ({ req, ip }) => {
    limit('register:' + ip, 10, 3600e3, 'Too many sign-ups from this network. Try again in an hour.');
    const b = await readJson(req, UPLOAD_LIMIT);
    const role = oneOf(b.role, ['donor', 'organization'], 'account type');
    const data = {
      name: text(b.name, 'Name', 2, 60), email: email(b.email), password: password(b.password),
      phone: phone(b.phone), city: text(b.city, 'City', 2, 60),
    };
    let org = null;
    if (role === 'organization') {
      org = {
        org_name: text(b.org_name, 'Organisation name', 3, 80),
        org_type: oneOf(b.org_type, ORG_TYPES, 'organisation type'),
        about: text(b.about, 'About', 10, 300),
      };
      if (config.requireOrgDocument && !b.document) {
        throw new HttpError(400, 'Upload your registration certificate or an ID card so a coordinator can verify you.');
      }
    }
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(data.email)) {
      throw new HttpError(409, 'An account with this email already exists.');
    }
    const doc = org && b.document ? saveDataUrl(b.document, { dir: PRIVATE_DIR, allow: DOC_TYPES, maxBytes: 3_000_000 }) : null;

    let userId;
    try {
      userId = tx(() => {
        const info = db.prepare(`INSERT INTO users (role, name, email, password_hash, phone, city, created_at)
          VALUES (?,?,?,?,?,?,?)`).run(role, data.name, data.email, auth.hashPassword(data.password), data.phone, data.city, now());
        const id = Number(info.lastInsertRowid);
        if (org) {
          db.prepare(`INSERT INTO organizations (user_id, org_name, org_type, city, about, verified, doc_file, doc_mime, created_at)
            VALUES (?,?,?,?,?,0,?,?,?)`).run(id, org.org_name, org.org_type, data.city, org.about, doc?.file ?? null, doc?.mime ?? null, now());
        }
        return id;
      });
    } catch (err) {
      if (doc) removeFile(PRIVATE_DIR, doc.file);
      throw err;
    }
    if (org) notify.toCoordinators('org_registered', 'New organisation to verify', `${org.org_name} registered and is waiting for verification.`, '/console/orgs');
    return startSession(userId, 201);
  });

  r.add('POST', '/api/login', PUBLIC, async ({ req, ip }) => {
    const b = await readJson(req);
    const mail = String(b.email || '').trim().toLowerCase();
    const key = `login:${ip}|${mail}`;
    exceeded(key, 10, 15 * 60e3);
    const row = db.prepare('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL').get(mail);
    const ok = auth.verifyPassword(String(b.password || ''), row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) {
      record(key);
      throw new HttpError(401, 'Email or password is not correct.');
    }
    return startSession(row.id);
  });

  r.add('POST', '/api/logout', PUBLIC, ({ token }) => {
    auth.destroySession(token);
    return { body: { ok: true }, headers: { 'Set-Cookie': auth.clearCookie() } };
  });

  /* ---------- password reset ---------- */
  r.add('POST', '/api/forgot', PUBLIC, async ({ req, ip }) => {
    limit('forgot:' + ip, 5, 3600e3, 'Too many reset requests. Try again in an hour.');
    const b = await readJson(req);
    const mail = String(b.email || '').trim().toLowerCase();
    const user = db.prepare('SELECT id, name, email FROM users WHERE email = ? AND deleted_at IS NULL').get(mail);
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
      db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?,?,?)').run(auth.sha(token), user.id, Date.now() + 3600e3);
      mailer.queue(user.email, 'Reset your ShareCare password',
        `Hi ${user.name.split(' ')[0]},\n\nUse this link to choose a new password. It works for one hour.\n\n${config.baseUrl}/#/reset/${token}\n\nIf you did not ask for this, you can ignore this email.\n\nShareCare`);
    }
    // Same answer whether or not the email exists, so nobody can probe for accounts.
    return { ok: true, mailMode: mailer.mode() };
  });

  r.add('POST', '/api/reset', PUBLIC, async ({ req, ip }) => {
    limit('reset:' + ip, 10, 3600e3, 'Too many attempts. Try again later.');
    const b = await readJson(req);
    const row = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(auth.sha(String(b.token || '')));
    if (!row || row.used_at || row.expires_at < Date.now()) throw new HttpError(400, 'This reset link is invalid or has expired. Ask for a new one.');
    const pw = password(b.password);
    tx(() => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(pw), row.user_id);
      db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(Date.now(), row.token_hash);
    });
    auth.destroyUserSessions(row.user_id);
    return { ok: true };
  });

  /* ---------- profile ---------- */
  r.add('PATCH', '/api/me', LOGGED_IN, async ({ req, user }) => {
    const b = await readJson(req);
    const name = text(b.name, 'Name', 2, 60);
    const ph = phone(b.phone);
    const city = text(b.city, 'City', 2, 60);
    const emails = b.email_notifications === false ? 0 : 1;
    tx(() => {
      db.prepare('UPDATE users SET name = ?, phone = ?, city = ?, email_notifications = ? WHERE id = ?').run(name, ph, city, emails, user.id);
      if (user.role === 'organization') {
        db.prepare('UPDATE organizations SET about = ?, city = ? WHERE user_id = ?').run(text(b.about, 'About', 10, 300), city, user.id);
      }
    });
    return { user: auth.userById(user.id) };
  });

  r.add('POST', '/api/me/password', LOGGED_IN, async ({ req, user }) => {
    limit('pw:' + user.id, 5, 15 * 60e3, 'Too many attempts. Try again in a few minutes.');
    const b = await readJson(req);
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!auth.verifyPassword(String(b.current || ''), row.password_hash)) throw new HttpError(400, 'Your current password is not correct.');
    const next = password(b.next);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(next), user.id);
    auth.destroyUserSessions(user.id); // signs out every other device
    return startSession(user.id);
  });

  r.add('DELETE', '/api/me', LOGGED_IN, async ({ req, user }) => {
    limit('del:' + user.id, 5, 15 * 60e3, 'Too many attempts. Try again in a few minutes.');
    const b = await readJson(req);
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!auth.verifyPassword(String(b.password || ''), row.password_hash)) throw new HttpError(400, 'Your password is not correct.');
    if (user.role === 'coordinator') {
      const others = db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'coordinator' AND deleted_at IS NULL AND id != ?").get(user.id).n;
      if (!others) throw new HttpError(400, 'You are the only coordinator. Add another coordinator before deleting this account.');
    }
    const t = now();
    let docFile = null;
    tx(() => {
      const closeRequest = (reqId, who, notifyUserId, message) => {
        db.prepare("UPDATE requests SET status = 'cancelled', updated_at = ? WHERE id = ?").run(t, reqId);
        db.prepare("INSERT INTO messages (request_id, sender_id, kind, body, created_at) VALUES (?,NULL,'system',?,?)").run(reqId, message, t);
        if (notifyUserId) notify.create(notifyUserId, 'request_cancelled', 'Request closed', message, `/request/${reqId}`);
      };
      if (user.role === 'donor') {
        const items = db.prepare("SELECT id, title FROM items WHERE donor_id = ? AND status IN ('available','reserved')").all(user.id);
        for (const it of items) {
          db.prepare("UPDATE items SET status = 'removed' WHERE id = ?").run(it.id);
          const open = db.prepare("SELECT id, org_user_id FROM requests WHERE item_id = ? AND status IN ('pending','approved')").all(it.id);
          for (const q of open) closeRequest(q.id, 'donor', q.org_user_id, `"${it.title}" is no longer available because the donor closed their account.`);
        }
      } else if (user.role === 'organization') {
        const open = db.prepare(`SELECT r.id, r.status, r.item_id, i.donor_id, i.title FROM requests r JOIN items i ON i.id = r.item_id
          WHERE r.org_user_id = ? AND r.status IN ('pending','approved')`).all(user.id);
        for (const q of open) {
          if (q.status === 'approved') db.prepare("UPDATE items SET status = 'available' WHERE id = ?").run(q.item_id);
          closeRequest(q.id, 'org', q.donor_id, `The organisation closed its account, so the request for "${q.title}" was cancelled. The item is available again.`);
        }
        const org = db.prepare('SELECT doc_file FROM organizations WHERE user_id = ?').get(user.id);
        docFile = org?.doc_file ?? null;
        db.prepare("UPDATE organizations SET org_name = 'Former organisation', about = '', verified = 0, doc_file = NULL, doc_mime = NULL WHERE user_id = ?").run(user.id);
      }
      db.prepare(`UPDATE users SET name = 'Deleted user', email = ?, phone = NULL, city = NULL, password_hash = ?,
        email_notifications = 0, deleted_at = ? WHERE id = ?`).run(`deleted-${user.id}@deleted.invalid`, crypto.randomBytes(16).toString('hex'), t, user.id);
      db.prepare('DELETE FROM notifications WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
    });
    removeFile(PRIVATE_DIR, docFile);
    auth.destroyUserSessions(user.id);
    return { body: { ok: true }, headers: { 'Set-Cookie': auth.clearCookie() } };
  });
};

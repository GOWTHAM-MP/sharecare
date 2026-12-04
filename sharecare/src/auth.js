'use strict';
const crypto = require('node:crypto');
const { db } = require('./db');

const COOKIE = 'sc_session';
const SESSION_DAYS = 30;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');

/* ---------- sessions ---------- */
function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 86400000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha(token), userId, expires);
  return { token, expires };
}

const USER_SQL = `
  SELECT u.id, u.role, u.name, u.email, u.phone, u.city, u.email_notifications,
         o.org_name, o.org_type, o.about, o.verified, o.doc_file
  FROM users u LEFT JOIN organizations o ON o.user_id = u.id`;

/** Shape of a user sent to the browser. Never includes the password hash. */
function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id, role: row.role, name: row.name, email: row.email, phone: row.phone, city: row.city,
    email_notifications: !!row.email_notifications,
    org: row.role === 'organization'
      ? { org_name: row.org_name, org_type: row.org_type, about: row.about, verified: !!row.verified, has_document: !!row.doc_file }
      : null,
  };
}

function userById(id) {
  return publicUser(db.prepare(`${USER_SQL} WHERE u.id = ? AND u.deleted_at IS NULL`).get(id));
}

function userFromToken(token) {
  if (!token) return null;
  const session = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(sha(token));
  if (!session) return null;
  if (session.expires_at < Date.now()) { destroySession(token); return null; }
  return userById(session.user_id);
}

function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}
function destroyUserSessions(userId) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}
function purgeExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}

/* ---------- cookies ---------- */
function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* bad cookie */ }
    }
  });
  return out;
}

function sessionCookie(token, expires, secure) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Expires=${new Date(expires).toUTCString()}${secure ? '; Secure' : ''}`;
}
const clearCookie = () => `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;

module.exports = {
  COOKIE, hashPassword, verifyPassword, sha, createSession, userFromToken, userById, publicUser,
  destroySession, destroyUserSessions, purgeExpiredSessions, parseCookies, sessionCookie, clearCookie,
};

'use strict';
// In-app notifications (the bell) plus an optional email copy for each one.
const config = require('./config');
const { db, now } = require('./db');
const mailer = require('./mailer');

/**
 * Creates a notification for one user.
 * `link` is an app route such as "/request/5". With coalesce, repeated unread
 * notifications for the same link update one row instead of piling up (used for chat).
 */
function create(userId, type, title, body, link = null, { coalesce = false } = {}) {
  if (coalesce) {
    const open = db.prepare('SELECT id FROM notifications WHERE user_id = ? AND type = ? AND link = ? AND read_at IS NULL').get(userId, type, link);
    if (open) {
      db.prepare('UPDATE notifications SET title = ?, body = ?, created_at = ? WHERE id = ?').run(title, body, now(), open.id);
      return;
    }
  }
  db.prepare('INSERT INTO notifications (user_id, type, title, body, link, created_at) VALUES (?,?,?,?,?,?)')
    .run(userId, type, title, body, link, now());
  emailCopy(userId, title, body, link);
}

function emailCopy(userId, title, body, link) {
  const user = db.prepare('SELECT name, email, email_notifications FROM users WHERE id = ? AND deleted_at IS NULL').get(userId);
  if (!user || !user.email_notifications) return;
  const url = link ? `${config.baseUrl}/#${link}` : config.baseUrl;
  mailer.queue(user.email, `ShareCare: ${title}`,
    `Hi ${user.name.split(' ')[0]},\n\n${body}\n\nOpen ShareCare: ${url}\n\nYou can turn off email updates on your profile page.\n\nShareCare`);
}

function toCoordinators(type, title, body, link = null, opts) {
  const ids = db.prepare("SELECT id FROM users WHERE role = 'coordinator' AND deleted_at IS NULL").all();
  for (const { id } of ids) create(id, type, title, body, link, opts);
}

module.exports = { create, toCoordinators };

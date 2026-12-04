'use strict';
// The bell: a cheap summary the browser polls, the list, and mark-as-read.
const { db, now } = require('../db');
const { LOGGED_IN } = require('../router');
const { readJson } = require('../http');

module.exports = (r) => {
  r.add('GET', '/api/notifications/summary', LOGGED_IN, ({ user }) => {
    const row = db.prepare('SELECT COALESCE(SUM(read_at IS NULL), 0) AS unread, COALESCE(MAX(id), 0) AS latest, COALESCE(MAX(created_at), \'\') AS touched FROM notifications WHERE user_id = ?').get(user.id);
    return { unread: row.unread, latest: row.latest, touched: row.touched };
  });

  r.add('GET', '/api/notifications', LOGGED_IN, ({ user, query }) => {
    const take = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 50);
    const rows = db.prepare('SELECT id, type, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(user.id, take);
    const unread = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(user.id).n;
    return { notifications: rows, unread };
  });

  r.add('POST', '/api/notifications/read', LOGGED_IN, async ({ req, user }) => {
    const b = await readJson(req);
    if (b.all) db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now(), user.id);
    else if (Number.isInteger(b.id)) db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL').run(now(), b.id, user.id);
    return { ok: true };
  });
};

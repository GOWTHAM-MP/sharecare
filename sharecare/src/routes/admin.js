'use strict';
// Coordinator tools: stats, verify organisations, review items, manage the team.
const fs = require('node:fs');
const path = require('node:path');
const { db, now, PRIVATE_DIR } = require('../db');
const auth = require('../auth');
const notify = require('../notify');
const { role } = require('../router');
const { HttpError, readJson, text, oneOf, email, password, phone } = require('../http');
const { ITEM_SQL } = require('../models');

const coordinator = role('coordinator');

module.exports = (r) => {
  r.add('GET', '/api/admin/stats', coordinator, () => {
    const by = (table, col, where = '') => Object.fromEntries(
      db.prepare(`SELECT ${col} k, COUNT(*) n FROM ${table} ${where} GROUP BY ${col}`).all().map((row) => [row.k, row.n]));
    return {
      requests: by('requests', 'status'),
      items: by('items', 'status', "WHERE status != 'removed'"),
      users: by('users', 'role', 'WHERE deleted_at IS NULL'),
      unverified: db.prepare('SELECT COUNT(*) n FROM organizations o JOIN users u ON u.id = o.user_id WHERE o.verified = 0 AND u.deleted_at IS NULL').get().n,
      itemsToReview: db.prepare("SELECT COUNT(*) n FROM items WHERE moderation = 'pending' AND status != 'removed'").get().n,
    };
  });

  /* ---------- organisations ---------- */
  r.add('GET', '/api/admin/organizations', coordinator, () => ({
    organizations: db.prepare(`
      SELECT o.id, o.org_name, o.org_type, o.city, o.about, o.verified, o.created_at,
             (o.doc_file IS NOT NULL) AS has_document, o.doc_mime,
             u.name AS contact_name, u.email, u.phone
      FROM organizations o JOIN users u ON u.id = o.user_id
      WHERE u.deleted_at IS NULL
      ORDER BY o.verified ASC, o.created_at DESC`).all(),
  }));

  r.add('POST', '/api/admin/organizations/:id/verify', coordinator, async ({ req, params }) => {
    const b = await readJson(req);
    const org = db.prepare('SELECT id, user_id, org_name FROM organizations WHERE id = ?').get(params.id);
    if (!org) throw new HttpError(404, 'Organisation not found.');
    const verified = b.verified ? 1 : 0;
    db.prepare('UPDATE organizations SET verified = ? WHERE id = ?').run(verified, org.id);
    if (verified) notify.create(org.user_id, 'org_verified', 'Your organisation is verified', 'You can now receive approvals from the coordinator. Browse items and send requests.', '/');
    return { ok: true };
  });

  // The uploaded certificate is private. Only coordinators can open it, and it is never cached.
  r.add('GET', '/api/admin/organizations/:id/document', coordinator, ({ params }) => {
    const org = db.prepare('SELECT doc_file, doc_mime FROM organizations WHERE id = ?').get(params.id);
    if (!org || !org.doc_file) throw new HttpError(404, 'No document was uploaded.');
    const file = path.join(PRIVATE_DIR, path.basename(org.doc_file));
    if (!fs.existsSync(file)) throw new HttpError(404, 'The document file is missing.');
    return {
      status: 200,
      buffer: fs.readFileSync(file),
      headers: {
        'Content-Type': org.doc_mime, 'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      },
    };
  });

  /* ---------- items ---------- */
  r.add('GET', '/api/admin/items', coordinator, () => ({
    items: db.prepare(`${ITEM_SQL} WHERE i.status != 'removed'
      ORDER BY (i.moderation = 'pending') DESC, i.created_at DESC LIMIT 300`).all(),
  }));

  r.add('POST', '/api/admin/items/:id/moderate', coordinator, async ({ req, params }) => {
    const b = await readJson(req);
    const decision = oneOf(b.decision, ['approve', 'reject'], 'decision');
    const item = db.prepare("SELECT * FROM items WHERE id = ? AND status != 'removed'").get(params.id);
    if (!item) throw new HttpError(404, 'Item not found.');
    if (decision === 'approve') {
      db.prepare("UPDATE items SET moderation = 'approved', moderation_note = NULL WHERE id = ?").run(item.id);
      notify.create(item.donor_id, 'item_approved', 'Your item is live', `"${item.title}" is now visible to organisations.`, '/my');
    } else {
      const note = text(b.note, 'Reason', 3, 200);
      db.prepare("UPDATE items SET moderation = 'rejected', moderation_note = ? WHERE id = ?").run(note, item.id);
      notify.create(item.donor_id, 'item_rejected', 'Your item needs changes', `"${item.title}" was not approved: ${note}. You can edit it and send it again.`, '/my');
    }
    return { ok: true };
  });

  /* ---------- team ---------- */
  r.add('GET', '/api/admin/team', coordinator, () => ({
    team: db.prepare("SELECT id, name, email, phone, city, created_at FROM users WHERE role = 'coordinator' AND deleted_at IS NULL ORDER BY created_at").all(),
  }));

  r.add('POST', '/api/admin/team', coordinator, async ({ req }) => {
    const b = await readJson(req);
    const data = {
      name: text(b.name, 'Name', 2, 60), email: email(b.email), password: password(b.password),
      phone: phone(b.phone), city: text(b.city, 'City', 2, 60),
    };
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(data.email)) throw new HttpError(409, 'An account with this email already exists.');
    db.prepare("INSERT INTO users (role, name, email, password_hash, phone, city, created_at) VALUES ('coordinator',?,?,?,?,?,?)")
      .run(data.name, data.email, auth.hashPassword(data.password), data.phone, data.city, now());
    return { status: 201, body: { ok: true } };
  });
};

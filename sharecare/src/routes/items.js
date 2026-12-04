'use strict';
// Items: public browsing, posting, editing and removing.
const config = require('../config');
const { db, tx, now, UPLOAD_DIR } = require('../db');
const notify = require('../notify');
const { PUBLIC, role, LOGGED_IN } = require('../router');
const { limit } = require('../ratelimit');
const { HttpError, readJson, UPLOAD_LIMIT, text, oneOf, int, saveDataUrl, removeFile } = require('../http');
const { CATEGORIES, CONDITIONS, ITEM_SQL, LIVE, REQ_SQL, publicItem } = require('../models');

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function fields(b) {
  return {
    title: text(b.title, 'Title', 3, 80),
    category: oneOf(b.category, CATEGORIES, 'category'),
    quantity: int(b.quantity, 'Quantity', 1, 999),
    condition: oneOf(b.condition, CONDITIONS, 'condition'),
    city: text(b.city, 'City', 2, 60),
    description: text(b.description, 'Details', 0, 300, true),
  };
}

const savePhoto = (data) => '/uploads/' + saveDataUrl(data, { dir: UPLOAD_DIR, allow: PHOTO_TYPES, maxBytes: 2_000_000 }).file;
// Only photos that users uploaded live in /uploads. The bundled demo pictures in /img are never deleted.
const dropPhoto = (image) => { if (image && image.startsWith('/uploads/')) removeFile(UPLOAD_DIR, image); };

module.exports = (r) => {
  r.add('GET', '/api/items', PUBLIC, ({ query }) => {
    const where = [LIVE];
    const args = [];
    if (query.category && query.category !== 'All') { where.push('i.category = ?'); args.push(String(query.category)); }
    if (query.q) {
      const like = '%' + String(query.q).slice(0, 60).replace(/[\\%_]/g, '\\$&') + '%';
      where.push("(i.title LIKE ? ESCAPE '\\' OR i.city LIKE ? ESCAPE '\\' OR i.description LIKE ? ESCAPE '\\')");
      args.push(like, like, like);
    }
    const take = Math.min(Math.max(parseInt(query.limit, 10) || 12, 1), 48);
    const skip = Math.max(parseInt(query.offset, 10) || 0, 0);
    const clause = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) n FROM items i WHERE ${clause}`).get(...args).n;
    const rows = db.prepare(`${ITEM_SQL} WHERE ${clause} ORDER BY i.created_at DESC LIMIT ? OFFSET ?`).all(...args, take, skip);
    return { items: rows.map(publicItem), total };
  });

  r.add('GET', '/api/items/:id', PUBLIC, ({ params }) => {
    const row = db.prepare(`${ITEM_SQL} WHERE i.id = ? AND ${LIVE}`).get(params.id);
    if (!row) throw new HttpError(404, 'Item not found.');
    return { item: publicItem(row) };
  });

  r.add('POST', '/api/items', role('donor'), async ({ req, user }) => {
    limit('item:' + user.id, 20, 24 * 3600e3, 'You can post up to 20 items a day.');
    const b = await readJson(req, UPLOAD_LIMIT);
    const f = fields(b);
    const image = b.image ? savePhoto(b.image) : null;
    const moderation = config.moderateItems ? 'pending' : 'approved';
    const info = db.prepare(`INSERT INTO items (donor_id, title, category, quantity, condition, city, description, image, status, moderation, created_at)
      VALUES (?,?,?,?,?,?,?,?, 'available', ?, ?)`).run(user.id, f.title, f.category, f.quantity, f.condition, f.city, f.description, image, moderation, now());
    if (moderation === 'pending') {
      notify.toCoordinators('item_pending', 'New item to review', `${user.name.split(' ')[0]} posted "${f.title}".`, '/console/items');
    }
    return { status: 201, body: { item: db.prepare(`${ITEM_SQL} WHERE i.id = ?`).get(info.lastInsertRowid) } };
  });

  r.add('PATCH', '/api/items/:id', role('donor'), async ({ req, user, params }) => {
    const b = await readJson(req, UPLOAD_LIMIT);
    const item = db.prepare('SELECT * FROM items WHERE id = ? AND donor_id = ?').get(params.id, user.id);
    if (!item || item.status === 'removed') throw new HttpError(404, 'Item not found.');
    const busy = db.prepare("SELECT 1 FROM requests WHERE item_id = ? AND status IN ('pending','approved','completed')").get(item.id);
    if (item.status !== 'available' || busy) throw new HttpError(409, 'You can edit an item only while nobody has requested it.');
    const f = fields(b);

    let image = item.image;
    if (b.image) { dropPhoto(item.image); image = savePhoto(b.image); }
    else if (b.remove_image) { dropPhoto(item.image); image = null; }

    const moderation = config.moderateItems ? 'pending' : 'approved';
    db.prepare(`UPDATE items SET title=?, category=?, quantity=?, condition=?, city=?, description=?, image=?, moderation=?, moderation_note=NULL WHERE id=?`)
      .run(f.title, f.category, f.quantity, f.condition, f.city, f.description, image, moderation, item.id);
    if (moderation === 'pending') {
      notify.toCoordinators('item_pending', 'Item updated, review again', `${user.name.split(' ')[0]} edited "${f.title}".`, '/console/items');
    }
    return { item: db.prepare(`${ITEM_SQL} WHERE i.id = ?`).get(item.id) };
  });

  r.add('DELETE', '/api/items/:id', LOGGED_IN, ({ params, user }) => {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(params.id);
    if (!item || item.status === 'removed') throw new HttpError(404, 'Item not found.');
    if (user.role === 'organization') throw new HttpError(403, 'Your account type cannot do this.');
    if (user.role !== 'coordinator' && item.donor_id !== user.id) throw new HttpError(403, 'This is not your item.');
    if (item.status === 'handed_over') throw new HttpError(400, 'Handed over items stay in the record.');
    tx(() => {
      db.prepare("UPDATE items SET status = 'removed' WHERE id = ?").run(item.id);
      const open = db.prepare("SELECT id, org_user_id FROM requests WHERE item_id = ? AND status IN ('pending','approved')").all(item.id);
      for (const q of open) {
        db.prepare("UPDATE requests SET status = 'cancelled', updated_at = ? WHERE id = ?").run(now(), q.id);
        db.prepare("INSERT INTO messages (request_id, sender_id, kind, body, created_at) VALUES (?,NULL,'system',?,?)")
          .run(q.id, 'This item was removed, so the request was closed.', now());
        notify.create(q.org_user_id, 'request_cancelled', 'Item no longer available', `"${item.title}" was removed, so your request was closed.`, `/request/${q.id}`);
      }
      if (user.role === 'coordinator' && item.donor_id !== user.id) {
        notify.create(item.donor_id, 'item_removed', 'A coordinator removed your item', `"${item.title}" was taken down by a coordinator.`, '/my');
      }
    });
    dropPhoto(item.image);
    return { ok: true };
  });

  r.add('GET', '/api/my/items', role('donor'), ({ user }) => {
    const rows = db.prepare(`${ITEM_SQL} WHERE i.donor_id = ? AND i.status != 'removed' ORDER BY i.created_at DESC`).all(user.id);
    const reqs = db.prepare(REQ_SQL + ' WHERE i.donor_id = ? ORDER BY r.created_at DESC').all(user.id);
    return { items: rows.map((it) => ({ ...it, requests: reqs.filter((q) => q.item_id === it.id) })) };
  });
};

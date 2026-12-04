'use strict';
// Shared SQL and small data helpers used by several route files.
const { db, now } = require('./db');
const { HttpError } = require('./http');

const CATEGORIES = ['Clothes', 'Books', 'Bags', 'Bottles', 'Stationery', 'Toys', 'Footwear', 'Kitchen', 'Other'];
const CONDITIONS = ['Like new', 'Good', 'Usable'];
const ORG_TYPES = ['Orphanage', 'School', 'Old age home', 'NGO', 'Community centre'];

/* ---------- items ---------- */
const ITEM_SQL = `
  SELECT i.id, i.title, i.category, i.quantity, i.condition, i.city, i.description, i.image,
         i.status, i.moderation, i.moderation_note, i.created_at, i.donor_id, u.name AS donor_name
  FROM items i JOIN users u ON u.id = i.donor_id`;

/** What the public may see: first name only, no ids, no moderation details. */
function publicItem(row) {
  const { donor_id, moderation, moderation_note, ...rest } = row;
  return { ...rest, donor_name: String(row.donor_name).split(' ')[0] };
}

const LIVE = "i.moderation = 'approved' AND i.status IN ('available','reserved')";

/* ---------- requests ---------- */
const REQ_SQL = `
  SELECT r.id, r.item_id, r.status, r.message, r.coordinator_note, r.created_at, r.updated_at,
         r.org_user_id, r.donor_confirmed_at, r.org_confirmed_at, r.thanks_note,
         i.title AS item_title, i.image AS item_image, i.category AS item_category,
         i.city AS item_city, i.quantity AS item_quantity, i.donor_id, d.name AS donor_name,
         o.org_name, o.org_type, o.verified AS org_verified, o.city AS org_city,
         (SELECT COUNT(*) FROM messages m WHERE m.request_id = r.id AND m.kind = 'user') AS message_count
  FROM requests r
  JOIN items i ON i.id = r.item_id
  JOIN users d ON d.id = i.donor_id
  JOIN organizations o ON o.user_id = r.org_user_id`;

function requestRow(id) {
  return db.prepare(REQ_SQL + ' WHERE r.id = ?').get(id);
}

/** Loads a request only if this user is allowed to see it. */
function requestFor(user, id) {
  const row = requestRow(id);
  if (!row) throw new HttpError(404, 'Request not found.');
  const ok = user.role === 'coordinator' || row.donor_id === user.id || row.org_user_id === user.id;
  if (!ok) throw new HttpError(403, 'You cannot open this request.');
  return row;
}

function addMessage(requestId, senderId, kind, body) {
  db.prepare('INSERT INTO messages (request_id, sender_id, kind, body, created_at) VALUES (?,?,?,?,?)')
    .run(requestId, senderId, kind, body, now());
}

function touchRequest(id) {
  db.prepare('UPDATE requests SET updated_at = ? WHERE id = ?').run(now(), id);
}

module.exports = {
  CATEGORIES, CONDITIONS, ORG_TYPES, ITEM_SQL, LIVE, REQ_SQL,
  publicItem, requestRow, requestFor, addMessage, touchRequest,
};

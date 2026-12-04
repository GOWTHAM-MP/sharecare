'use strict';
// Requests: an organisation asks for an item, a coordinator approves, both sides confirm the hand over.
const { db, tx, now } = require('../db');
const notify = require('../notify');
const { LOGGED_IN, role } = require('../router');
const { limit } = require('../ratelimit');
const { HttpError, readJson, text, oneOf } = require('../http');
const { REQ_SQL, requestRow, requestFor, addMessage, touchRequest } = require('../models');

const link = (id) => `/request/${id}`;
const first = (name) => String(name).split(' ')[0];

/** Both sides confirmed (or a coordinator overrode): close the request and the item. */
function finishHandover(r) {
  db.prepare("UPDATE requests SET status = 'completed', updated_at = ? WHERE id = ?").run(now(), r.id);
  db.prepare("UPDATE items SET status = 'handed_over' WHERE id = ?").run(r.item_id);
  addMessage(r.id, null, 'system', 'Both sides confirmed the hand over. Thank you for sharing!');
  notify.create(r.donor_id, 'handover_done', 'Hand over complete', `"${r.item_title}" reached ${r.org_name}. Thank you for giving!`, link(r.id));
  notify.create(r.org_user_id, 'handover_done', 'Hand over complete', `"${r.item_title}" is with you now. You can leave a thank-you note for the donor.`, link(r.id));
}

module.exports = (r) => {
  r.add('POST', '/api/requests', role('organization'), async ({ req, user }) => {
    limit('request:' + user.id, 30, 24 * 3600e3, 'You can send up to 30 requests a day.');
    const b = await readJson(req);
    const message = text(b.message, 'Message', 10, 400);
    const item = db.prepare("SELECT * FROM items WHERE id = ? AND moderation = 'approved'").get(Number(b.item_id));
    if (!item || item.status !== 'available') throw new HttpError(400, 'This item is not available any more.');
    const dup = db.prepare("SELECT 1 FROM requests WHERE item_id = ? AND org_user_id = ? AND status IN ('pending','approved')").get(item.id, user.id);
    if (dup) throw new HttpError(409, 'You already requested this item.');

    const id = tx(() => {
      const info = db.prepare('INSERT INTO requests (item_id, org_user_id, message, status, created_at, updated_at) VALUES (?,?,?,?,?,?)')
        .run(item.id, user.id, message, 'pending', now(), now());
      const rid = Number(info.lastInsertRowid);
      addMessage(rid, null, 'system', 'Request sent. A coordinator will review it soon.');
      const orgName = user.org?.org_name || user.name;
      notify.create(item.donor_id, 'request_new', 'Someone asked for your item', `${orgName} requested "${item.title}".`, link(rid));
      notify.toCoordinators('request_new', 'New request to review', `${orgName} requested "${item.title}".`, link(rid));
      return rid;
    });
    return { status: 201, body: { request: requestRow(id) } };
  });

  r.add('GET', '/api/requests', LOGGED_IN, ({ user, query }) => {
    const where = [];
    const args = [];
    if (user.role === 'donor') { where.push('i.donor_id = ?'); args.push(user.id); }
    if (user.role === 'organization') { where.push('r.org_user_id = ?'); args.push(user.id); }
    if (query.status && query.status !== 'all') { where.push('r.status = ?'); args.push(String(query.status)); }
    const sql = REQ_SQL + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY r.updated_at DESC LIMIT 200';
    return { requests: db.prepare(sql).all(...args) };
  });

  r.add('GET', '/api/requests/:id', LOGGED_IN, ({ user, params }) => {
    const row = requestFor(user, Number(params.id));
    const reveal = user.role === 'coordinator' || ['approved', 'completed'].includes(row.status);
    const contacts = {};
    if (reveal) {
      const person = (id) => db.prepare('SELECT name, phone, email, city FROM users WHERE id = ?').get(id);
      if (user.role !== 'donor') contacts.donor = person(row.donor_id);
      if (user.role !== 'organization') contacts.organization = person(row.org_user_id);
    }
    return { request: row, contacts, contactsHidden: !reveal };
  });

  r.add('POST', '/api/requests/:id/status', LOGGED_IN, async ({ req, user, params }) => {
    const b = await readJson(req);
    const row = requestFor(user, Number(params.id));
    const action = oneOf(b.action, ['approve', 'reject', 'cancel', 'confirm'], 'action');
    const note = text(b.note, 'Note', 0, 300, true);
    const t = now();

    tx(() => {
      if (action === 'approve') {
        if (user.role !== 'coordinator') throw new HttpError(403, 'Only a coordinator can approve requests.');
        if (row.status !== 'pending') throw new HttpError(400, 'Only pending requests can be approved.');
        if (!row.org_verified) throw new HttpError(400, 'Verify this organisation before approving.');
        const item = db.prepare('SELECT status FROM items WHERE id = ?').get(row.item_id);
        if (item.status !== 'available') throw new HttpError(400, 'This item is no longer available.');
        db.prepare("UPDATE requests SET status='approved', coordinator_id=?, coordinator_note=?, updated_at=? WHERE id=?").run(user.id, note, t, row.id);
        db.prepare("UPDATE items SET status='reserved' WHERE id=?").run(row.item_id);
        addMessage(row.id, user.id, 'system', `Approved by coordinator ${user.name}. Contact details are now visible. Please arrange pickup or courier here.`);
        notify.create(row.org_user_id, 'request_approved', 'Your request was approved', `You can now chat with the donor about "${row.item_title}". Contact details are visible.`, link(row.id));
        notify.create(row.donor_id, 'request_approved', 'A request was approved', `${row.org_name} will receive "${row.item_title}". Chat is open and contact details are visible.`, link(row.id));
        const others = db.prepare("SELECT id, org_user_id FROM requests WHERE item_id = ? AND id != ? AND status = 'pending'").all(row.item_id, row.id);
        for (const o of others) {
          db.prepare("UPDATE requests SET status='rejected', coordinator_note=?, updated_at=? WHERE id=?").run('This item was given to another organisation.', t, o.id);
          addMessage(o.id, null, 'system', 'This item was given to another organisation.');
          notify.create(o.org_user_id, 'request_rejected', 'Request not selected', `"${row.item_title}" was given to another organisation.`, link(o.id));
        }
      } else if (action === 'reject') {
        if (user.role !== 'coordinator') throw new HttpError(403, 'Only a coordinator can decline requests.');
        if (!['pending', 'approved'].includes(row.status)) throw new HttpError(400, 'This request is already closed.');
        db.prepare("UPDATE requests SET status='rejected', coordinator_id=?, coordinator_note=?, updated_at=? WHERE id=?").run(user.id, note, t, row.id);
        if (row.status === 'approved') db.prepare("UPDATE items SET status='available' WHERE id=?").run(row.item_id);
        addMessage(row.id, user.id, 'system', note ? `Request declined: ${note}` : 'Request declined by the coordinator.');
        notify.create(row.org_user_id, 'request_rejected', 'Request declined', note || `Your request for "${row.item_title}" was declined.`, link(row.id));
        if (row.status === 'approved') notify.create(row.donor_id, 'request_rejected', 'Approval withdrawn', `The request for "${row.item_title}" was withdrawn. It is available again.`, link(row.id));
      } else if (action === 'cancel') {
        if (user.role !== 'organization') throw new HttpError(403, 'Only the organisation can cancel its own request.');
        if (!['pending', 'approved'].includes(row.status)) throw new HttpError(400, 'This request is already closed.');
        db.prepare("UPDATE requests SET status='cancelled', updated_at=? WHERE id=?").run(t, row.id);
        if (row.status === 'approved') db.prepare("UPDATE items SET status='available' WHERE id=?").run(row.item_id);
        addMessage(row.id, user.id, 'system', 'The organisation cancelled this request.');
        if (row.status === 'approved') notify.create(row.donor_id, 'request_cancelled', 'Request cancelled', `${row.org_name} cancelled its request for "${row.item_title}". It is available again.`, link(row.id));
      } else {
        if (row.status !== 'approved') throw new HttpError(400, 'Only approved requests can be confirmed.');
        let donorAt = row.donor_confirmed_at;
        let orgAt = row.org_confirmed_at;
        if (user.role === 'donor') {
          if (donorAt) throw new HttpError(400, 'You already confirmed this.');
          donorAt = t;
        } else if (user.role === 'organization') {
          if (orgAt) throw new HttpError(400, 'You already confirmed this.');
          orgAt = t;
        } else {
          donorAt = donorAt || t; // a coordinator can confirm for both sides
          orgAt = orgAt || t;
        }
        db.prepare('UPDATE requests SET donor_confirmed_at = ?, org_confirmed_at = ?, updated_at = ? WHERE id = ?').run(donorAt, orgAt, t, row.id);
        if (donorAt && orgAt) {
          finishHandover({ ...row, donor_confirmed_at: donorAt, org_confirmed_at: orgAt });
        } else if (user.role === 'donor') {
          addMessage(row.id, user.id, 'system', 'The donor confirmed the item was handed over. Waiting for the organisation to confirm it was received.');
          notify.create(row.org_user_id, 'handover_confirm', 'Please confirm you received it', `${first(row.donor_name)} says "${row.item_title}" was handed over. Confirm if you have it.`, link(row.id));
        } else {
          addMessage(row.id, user.id, 'system', 'The organisation confirmed it received the item. Waiting for the donor to confirm the hand over.');
          notify.create(row.donor_id, 'handover_confirm', 'Please confirm the hand over', `${row.org_name} says it received "${row.item_title}". Confirm to finish.`, link(row.id));
        }
      }
    });
    return { request: requestRow(row.id) };
  });

  r.add('POST', '/api/requests/:id/thanks', role('organization'), async ({ req, user, params }) => {
    const b = await readJson(req);
    const row = requestFor(user, Number(params.id));
    if (row.org_user_id !== user.id) throw new HttpError(403, 'This is not your request.');
    if (row.status !== 'completed') throw new HttpError(400, 'You can say thanks after the hand over is complete.');
    if (row.thanks_note) throw new HttpError(409, 'You already sent a thank-you note.');
    const note = text(b.note, 'Thank-you note', 5, 300);
    db.prepare('UPDATE requests SET thanks_note = ?, updated_at = ? WHERE id = ?').run(note, now(), row.id);
    addMessage(row.id, user.id, 'system', `${row.org_name} said thanks: "${note}"`);
    notify.create(row.donor_id, 'thanks', `${row.org_name} said thank you`, note.slice(0, 160), link(row.id));
    return { request: requestRow(row.id) };
  });

  r.add('GET', '/api/requests/:id/messages', LOGGED_IN, ({ user, params, query }) => {
    requestFor(user, Number(params.id));
    const after = Number(query.after) || 0;
    const rows = db.prepare(`
      SELECT m.id, m.kind, m.body, m.created_at, m.sender_id, u.name AS sender_name, u.role AS sender_role
      FROM messages m LEFT JOIN users u ON u.id = m.sender_id
      WHERE m.request_id = ? AND m.id > ? ORDER BY m.id ASC LIMIT 200`).all(Number(params.id), after);
    return { messages: rows };
  });

  r.add('POST', '/api/requests/:id/messages', LOGGED_IN, async ({ req, user, params }) => {
    limit('chat:' + user.id, 40, 60e3, 'You are sending messages too fast.');
    const b = await readJson(req);
    const row = requestFor(user, Number(params.id));
    if (['rejected', 'cancelled'].includes(row.status)) throw new HttpError(400, 'This request is closed, so chat is turned off.');
    const body = text(b.body, 'Message', 1, 600);
    addMessage(row.id, user.id, 'user', body);
    touchRequest(row.id);
    const coordinatorId = db.prepare('SELECT coordinator_id FROM requests WHERE id = ?').get(row.id).coordinator_id;
    const others = new Set([row.donor_id, row.org_user_id, coordinatorId].filter((id) => id && id !== user.id));
    for (const uid of others) {
      notify.create(uid, 'message', `New message about "${row.item_title}"`, `${first(user.name)}: ${body.slice(0, 140)}`, link(row.id), { coalesce: true });
    }
    return { status: 201, body: { ok: true } };
  });
};

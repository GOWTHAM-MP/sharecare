'use strict';
// Public pages: the organisations directory and thank-you stories.
const { db } = require('../db');
const { PUBLIC } = require('../router');

module.exports = (r) => {
  r.add('GET', '/api/organizations', PUBLIC, () => ({
    organizations: db.prepare(`
      SELECT o.id, o.org_name, o.org_type, o.city, o.about, o.verified, o.created_at,
        (SELECT COUNT(*) FROM requests r WHERE r.org_user_id = o.user_id AND r.status = 'completed') AS received
      FROM organizations o JOIN users u ON u.id = o.user_id
      WHERE u.deleted_at IS NULL
      ORDER BY o.verified DESC, received DESC, o.org_name ASC`).all(),
  }));

  r.add('GET', '/api/stories', PUBLIC, () => ({
    stories: db.prepare(`
      SELECT r.id, r.thanks_note, r.updated_at, i.title, i.image, i.category, i.quantity,
             o.org_name, o.org_type, o.city, d.name AS donor_name
      FROM requests r
      JOIN items i ON i.id = r.item_id
      JOIN users d ON d.id = i.donor_id
      JOIN organizations o ON o.user_id = r.org_user_id
      WHERE r.status = 'completed' AND r.thanks_note IS NOT NULL
      ORDER BY r.updated_at DESC LIMIT 6`).all().map((s) => ({ ...s, donor_name: String(s.donor_name).split(' ')[0] })),
  }));

  r.add('GET', '/api/stats', PUBLIC, () => {
    const n = (sql) => db.prepare(sql).get().n;
    return {
      available: n("SELECT COUNT(*) n FROM items i WHERE i.moderation = 'approved' AND i.status IN ('available','reserved')"),
      handedOver: n("SELECT COUNT(*) n FROM items WHERE status = 'handed_over'"),
      organizations: n('SELECT COUNT(*) n FROM organizations o JOIN users u ON u.id = o.user_id WHERE o.verified = 1 AND u.deleted_at IS NULL'),
      donors: n("SELECT COUNT(*) n FROM users WHERE role = 'donor' AND deleted_at IS NULL"),
    };
  });
};

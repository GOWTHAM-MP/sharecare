'use strict';
// A database created by the first release (schema v1, no user_version) must upgrade without losing data.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { setupEnv } = require('./helpers');

const dir = setupEnv({ SEED_DEMO: '0' });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('upgrades an old database in place', async () => {
  // Build the old database exactly as release 1 did, then add some data
  const { MIGRATIONS } = require('../src/migrations');
  const old = new DatabaseSync(path.join(dir, 'sharecare.db'));
  old.exec(MIGRATIONS[0].up);
  old.exec(`
    INSERT INTO users (id, role, name, email, password_hash, phone, city, created_at) VALUES
      (1, 'coordinator', 'Old Coordinator', 'old-coord@example.org', 'x', '1234567', 'Chennai', '2026-01-01T00:00:00Z'),
      (2, 'donor', 'Old Donor', 'old-donor@example.org', 'x', '1234567', 'Chennai', '2026-01-01T00:00:00Z'),
      (3, 'organization', 'Old Org', 'old-org@example.org', 'x', '1234567', 'Chennai', '2026-01-01T00:00:00Z');
    INSERT INTO organizations (user_id, org_name, org_type, city, about, verified, created_at)
      VALUES (3, 'Old Home', 'Orphanage', 'Chennai', 'An existing organisation.', 1, '2026-01-01T00:00:00Z');
    INSERT INTO items (id, donor_id, title, category, quantity, condition, city, status, created_at)
      VALUES (1, 2, 'Old book set', 'Books', 5, 'Good', 'Chennai', 'available', '2026-01-02T00:00:00Z');
    INSERT INTO requests (item_id, org_user_id, message, status, created_at, updated_at)
      VALUES (1, 3, 'An old request from release one.', 'pending', '2026-01-03T00:00:00Z', '2026-01-03T00:00:00Z');
  `);
  assert.equal(old.prepare('PRAGMA user_version').get().user_version, 0);
  old.close();

  const { createApp } = require('../server');
  const server = createApp();
  await new Promise((r) => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const health = await (await fetch(base + '/healthz')).json();
    assert.equal(health.schema, MIGRATIONS[MIGRATIONS.length - 1].version);

    const { items, total } = await (await fetch(base + '/api/items')).json();
    assert.equal(total, 1, 'old items stay visible: they default to approved');
    assert.equal(items[0].title, 'Old book set');

    const { db } = require('../src/db');
    const request = db.prepare('SELECT * FROM requests WHERE id = 1').get();
    assert.equal(request.status, 'pending');
    assert.equal(request.donor_confirmed_at, null);
    assert.equal(db.prepare('SELECT email_notifications FROM users WHERE id = 2').get().email_notifications, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 3, 'the seed did not run on an existing database');
    for (const table of ['notifications', 'outbox', 'password_resets']) {
      assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(table), table + ' table exists');
    }
  } finally {
    server.close();
  }
});

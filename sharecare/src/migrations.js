'use strict';
// Ordered schema migrations, tracked with SQLite's PRAGMA user_version.
// Add a new entry at the end to change the schema. Never edit one that has shipped.

const MIGRATIONS = [
  {
    version: 1,
    name: 'base schema',
    up: `
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        role TEXT NOT NULL CHECK (role IN ('donor','organization','coordinator')),
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        phone TEXT,
        city TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS organizations (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
        org_name TEXT NOT NULL,
        org_type TEXT NOT NULL,
        city TEXT,
        about TEXT,
        verified INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY,
        donor_id INTEGER NOT NULL REFERENCES users(id),
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 1,
        condition TEXT NOT NULL,
        city TEXT NOT NULL,
        description TEXT,
        image TEXT,
        status TEXT NOT NULL DEFAULT 'available'
          CHECK (status IN ('available','reserved','handed_over','removed')),
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS requests (
        id INTEGER PRIMARY KEY,
        item_id INTEGER NOT NULL REFERENCES items(id),
        org_user_id INTEGER NOT NULL REFERENCES users(id),
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending','approved','rejected','completed','cancelled')),
        coordinator_id INTEGER REFERENCES users(id),
        coordinator_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY,
        request_id INTEGER NOT NULL REFERENCES requests(id),
        sender_id INTEGER REFERENCES users(id),
        kind TEXT NOT NULL DEFAULT 'user',
        body TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_items_status ON items(status, created_at);
      CREATE INDEX IF NOT EXISTS idx_requests_item ON requests(item_id);
      CREATE INDEX IF NOT EXISTS idx_requests_org ON requests(org_user_id);
      CREATE INDEX IF NOT EXISTS idx_messages_request ON messages(request_id, id);
    `,
  },
  {
    version: 2,
    name: 'moderation, two-way hand over, documents, notifications, email, password reset',
    up: `
      ALTER TABLE users ADD COLUMN email_notifications INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE users ADD COLUMN deleted_at TEXT;

      ALTER TABLE organizations ADD COLUMN doc_file TEXT;
      ALTER TABLE organizations ADD COLUMN doc_mime TEXT;

      ALTER TABLE items ADD COLUMN moderation TEXT NOT NULL DEFAULT 'approved'
        CHECK (moderation IN ('pending','approved','rejected'));
      ALTER TABLE items ADD COLUMN moderation_note TEXT;

      ALTER TABLE requests ADD COLUMN donor_confirmed_at TEXT;
      ALTER TABLE requests ADD COLUMN org_confirmed_at TEXT;
      ALTER TABLE requests ADD COLUMN thanks_note TEXT;

      CREATE TABLE notifications (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        link TEXT,
        read_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_notifications_user ON notifications(user_id, id);

      CREATE TABLE outbox (
        id INTEGER PRIMARY KEY,
        to_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        next_at TEXT NOT NULL,
        sent_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_outbox_due ON outbox(sent_at, next_at);

      CREATE TABLE password_resets (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        expires_at INTEGER NOT NULL,
        used_at INTEGER
      );
    `,
  },
];

function migrate(db, log) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  const pending = MIGRATIONS.filter((m) => m.version > current);
  for (const m of pending) {
    db.exec('BEGIN');
    try {
      db.exec(m.up);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec('COMMIT');
      log.info(`Database migrated to v${m.version}: ${m.name}`);
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Migration v${m.version} failed: ${err.message}`);
    }
  }
  return MIGRATIONS[MIGRATIONS.length - 1].version;
}

module.exports = { migrate, MIGRATIONS };

'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const config = require('./config');
const log = require('./log');
const { migrate } = require('./migrations');

const DATA_DIR = config.dataDir;
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');   // public item photos
const PRIVATE_DIR = path.join(DATA_DIR, 'private');  // organisation documents, never served publicly
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'sharecare.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
migrate(db, log);

/** Runs fn inside a transaction. Rolls back if it throws. */
function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const now = () => new Date().toISOString();

module.exports = { db, tx, now, DATA_DIR, UPLOAD_DIR, PRIVATE_DIR };

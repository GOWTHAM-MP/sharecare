'use strict';
// Deletes the local database and uploaded photos so the next start begins fresh.
const fs = require('node:fs');
const path = require('node:path');

const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.rmSync(dir, { recursive: true, force: true });
console.log('Removed', dir, '- start the server again to create fresh data.');

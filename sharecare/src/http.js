'use strict';
// HTTP helpers: errors, JSON bodies, input validation and safe file saving.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const JSON_LIMIT = 100_000;      // normal requests
const UPLOAD_LIMIT = 6_000_000;  // requests that carry a photo or document

function readJson(req, limit = JSON_LIMIT) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'That request is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(body && typeof body === 'object' && !Array.isArray(body) ? body : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

/* ---------- validation ---------- */
function text(value, label, min, max, optional = false) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v && optional) return '';
  if (v.length < min || v.length > max) throw new HttpError(400, `${label} must be ${min} to ${max} characters.`);
  return v;
}

function oneOf(value, list, label) {
  if (!list.includes(value)) throw new HttpError(400, `Choose a valid ${label}.`);
  return value;
}

function int(value, label, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${label} must be between ${min} and ${max}.`);
  return n;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function email(value) {
  const v = text(value, 'Email', 5, 120).toLowerCase();
  if (!EMAIL_RE.test(v)) throw new HttpError(400, 'Enter a valid email address.');
  return v;
}

function password(value) {
  const v = typeof value === 'string' ? value : '';
  if (v.length < 8 || v.length > 100 || !/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) {
    throw new HttpError(400, 'Password needs 8 or more characters, with a letter and a number.');
  }
  return v;
}

function phone(value) {
  const v = text(value, 'Phone', 7, 20);
  if (!/^[0-9+\-\s()]+$/.test(v)) throw new HttpError(400, 'Enter a valid phone number.');
  return v;
}

/* ---------- files ---------- */
// Checks the first bytes of the file, so a renamed or fake file is rejected.
const SIGNATURES = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
};
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };

function saveDataUrl(dataUrl, { dir, allow, maxBytes }) {
  const head = /^data:([\w.+-]+\/[\w.+-]+);base64,/.exec(String(dataUrl).slice(0, 120));
  if (!head || !allow.includes(head[1])) {
    throw new HttpError(400, allow.includes('application/pdf') ? 'Upload a JPEG, PNG, WebP or PDF file.' : 'Photo must be a JPEG, PNG or WebP image.');
  }
  const b64 = String(dataUrl).slice(head[0].length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new HttpError(400, 'That file could not be read.');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > maxBytes) throw new HttpError(413, `File is larger than ${Math.round(maxBytes / 1_000_000)} MB.`);
  if (!SIGNATURES[head[1]](buf)) throw new HttpError(400, 'That file does not look like a real ' + head[1].split('/')[1].toUpperCase() + '.');
  const file = crypto.randomUUID() + EXT[head[1]];
  fs.writeFileSync(path.join(dir, file), buf);
  return { file, mime: head[1] };
}

function removeFile(dir, file) {
  if (!file) return;
  try { fs.unlinkSync(path.join(dir, path.basename(file))); } catch { /* already gone */ }
}

module.exports = {
  HttpError, readJson, JSON_LIMIT, UPLOAD_LIMIT,
  text, oneOf, int, email, password, phone, saveDataUrl, removeFile,
};

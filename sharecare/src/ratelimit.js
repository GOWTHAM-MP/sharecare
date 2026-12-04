'use strict';
// Sliding-window rate limiter kept in memory. Fine for one server.
const { HttpError } = require('./http');

const buckets = new Map();

function recent(key, windowMs) {
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  buckets.set(key, list);
  return list;
}

/** Counts this call and throws 429 when the key is over its limit. */
function limit(key, max, windowMs, message = 'Too many requests. Please slow down and try again soon.') {
  const list = recent(key, windowMs);
  if (list.length >= max) throw new HttpError(429, message);
  list.push(Date.now());
}

/** Reads the count without adding to it (used with record() for failed logins). */
function exceeded(key, max, windowMs, message) {
  if (recent(key, windowMs).length >= max) throw new HttpError(429, message || 'Too many attempts. Try again in a few minutes.');
}
function record(key) {
  const list = buckets.get(key) || [];
  list.push(Date.now());
  buckets.set(key, list);
}

function reset() { buckets.clear(); }

const sweep = setInterval(() => {
  const cutoff = Date.now() - 24 * 3600 * 1000;
  for (const [key, list] of buckets) if (!list.length || list[list.length - 1] < cutoff) buckets.delete(key);
}, 10 * 60 * 1000);
sweep.unref();

module.exports = { limit, exceeded, record, reset };

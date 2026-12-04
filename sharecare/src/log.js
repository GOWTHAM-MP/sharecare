'use strict';
// Tiny structured logger. JSON lines in production, readable lines in development.
const config = require('./config');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
const threshold = LEVELS[config.logLevel] ?? LEVELS.info;

function emit(level, msg, fields) {
  if (LEVELS[level] < threshold) return;
  const time = new Date().toISOString();
  let line;
  if (config.production) {
    line = JSON.stringify({ time, level, msg, ...fields });
  } else {
    const extra = fields && Object.keys(fields).length ? ' ' + JSON.stringify(fields) : '';
    line = `${time.slice(11, 19)} ${level.toUpperCase().padEnd(5)} ${msg}${extra}`;
  }
  (level === 'error' ? console.error : console.log)(line);
}

module.exports = {
  debug: (m, f) => emit('debug', m, f),
  info: (m, f) => emit('info', m, f),
  warn: (m, f) => emit('warn', m, f),
  error: (m, f) => emit('error', m, f),
};

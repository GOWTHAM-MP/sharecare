'use strict';
// All settings come from environment variables. See .env.example for the full list.
const path = require('node:path');

// Optional .env file in the project root (Node's built-in loader; real environment variables win).
try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* no .env file, that is fine */ }

const env = process.env;
const flag = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return !['0', 'false', 'no', 'off'].includes(String(value).toLowerCase());
};

const port = Number(env.PORT) || 3000;

module.exports = {
  port,
  production: env.NODE_ENV === 'production',
  dataDir: env.DATA_DIR || path.join(__dirname, '..', 'data'),
  baseUrl: (env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  logLevel: env.LOG_LEVEL || 'info',
  trustProxy: flag(env.TRUST_PROXY, false),

  seedDemo: flag(env.SEED_DEMO, true),
  adminEmail: env.ADMIN_EMAIL || 'coordinator@sharecare.demo',
  adminPassword: env.ADMIN_PASSWORD || 'Coordinator@123',
  usingDefaultAdminPassword: !env.ADMIN_PASSWORD,

  // Product rules
  moderateItems: flag(env.MODERATE_ITEMS, true),
  requireOrgDocument: flag(env.REQUIRE_ORG_DOCUMENT, true),

  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || (flag(env.SMTP_SECURE, false) ? 465 : 587),
    secure: flag(env.SMTP_SECURE, false), // true = implicit TLS (port 465)
    starttls: flag(env.SMTP_STARTTLS, true),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM || 'ShareCare <no-reply@sharecare.local>',
  },
};

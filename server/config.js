import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const flag = (value, fallback) =>
  value === undefined || value === '' ? fallback : ['1', 'true', 'yes'].includes(value.toLowerCase());

/** Reads configuration from environment variables. Every value has a safe default. */
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const port = Number(env.PORT || 3000);
  return {
    production,
    port,
    appUrl: (env.APP_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/$/, ''),
    trustProxy: flag(env.TRUST_PROXY, false),
    dbPath: env.DB_PATH || path.join(ROOT, 'data', 'dasom.db'),
    uploadDir: env.UPLOAD_DIR || path.join(ROOT, 'uploads'),
    currency: (env.CURRENCY || 'KES').toUpperCase(),
    adminEmail: (env.ADMIN_EMAIL || 'admin@dasom-technologies.local').toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD || '',
    // Sample sales data and the instant "test payment" are off in production unless switched on.
    seedDemo: flag(env.SEED_DEMO, !production),
    demoPayments: flag(env.DEMO_PAYMENTS, !production),
    smtp: {
      host: env.SMTP_HOST || '',
      port: Number(env.SMTP_PORT || 587),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.MAIL_FROM || env.SMTP_USER || '',
    },
    openai: {
      apiKey: env.OPENAI_API_KEY || '',
      model: env.OPENAI_MODEL || 'gpt-6-luna',
      baseUrl: (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    },
    stripe: {
      secretKey: env.STRIPE_SECRET_KEY || '',
      baseUrl: (env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, ''),
    },
  };
}

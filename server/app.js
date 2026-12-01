import path from 'node:path';
import express from 'express';
import { openDatabase } from './db.js';
import { createAuth } from './auth.js';
import { createMailer } from './mail.js';
import { createAssistant } from './ai.js';
import { createStripe } from './orders.js';
import { seed } from './seed.js';
import { HttpError } from './lib.js';
import { ROOT } from './config.js';
import { publicRoutes } from './routes/public.js';
import { accountRoutes } from './routes/account.js';
import { adminRoutes } from './routes/admin.js';

export async function createApp(config, { log } = {}) {
  const db = openDatabase(config.dbPath);
  await seed(db, config, log);
  const ctx = {
    db,
    config,
    auth: createAuth(db, config),
    mailer: createMailer(db, config),
    assistant: createAssistant(db, config),
    stripe: createStripe(config),
  };

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    next();
  });

  const api = express.Router();
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Browsers cannot add this header cross-site without permission, which blocks forged requests.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Requested-With') !== 'dasom-app') {
      return next(new HttpError(403, 'Request blocked. Reload the page and try again.'));
    }
    next();
  });
  // Product images arrive as base64, so only that route accepts a large body.
  api.use('/admin/products', express.json({ limit: '3mb' }));
  api.use(express.json({ limit: '100kb' }));
  api.use((req, _res, next) => {
    req.body ??= {};
    next();
  });
  api.use(ctx.auth.attachUser);
  api.use('/admin', adminRoutes(ctx));
  api.use(publicRoutes(ctx));
  api.use(accountRoutes(ctx));
  api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')));
  app.use('/api', api);

  const fontDirs = ['bricolage-grotesque', 'instrument-sans'];
  for (const font of fontDirs) {
    app.use(`/fonts/${font}`, express.static(path.join(ROOT, 'node_modules/@fontsource-variable', font, 'files'), { maxAge: '30d' }));
  }
  app.use('/uploads', express.static(config.uploadDir, { maxAge: '7d', index: false }));
  app.use(express.static(path.join(ROOT, 'public'), { index: false }));
  app.get(/.*/, (req, res, next) => {
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(ROOT, 'public', 'index.html'));
  });

  app.use((error, _req, res, _next) => {
    const status = error.status || error.statusCode || 500;
    if (status >= 500 && !(error instanceof HttpError)) console.error(error);
    const message =
      error instanceof HttpError ? error.message
      : status === 413 ? 'That upload is too large.'
      : status < 500 ? 'The request could not be read.'
      : 'Something went wrong on our side. Try again.';
    res.status(status).json({ error: message, fields: error.fields });
  });

  return { app, ctx };
}

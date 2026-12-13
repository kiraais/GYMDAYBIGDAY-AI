import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { api, authenticate } from './api.js';
import { result } from './data.js';
import { InputError } from './validation.js';
import { publicConfig } from './supabase.js';
import { setupLiveReload } from './live-reload.js';
import { requestReset } from './recovery.js';

export function createApp({ liveReload = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.RENDER === 'true') app.set('trust proxy', 1);

  const config = publicConfig();
  if (!config) {
    const missing = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'].filter(name => !process.env[name]);
    console.error('[recovery]', missing.length ? 'Missing ' + missing.join(', ') : 'Invalid SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY');
  }
  app.use(helmet({
    strictTransportSecurity: process.env.NODE_ENV === 'production' ? undefined : false,
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
      connectSrc: ["'self'", ...(config ? [config.url] : [])],
      imgSrc: ["'self'", 'data:'], objectSrc: ["'none'"], frameAncestors: ["'none'"],
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
    } },
  }));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.get('/health/database', authenticate, async (req, res) => {
    const exercise = await result(req.db.from('exercises').select('slug').eq('slug', 'bodyweight-squat').maybeSingle());
    res.status(exercise ? 200 : 503).json({ status: exercise ? 'ok' : 'unavailable' });
  });
  app.get('/api/config', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!config) throw new InputError('Supabase is not configured. Set the project URL and publishable key.', 503);
    res.json(config);
  });
  app.post('/api/forgot-password', rateLimit({
    windowMs: process.env.RESET_TEST_MODE === 'true' ? 5000 : 60000, limit: 5, legacyHeaders: false,
    message: { error: 'Too many reset requests. Please retry shortly.' },
  }), express.json({ limit: '2kb' }), requestReset);
  app.use('/api', rateLimit({
    windowMs: 60000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many requests. Try again in a minute.' },
  }), express.json({ limit: '64kb' }), api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Route not found.' }));

  const vendorFiles = {
    'bootstrap.css': 'bootstrap/dist/css/bootstrap.min.css',
    'supabase.js': '@supabase/supabase-js/dist/umd/supabase.js',
    'chart.js': 'chart.js/dist/chart.umd.js',
  };
  for (const [asset, file] of Object.entries(vendorFiles)) {
    app.get('/vendor/' + asset, (req, res) => res.sendFile(
      fileURLToPath(new URL('../node_modules/' + file, import.meta.url)),
    ));
  }
  const publicDirectory = new URL('../public/', import.meta.url);
  if (liveReload) setupLiveReload(app, publicDirectory);
  app.use(express.static(fileURLToPath(publicDirectory), liveReload ? { etag: false, lastModified: false, cacheControl: false,
    setHeaders: res => res.setHeader('Cache-Control', 'no-store'),
  } : undefined));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error instanceof InputError ? error.status
      : error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' ? 400
        : error.status === 404 ? 404 : 500;
    const message = error instanceof InputError ? error.message
      : status === 413 ? 'Request is too large.' : status === 400 ? 'Invalid JSON.'
        : status === 404 ? 'Resource not found.' : 'The request could not be completed.';
    res.status(status).json({ error: message });
  });
  return app;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const liveReload = process.argv.includes('--dev');
  const port = Number(liveReload ? process.env.DEV_PORT || 3001 : process.env.PORT || 3000);
  createApp({ liveReload }).listen(port, liveReload ? '127.0.0.1' : '0.0.0.0', error => {
    if (error) {
      console.error('Unable to listen on port ' + port + ' (' + error.code + ').');
      process.exitCode = 1;
      return;
    }
    console.log(liveReload ? 'Local preview with live reload at http://localhost:' + port : 'Listening on port ' + port);
  });
}

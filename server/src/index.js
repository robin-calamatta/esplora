import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db.js';
import account from './routes/account.js';
import deals from './routes/deals.js';
import social from './routes/social.js';
import feed from './routes/feed.js';
import { startScheduler } from './engine/scheduler.js';

const app = express();
app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);
// COOP must allow popups for the Google sign-in window
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' } }));
app.use(compression({ filter: (req, res) => !req.path.endsWith('/stream') && compression.filter(req, res) }));
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') || true }));
app.use(express.json({ limit: '200kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' })); // Google redirect sign-in posts a form

app.get('/healthz', (req, res) => {
  try { db.prepare('SELECT 1').get(); res.json({ ok: true, version: process.env.npm_package_version || '1.0.0', time: new Date().toISOString() }); }
  catch (e) { res.status(503).json({ ok: false, error: e.message }); }
});
// Key rate limits on the real visitor IP. Behind Cloudflare that's CF-Connecting-IP; otherwise the proxy-resolved req.ip.
const clientKey = (req) => req.headers['cf-connecting-ip'] || req.ip;
const limiter = (windowMs, limit) => rateLimit({ windowMs, limit, keyGenerator: clientKey, standardHeaders: 'draft-7', legacyHeaders: false, validate: false });
app.use('/api/auth', limiter(15 * 60e3, 40));
app.use('/api', limiter(60e3, 300));
app.use('/api', account, deals, social, feed);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the built PWA (single deployable)
if (fs.existsSync(config.webDist)) {
  app.use(express.static(config.webDist, {
    setHeaders: (res, file) => {
      if (file.endsWith('sw.js') || file.endsWith('.webmanifest') || file.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      else if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }));
  app.get('*', (req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
}

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

app.listen(config.port, () => {
  console.log(`Esplora running on :${config.port}  (demo mode: ${config.demoMode})`);
  startScheduler();
});

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));

export const config = {
  port: num(process.env.PORT, 8080),
  publicUrl: process.env.PUBLIC_URL || 'http://localhost:8080',
  dbPath: process.env.DB_PATH || path.resolve(here, '../data/esplora.db'),
  jwtSecret: process.env.JWT_SECRET || '',
  webDist: process.env.WEB_DIST || path.resolve(here, '../../web/dist'),
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
  vapidPublic: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivate: process.env.VAPID_PRIVATE_KEY || '',
  // Google sign-in (OAuth client ID of type 'Web application'). Blank = button hidden.
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  adminToken: process.env.ADMIN_TOKEN || '',
  // Which proxy hops to trust for the client IP (Cloudflare → Traefik/Coolify → app are all private hops)
  trustProxy: process.env.TRUST_PROXY || 'loopback, linklocal, uniquelocal',

  // When true, a sample-data source runs so the app is usable before any API keys are set.
  // Sample deals are always labelled "Sample" in the UI.
  demoMode: bool(process.env.DEMO_MODE, true),
  engineEnabled: bool(process.env.ENGINE_ENABLED, true),

  keys: {
    ticketmaster: process.env.TICKETMASTER_API_KEY || '',
    seatgeek: process.env.SEATGEEK_CLIENT_ID || '',
    travelpayouts: process.env.TRAVELPAYOUTS_TOKEN || '',
    travelpayoutsMarker: process.env.TRAVELPAYOUTS_MARKER || '',
    duffel: process.env.DUFFEL_ACCESS_TOKEN || '',
    liteapi: process.env.LITEAPI_KEY || '',
  },

  // JSON array: [{"url":"https://…/feed","category":"flight","name":"Some deal blog"}]
  rssFeeds: (() => { try { return JSON.parse(process.env.DEAL_FEEDS || '[]'); } catch { return []; } })(),

  // Built-in deal-news feeds for cruises, packages, hotels and flights (Google News search feeds). Set DEFAULT_FEEDS=false to turn off.
  defaultFeeds: bool(process.env.DEFAULT_FEEDS, true),

  // minutes between runs per provider
  intervals: {
    demo: num(process.env.INTERVAL_DEMO, 10),
    ticketmaster: num(process.env.INTERVAL_TICKETMASTER, 60),
    seatgeek: num(process.env.INTERVAL_SEATGEEK, 60),
    travelpayouts: num(process.env.INTERVAL_TRAVELPAYOUTS, 120),
    duffel: num(process.env.INTERVAL_DUFFEL, 180),
    liteapi: num(process.env.INTERVAL_LITEAPI, 180),
    rss: num(process.env.INTERVAL_RSS, 30),
  },
};

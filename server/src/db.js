import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_color TEXT NOT NULL DEFAULT '#ff6b4a',
  bio TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city TEXT DEFAULT '',
  country TEXT DEFAULT '',
  lat REAL, lon REAL,
  radius_km INTEGER NOT NULL DEFAULT 50,
  home_airport TEXT DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'CAD',
  date_from TEXT, date_to TEXT,
  audience TEXT NOT NULL DEFAULT 'any',            -- any|solo|couple|family|group
  categories TEXT NOT NULL DEFAULT '["flight","hotel","package","cruise","event","restaurant","free"]',
  genres TEXT NOT NULL DEFAULT '[]',
  keywords TEXT NOT NULL DEFAULT '[]',
  min_discount INTEGER NOT NULL DEFAULT 25,        -- % below normal price that counts as "really low"
  max_prices TEXT NOT NULL DEFAULT '{}',           -- {"flight":300,"hotel":120,...}
  notify_free INTEGER NOT NULL DEFAULT 1,
  push_per_hour INTEGER NOT NULL DEFAULT 4,
  quiet_start INTEGER, quiet_end INTEGER           -- hours 0-23 local to server TZ
);

CREATE TABLE IF NOT EXISTS push_subs (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS friendships (
  id INTEGER PRIMARY KEY,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',          -- pending|accepted
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(requester_id, addressee_id)
);

CREATE TABLE IF NOT EXISTS groups_ (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '✈️',
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  watch_categories TEXT NOT NULL DEFAULT '[]',
  watch_keywords TEXT NOT NULL DEFAULT '[]',
  watch_max_price REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id INTEGER NOT NULL REFERENCES groups_(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited',          -- invited|member
  invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(group_id, user_id)
);

CREATE TABLE IF NOT EXISTS watches (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                              -- route|keyword
  origin TEXT, destination TEXT,
  date_from TEXT, date_to TEXT,
  keyword TEXT, category TEXT,
  max_price REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  price_key TEXT NOT NULL,
  category TEXT NOT NULL,                          -- flight|hotel|package|cruise|event|restaurant|free
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  url TEXT DEFAULT '',
  image TEXT DEFAULT '',
  price REAL, currency TEXT DEFAULT 'CAD',
  original_price REAL,
  baseline REAL,
  discount_pct REAL NOT NULL DEFAULT 0,
  score REAL NOT NULL DEFAULT 0,
  is_free INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0,
  city TEXT DEFAULT '', lat REAL, lon REAL,
  origin TEXT, destination TEXT,
  starts_at TEXT, ends_at TEXT,
  audience TEXT NOT NULL DEFAULT '[]',
  genres TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  posted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  first_seen TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  UNIQUE(source, external_id)
);
CREATE INDEX IF NOT EXISTS deals_cat ON deals(category, score DESC);
CREATE INDEX IF NOT EXISTS deals_seen ON deals(last_seen);

CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY,
  price_key TEXT NOT NULL,
  price REAL NOT NULL,
  observed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ph_key ON price_history(price_key, observed_at DESC);

CREATE TABLE IF NOT EXISTS deal_notified (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  price REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, deal_id)
);

CREATE TABLE IF NOT EXISTS saved_deals (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, deal_id)
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  venue TEXT DEFAULT '', city TEXT DEFAULT '',
  event_date TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  price REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CAD',
  reason TEXT DEFAULT '',                          -- cant_attend|extra|free_giveaway|other
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'available',        -- available|pending|claimed
  claimed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                              -- share|claimed|ticket|text
  deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
  ticket_id INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
  group_id INTEGER REFERENCES groups_(id) ON DELETE CASCADE,
  visibility TEXT NOT NULL DEFAULT 'friends',      -- public|friends|group
  body TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS posts_time ON posts(created_at DESC);

CREATE TABLE IF NOT EXISTS likes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(post_id, user_id)
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS msg_pair ON messages(from_id, to_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  url TEXT DEFAULT '',
  data TEXT DEFAULT '{}',
  pushed INTEGER NOT NULL DEFAULT 0,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS notif_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS provider_runs (
  provider TEXT PRIMARY KEY,
  last_run TEXT, last_ok TEXT, last_error TEXT,
  items INTEGER DEFAULT 0
);
`);

// ---- lightweight migrations for existing databases ----
const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
if (!cols('users').includes('google_sub')) db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT');
if (!cols('users').includes('has_password')) db.exec('ALTER TABLE users ADD COLUMN has_password INTEGER NOT NULL DEFAULT 1');
if (!cols('deals').includes('meta')) db.exec("ALTER TABLE deals ADD COLUMN meta TEXT NOT NULL DEFAULT '{}'");
if (!cols('deals').includes('country')) db.exec("ALTER TABLE deals ADD COLUMN country TEXT DEFAULT ''");
if (!cols('prefs').includes('adults')) db.exec('ALTER TABLE prefs ADD COLUMN adults INTEGER NOT NULL DEFAULT 1');
if (!cols('prefs').includes('children')) db.exec("ALTER TABLE prefs ADD COLUMN children TEXT NOT NULL DEFAULT '[]'"); // child ages, e.g. [8, 3]
if (!cols('prefs').includes('nearby_airports')) db.exec('ALTER TABLE prefs ADD COLUMN nearby_airports INTEGER NOT NULL DEFAULT 0');
if (!cols('prefs').includes('destinations')) db.exec("ALTER TABLE prefs ADD COLUMN destinations TEXT NOT NULL DEFAULT '[]'");
if (!cols('watches').includes('price_key')) db.exec('ALTER TABLE watches ADD COLUMN price_key TEXT');
if (!cols('watches').includes('deal_id')) db.exec('ALTER TABLE watches ADD COLUMN deal_id INTEGER');
if (!cols('prefs').includes('anywhere')) db.exec('ALTER TABLE prefs ADD COLUMN anywhere INTEGER NOT NULL DEFAULT 1');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_google ON users(google_sub) WHERE google_sub IS NOT NULL');

export const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value;
export const setSetting = (k, v) =>
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);

export const J = {
  parse(s, fallback) { try { return s == null ? fallback : JSON.parse(s); } catch { return fallback; } },
  str: (v) => JSON.stringify(v ?? null),
};

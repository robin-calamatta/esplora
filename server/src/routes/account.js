import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db, J } from '../db.js';
import { sign, requireAuth, publicUser } from '../auth.js';
import { vapidPublicKey, notify, attachStream } from '../notify.js';
import { wrap, parse, bad, clearParty, partyFor } from './helpers.js';
import { config } from '../config.js';
import { verifyGoogleCredential, userFromGoogle } from '../google.js';
import { nearestAirport, currencyFor } from '../airports.js';
import { kickSoon, refreshForParty } from '../engine/scheduler.js';

const r = Router();
const COLORS = ['#ff6b4a', '#2fb5a3', '#6c63ff', '#f5a524', '#e8508f', '#2d9cdb', '#7bc96f'];

r.post('/auth/register', wrap(async (req, res) => {
  const b = parse(z.object({
    email: z.string().email(), password: z.string().min(8),
    name: z.string().min(1).max(60), handle: z.string().regex(/^[a-z0-9_]{3,20}$/i, '3–20 letters, numbers or _'),
  }), req.body, res); if (!b) return;
  if (db.prepare('SELECT 1 FROM users WHERE email=? OR handle=?').get(b.email, b.handle)) return bad(res, 'That email or handle is taken', 409);
  const hash = await bcrypt.hash(b.password, 11);
  const info = db.prepare('INSERT INTO users(email,handle,name,password_hash,avatar_color) VALUES(?,?,?,?,?)')
    .run(b.email, b.handle, b.name, hash, COLORS[Math.floor(Math.random() * COLORS.length)]);
  db.prepare('INSERT INTO prefs(user_id, radius_km, min_discount) VALUES(?, 100, 20)').run(info.lastInsertRowid);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid);
  res.json({ token: sign(user), user: publicUser(user) });
}));

r.post('/auth/login', wrap(async (req, res) => {
  const { email = '', password = '' } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email=? OR handle=?').get(email, email);
  if (user && !user.has_password) return bad(res, 'This account uses “Continue with Google”. Sign in with Google, then set a password in Settings if you want one.', 401);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return bad(res, 'Wrong email or password', 401);
  res.json({ token: sign(user), user: publicUser(user) });
}));

// ---- Google sign-in ----
r.get('/auth/config', (req, res) => res.json({ google_client_id: config.googleClientId || null }));

// Popup flow: the browser gets an ID token from Google and posts it here
r.post('/auth/google', wrap(async (req, res) => {
  try {
    const payload = await verifyGoogleCredential(String(req.body?.credential || ''));
    const { user, created } = await userFromGoogle(payload);
    res.json({ token: sign(user), user: publicUser(user), created });
  } catch (e) { bad(res, e.message, e.status || 400); }
}));

// Redirect flow (used by installed PWAs where popups are unreliable): Google POSTs a form here
r.post('/auth/google/redirect', wrap(async (req, res) => {
  const cookie = Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]));
  if (!req.body?.g_csrf_token || req.body.g_csrf_token !== cookie.g_csrf_token) return res.redirect(303, '/?auth_error=csrf');
  try {
    const { user, created } = await userFromGoogle(await verifyGoogleCredential(String(req.body.credential || '')));
    res.redirect(303, `/${created ? 'settings?welcome=1' : ''}#auth=${encodeURIComponent(sign(user))}`);
  } catch (e) { res.redirect(303, `/?auth_error=${encodeURIComponent(e.message)}`); }
}));

r.use(requireAuth);

r.get('/me', (req, res) => {
  const p = db.prepare('SELECT * FROM prefs WHERE user_id=?').get(req.user.id);
  res.json({ user: req.user, prefs: prefsOut(p), push_devices: db.prepare('SELECT COUNT(*) c FROM push_subs WHERE user_id=?').get(req.user.id).c });
});

// Delete account and everything attached to it (friends, posts, messages, tickets, groups you own)
r.delete('/me', wrap(async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (u.has_password ? !(await bcrypt.compare(String(req.body?.password || ''), u.password_hash)) : req.body?.confirm !== 'DELETE')
    return bad(res, u.has_password ? 'Password is incorrect' : 'Type DELETE to confirm', 401);
  db.prepare('DELETE FROM groups_ WHERE owner_id=?').run(u.id);
  db.prepare("DELETE FROM deals WHERE source='community' AND posted_by=?").run(u.id); // their posted deals go with them
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  res.json({ ok: true });
}));

r.patch('/me', wrap(async (req, res) => {
  const b = parse(z.object({
    name: z.string().min(1).max(60).optional(), bio: z.string().max(200).optional(),
    handle: z.string().regex(/^[a-z0-9_]{3,20}$/i, 'Handle: 3–20 letters, numbers or _').optional(),
    new_password: z.string().min(8, 'Password must be at least 8 characters').optional(), current_password: z.string().optional(),
  }), req.body, res); if (!b) return;
  if (b.handle && db.prepare('SELECT 1 FROM users WHERE handle=? AND id!=?').get(b.handle, req.user.id)) return bad(res, 'That handle is taken', 409);
  if (b.new_password) {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (u.has_password && !(await bcrypt.compare(b.current_password || '', u.password_hash))) return bad(res, 'Current password is incorrect', 401);
    db.prepare('UPDATE users SET password_hash=?, has_password=1 WHERE id=?').run(await bcrypt.hash(b.new_password, 11), u.id);
  }
  if (b.name) db.prepare('UPDATE users SET name=? WHERE id=?').run(b.name, req.user.id);
  if (b.handle) db.prepare('UPDATE users SET handle=? WHERE id=?').run(b.handle, req.user.id);
  if (b.bio !== undefined) db.prepare('UPDATE users SET bio=? WHERE id=?').run(b.bio, req.user.id);
  res.json({ ok: true });
}));

const CATS = ['flight', 'hotel', 'package', 'cruise', 'event', 'restaurant', 'free'];
r.put('/prefs', (req, res) => {
  const b = parse(z.object({
    city: z.string().max(80).optional(), country: z.string().max(2).optional(),
    lat: z.number().nullable().optional(), lon: z.number().nullable().optional(),
    radius_km: z.number().int().min(1).max(500).optional(), home_airport: z.string().max(3).optional(),
    currency: z.string().length(3).optional(), date_from: z.string().nullable().optional(), date_to: z.string().nullable().optional(),
    audience: z.enum(['any', 'solo', 'couple', 'family', 'group']).optional(),
    categories: z.array(z.enum(CATS)).optional(), genres: z.array(z.string().max(30)).max(30).optional(),
    keywords: z.array(z.string().max(40)).max(30).optional(), min_discount: z.number().int().min(0).max(90).optional(),
    max_prices: z.record(z.number().nonnegative()).optional(), notify_free: z.boolean().optional(),
    push_per_hour: z.number().int().min(0).max(30).optional(),
    quiet_start: z.number().int().min(0).max(23).nullable().optional(), quiet_end: z.number().int().min(0).max(23).nullable().optional(),
    destinations: z.array(z.object({ city: z.string().max(80), country: z.string().max(2).optional(), region: z.string().max(80).optional(),
      lat: z.number(), lon: z.number(), radius_km: z.number().int().min(5).max(500).default(50) })).max(15).optional(),
    anywhere: z.boolean().optional(),
    adults: z.number().int().min(1).max(9).optional(), children: z.array(z.number().int().min(0).max(17)).max(8).optional(),
    nearby_airports: z.boolean().optional(),
  }), req.body, res); if (!b) return;
  const cols = Object.keys(b);
  if (cols.length) {
    const vals = cols.map((c) => (Array.isArray(b[c]) || (b[c] && typeof b[c] === 'object') ? J.str(b[c])
      : typeof b[c] === 'boolean' ? Number(b[c]) : c === 'home_airport' || c === 'country' || c === 'currency' ? b[c]?.toUpperCase() : b[c]));
    db.prepare(`UPDATE prefs SET ${cols.map((c) => `${c}=?`).join(',')} WHERE user_id=?`).run(...vals, req.user.id);
  }
  fillLocationDefaults(req.user.id, { airport: true });
  if (cols.includes('adults') || cols.includes('children')) {
    clearParty(req.user.id);
    refreshForParty(db.prepare('SELECT * FROM prefs WHERE user_id=?').get(req.user.id), partyFor(req.user.id)).catch(() => {});
  }
  if (cols.some((c) => ['lat', 'lon', 'city', 'home_airport', 'radius_km', 'destinations', 'anywhere'].includes(c))) kickSoon();
  res.json({ prefs: prefsOut(db.prepare('SELECT * FROM prefs WHERE user_id=?').get(req.user.id)) });
});

/** Fill sensible defaults from the saved location: nearest airport (if none set) and optionally currency. */
function fillLocationDefaults(uid, { airport = true, currency = false } = {}) {
  const p = db.prepare('SELECT * FROM prefs WHERE user_id=?').get(uid);
  if (!p || p.lat == null) return p;
  if (airport && !p.home_airport) {
    const a = nearestAirport(p.lat, p.lon);
    if (a) db.prepare('UPDATE prefs SET home_airport=? WHERE user_id=?').run(a.code, uid);
  }
  if (currency) { const c = currencyFor(p.country); if (c) db.prepare('UPDATE prefs SET currency=? WHERE user_id=?').run(c, uid); }
  return db.prepare('SELECT * FROM prefs WHERE user_id=?').get(uid);
}

// One-tap setup from the phone's location: city, country, position, nearest airport, currency, 100 km radius
r.post('/prefs/auto', (req, res) => {
  const b = parse(z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180),
    city: z.string().max(80).optional(), country: z.string().max(2).optional() }), req.body, res); if (!b) return;
  const cur = db.prepare('SELECT radius_km FROM prefs WHERE user_id=?').get(req.user.id);
  db.prepare(`UPDATE prefs SET lat=?, lon=?, city=COALESCE(NULLIF(?, ''), city), country=COALESCE(NULLIF(?, ''), country),
    home_airport='', radius_km=? WHERE user_id=?`)
    .run(+b.lat.toFixed(4), +b.lon.toFixed(4), b.city || '', (b.country || '').toUpperCase(), Math.max(cur?.radius_km || 0, 100), req.user.id);
  const p = fillLocationDefaults(req.user.id, { airport: true, currency: true });
  const a = nearestAirport(p.lat, p.lon);
  kickSoon();
  res.json({ prefs: prefsOut(p), airport_km: a?.km ?? null });
});

function prefsOut(p) {
  return p && { ...p, categories: J.parse(p.categories, []), genres: J.parse(p.genres, []), keywords: J.parse(p.keywords, []),
    max_prices: J.parse(p.max_prices, {}), notify_free: !!p.notify_free, destinations: J.parse(p.destinations, []), anywhere: !!p.anywhere,
    adults: p.adults || 1, children: J.parse(p.children, []), nearby_airports: !!p.nearby_airports };
}

// ---- watches (specific routes or keywords) ----
r.get('/watches', (req, res) => res.json(db.prepare('SELECT * FROM watches WHERE user_id=? ORDER BY id DESC').all(req.user.id)));
r.post('/watches', (req, res) => {
  const b = parse(z.object({
    kind: z.enum(['route', 'keyword']), origin: z.string().length(3).optional(), destination: z.string().length(3).optional(),
    date_from: z.string().optional(), date_to: z.string().optional(), keyword: z.string().max(60).optional(),
    category: z.string().optional(), max_price: z.number().positive().optional(),
  }).refine((x) => (x.kind === 'route' ? !!x.origin : !!x.keyword), 'route needs origin; keyword needs keyword'), req.body, res); if (!b) return;
  const info = db.prepare(`INSERT INTO watches(user_id,kind,origin,destination,date_from,date_to,keyword,category,max_price)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(req.user.id, b.kind, b.origin?.toUpperCase(), b.destination?.toUpperCase(), b.date_from, b.date_to, b.keyword, b.category, b.max_price);
  res.json(db.prepare('SELECT * FROM watches WHERE id=?').get(info.lastInsertRowid));
});
// One tap on a deal: "tell me if this gets cheaper" (same flight route & month, same hotel, same event)
r.post('/watches/deal/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM deals WHERE id=?').get(req.params.id);
  if (!d) return bad(res, 'Deal not found', 404);
  const have = db.prepare('SELECT * FROM watches WHERE user_id=? AND kind=? AND price_key=?').get(req.user.id, 'price', d.price_key || `id:${d.id}`);
  if (have) return res.json(have);
  const info = db.prepare(`INSERT INTO watches(user_id,kind,keyword,category,max_price,price_key,deal_id) VALUES(?,?,?,?,?,?,?)`)
    .run(req.user.id, 'price', d.title.slice(0, 60), d.category, d.price ? Math.round(d.price * 0.97 * 100) / 100 : null, d.price_key || `id:${d.id}`, d.id);
  res.json(db.prepare('SELECT * FROM watches WHERE id=?').get(info.lastInsertRowid));
});
r.get('/watches/deal/:id', (req, res) => {
  const d = db.prepare('SELECT price_key FROM deals WHERE id=?').get(req.params.id);
  res.json(db.prepare('SELECT * FROM watches WHERE user_id=? AND kind=? AND price_key=?').get(req.user.id, 'price', d?.price_key || `id:${req.params.id}`) || null);
});
r.delete('/watches/:id', (req, res) => { db.prepare('DELETE FROM watches WHERE id=? AND user_id=?').run(req.params.id, req.user.id); res.json({ ok: true }); });

// ---- notifications & push ----
r.get('/notifications', (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100').all(req.user.id);
  res.json({ items: rows.map((n) => ({ ...n, data: J.parse(n.data, {}) })), unread: rows.filter((n) => !n.read_at).length });
});
r.delete('/notifications', (req, res) => { // clear all
  const n = db.prepare('DELETE FROM notifications WHERE user_id=?').run(req.user.id).changes;
  res.json({ ok: true, removed: n });
});
r.delete('/notifications/:id', (req, res) => {
  db.prepare('DELETE FROM notifications WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});
r.post('/notifications/read', (req, res) => {
  db.prepare(`UPDATE notifications SET read_at=datetime('now') WHERE user_id=? AND read_at IS NULL`).run(req.user.id); res.json({ ok: true });
});

r.get('/push/key', (req, res) => res.json({ key: vapidPublicKey }));
r.post('/push/subscribe', (req, res) => {
  const s = req.body?.subscription;
  if (!s?.endpoint || !s?.keys?.p256dh || !s?.keys?.auth) return bad(res, 'Invalid subscription');
  db.prepare(`INSERT INTO push_subs(user_id,endpoint,p256dh,auth) VALUES(?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth`)
    .run(req.user.id, s.endpoint, s.keys.p256dh, s.keys.auth);
  res.json({ ok: true });
});
r.post('/push/unsubscribe', (req, res) => { db.prepare('DELETE FROM push_subs WHERE endpoint=? AND user_id=?').run(req.body?.endpoint, req.user.id); res.json({ ok: true }); });
r.post('/push/test', wrap(async (req, res) => {
  await notify(req.user.id, { type: 'test', title: '🔔 Esplora is connected', body: 'You’ll get alerts like this when prices drop.', url: '/' });
  res.json({ ok: true });
}));

r.get('/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders(); res.write('retry: 5000\n\n');
  attachStream(req.user.id, res);
});

export default r;

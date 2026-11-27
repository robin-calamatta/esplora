import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth, publicUser } from '../auth.js';
import { notify, emit } from '../notify.js';
import { storeDeals } from '../engine/store.js';
import { matchAndNotify, matchReason, loadPrefs, km } from '../engine/matcher.js';
import { dealOut, wrap, parse, bad, areFriends, isMember, friendIds } from './helpers.js';
import { config } from '../config.js';
import { providerStatus, runAll } from '../engine/scheduler.js';

const r = Router();
r.use(requireAuth);

const LIVE = `(expires_at IS NULL OR expires_at > datetime('now','-12 hours'))`;

// Shared location filters: ?country=PT &city=Lisbon &near=1 (home) &at=lat,lon,km
function locationFilter(req) {
  const { country, city, near, at } = req.query;
  let circle = null;
  if (near === '1') {
    const p = db.prepare('SELECT lat, lon, radius_km FROM prefs WHERE user_id=?').get(req.user.id);
    if (p?.lat != null) circle = { lat: p.lat, lon: p.lon, km: p.radius_km };
  } else if (at) {
    const [lat, lon, kmR] = String(at).split(',').map(Number);
    if (!Number.isNaN(lat) && !Number.isNaN(lon)) circle = { lat, lon, km: kmR || 50 };
  }
  const where = []; const args = [];
  if (country) { where.push('UPPER(country)=?'); args.push(String(country).toUpperCase()); }
  if (city) { where.push('(city LIKE ? OR title LIKE ? OR subtitle LIKE ?)'); args.push(`%${city}%`, `%${city}%`, `%${city}%`); }
  return {
    where, args,
    keep: (d) => !circle || (d.lat != null && km(circle.lat, circle.lon, d.lat, d.lon) <= circle.km),
    distance: (d) => (circle && d.lat != null ? Math.round(km(circle.lat, circle.lon, d.lat, d.lon)) : null),
  };
}

r.get('/deals', (req, res) => {
  const { category, q, sort = 'score', free, limit = 40, offset = 0, sample } = req.query;
  const loc = locationFilter(req);
  const where = [LIVE, ...loc.where]; const args = [...loc.args];
  if (category && category !== 'all') { where.push('category=?'); args.push(category); }
  if (free === '1') where.push('is_free=1');
  if (sample === '0') where.push('is_sample=0');
  if (q) { where.push('(title LIKE ? OR subtitle LIKE ? OR city LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const order = { score: 'score DESC, discount_pct DESC', price: 'price IS NULL, price ASC', new: 'first_seen DESC', soon: 'starts_at IS NULL, starts_at ASC' }[sort] || 'score DESC';
  const rows = db.prepare(`SELECT * FROM deals WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 600`).all(...args)
    .filter(loc.keep).map((d) => ({ ...d, distance_km: loc.distance(d) }));
  res.json(rows.slice(+offset, +offset + Math.min(+limit, 100)).map((d) => dealOut(d, req.user.id)));
});

// Countries and cities that currently have deals, for the location filter
r.get('/deals/places', (req, res) => {
  const countries = db.prepare(`SELECT UPPER(country) code, COUNT(*) n FROM deals WHERE ${LIVE} AND country!='' GROUP BY UPPER(country) ORDER BY n DESC`).all();
  const cities = db.prepare(`SELECT city, UPPER(country) country, COUNT(*) n FROM deals WHERE ${LIVE} AND city!='' GROUP BY city, UPPER(country) ORDER BY n DESC LIMIT 60`).all();
  res.json({ countries, cities, total: db.prepare(`SELECT COUNT(*) n FROM deals WHERE ${LIVE}`).get().n });
});

// Personalized: everything that matches this person's settings right now, best first (location filters apply on top)
r.get('/deals/for-you', (req, res) => {
  const p = loadPrefs(db.prepare('SELECT * FROM prefs WHERE user_id=?').get(req.user.id));
  const watches = db.prepare('SELECT * FROM watches WHERE user_id=?').all(req.user.id);
  const loc = locationFilter(req);
  const rows = db.prepare(`SELECT * FROM deals WHERE ${[LIVE, ...loc.where].join(' AND ')} ORDER BY score DESC LIMIT 1000`).all(...loc.args).filter(loc.keep);
  const out = [];
  for (const d of rows) {
    const dd = dealOut(d, req.user.id);
    const reason = matchReason(dd, p, watches, { browse: true });
    if (reason) out.push({ ...dd, reason });
    if (out.length >= 60) break;
  }
  res.json(out);
});

r.get('/deals/saved', (req, res) => {
  res.json(db.prepare('SELECT d.* FROM saved_deals s JOIN deals d ON d.id=s.deal_id WHERE s.user_id=? ORDER BY s.created_at DESC')
    .all(req.user.id).map((d) => dealOut(d, req.user.id)));
});

r.get('/deals/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM deals WHERE id=?').get(req.params.id);
  if (!d) return bad(res, 'Deal not found', 404);
  const history = db.prepare(`SELECT price, observed_at FROM price_history WHERE price_key=? ORDER BY observed_at DESC LIMIT 60`).all(d.price_key).reverse();
  const claimers = db.prepare(`SELECT u.id,u.handle,u.name,u.avatar_color FROM posts p JOIN users u ON u.id=p.user_id
    WHERE p.deal_id=? AND p.type='claimed' ORDER BY p.id DESC LIMIT 20`).all(d.id);
  res.json({ ...dealOut(d, req.user.id), history, claimers,
    posted_by_user: d.posted_by ? publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(d.posted_by)) : null });
});

r.post('/deals/:id/save', (req, res) => { db.prepare('INSERT OR IGNORE INTO saved_deals(user_id,deal_id) VALUES(?,?)').run(req.user.id, req.params.id); res.json({ saved: true }); });
r.delete('/deals/:id/save', (req, res) => { db.prepare('DELETE FROM saved_deals WHERE user_id=? AND deal_id=?').run(req.user.id, req.params.id); res.json({ saved: false }); });

// "I grabbed this" → appears in the claimed feed
r.post('/deals/:id/claim', wrap(async (req, res) => {
  const d = db.prepare('SELECT * FROM deals WHERE id=?').get(req.params.id); if (!d) return bad(res, 'Deal not found', 404);
  if (db.prepare(`SELECT 1 FROM posts WHERE user_id=? AND deal_id=? AND type='claimed'`).get(req.user.id, d.id)) return res.json({ ok: true });
  const info = db.prepare(`INSERT INTO posts(user_id,type,deal_id,visibility,body) VALUES(?,?,?,?,?)`)
    .run(req.user.id, 'claimed', d.id, req.body?.visibility === 'public' ? 'public' : 'friends', String(req.body?.body || '').slice(0, 500));
  for (const f of friendIds(req.user.id)) {
    await notify(f, { type: 'friend_claimed', title: `${req.user.name} grabbed a deal`, body: d.title, url: `/deal/${d.id}` }, { push: false });
  }
  res.json({ post_id: info.lastInsertRowid });
}));

// Share to feed, a group, or a friend's DMs
r.post('/deals/:id/share', wrap(async (req, res) => {
  const b = parse(z.object({ to: z.enum(['feed', 'group', 'friend']), group_id: z.number().optional(), user_id: z.number().optional(), body: z.string().max(500).optional() }), req.body, res); if (!b) return;
  const d = db.prepare('SELECT * FROM deals WHERE id=?').get(req.params.id); if (!d) return bad(res, 'Deal not found', 404);
  const price = d.is_free ? 'FREE' : d.price != null ? `$${Math.round(d.price)}` : '';
  if (b.to === 'friend') {
    if (!areFriends(req.user.id, b.user_id)) return bad(res, 'You can only message accepted friends', 403);
    const info = db.prepare('INSERT INTO messages(from_id,to_id,body,deal_id) VALUES(?,?,?,?)').run(req.user.id, b.user_id, b.body || `Check this out: ${d.title}`, d.id);
    emit(b.user_id, 'message', db.prepare('SELECT * FROM messages WHERE id=?').get(info.lastInsertRowid));
    await notify(b.user_id, { type: 'message', title: `${req.user.name} sent you a deal`, body: `${d.title} ${price}`, url: `/messages/${req.user.id}` });
    return res.json({ ok: true });
  }
  if (b.to === 'group') {
    if (!isMember(b.group_id, req.user.id)) return bad(res, 'Not a member of that group', 403);
    db.prepare(`INSERT INTO posts(user_id,type,deal_id,group_id,visibility,body) VALUES(?,?,?,?, 'group', ?)`).run(req.user.id, 'share', d.id, b.group_id, b.body || '');
    const g = db.prepare('SELECT * FROM groups_ WHERE id=?').get(b.group_id);
    for (const m of db.prepare(`SELECT user_id FROM group_members WHERE group_id=? AND status='member' AND user_id!=?`).all(b.group_id, req.user.id)) {
      await notify(m.user_id, { type: 'group_share', title: `${g.emoji} ${g.name}: ${req.user.name} shared a deal`, body: `${d.title} ${price}`, url: `/groups/${g.id}` });
    }
    return res.json({ ok: true });
  }
  db.prepare(`INSERT INTO posts(user_id,type,deal_id,visibility,body) VALUES(?,?,?,?,?)`).run(req.user.id, 'share', d.id, 'friends', b.body || '');
  res.json({ ok: true });
}));

// Community-posted deals: restaurant specials, free events, anything the APIs miss
r.post('/deals', wrap(async (req, res) => {
  const b = parse(z.object({
    title: z.string().min(3).max(140), category: z.enum(['flight', 'hotel', 'package', 'cruise', 'event', 'restaurant', 'free']),
    price: z.number().nonnegative().nullable().optional(), original_price: z.number().positive().nullable().optional(),
    url: z.string().url().or(z.literal('')).optional(), city: z.string().max(80).optional(), details: z.string().max(300).optional(),
    starts_at: z.string().optional(), audience: z.array(z.string()).optional(), genres: z.array(z.string()).optional(),
    lat: z.number().optional(), lon: z.number().optional(),
  }), req.body, res); if (!b) return;
  const p = db.prepare('SELECT * FROM prefs WHERE user_id=?').get(req.user.id);
  const [stored] = storeDeals([{
    source: 'community', external_id: `${req.user.id}-${Date.now()}`, category: b.category, title: b.title,
    subtitle: [b.details, b.city || p.city].filter(Boolean).join(' · '), url: b.url || '', price: b.category === 'free' ? 0 : b.price ?? null,
    original_price: b.original_price, currency: p.currency, city: b.city || p.city, lat: b.lat ?? p.lat, lon: b.lon ?? p.lon,
    starts_at: b.starts_at, audience: b.audience, genres: b.genres, posted_by: req.user.id, tags: ['community'],
  }]);
  db.prepare(`INSERT INTO posts(user_id,type,deal_id,visibility,body) VALUES(?,?,?,?,?)`).run(req.user.id, 'share', stored.id, 'public', b.details || '');
  matchAndNotify([stored]).catch(() => {});
  res.json(dealOut(db.prepare('SELECT * FROM deals WHERE id=?').get(stored.id), req.user.id));
}));

r.get('/status', (req, res) => res.json({ demo_mode: config.demoMode, providers: providerStatus(),
  deals: db.prepare('SELECT category, COUNT(*) n FROM deals GROUP BY category').all() }));

r.post('/admin/run', wrap(async (req, res) => {
  const ok = config.adminToken ? req.headers['x-admin-token'] === config.adminToken : config.demoMode;
  if (!ok) return bad(res, 'Admin token required', 403);
  res.json(await runAll());
}));

export default r;

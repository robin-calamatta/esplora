import { Router } from 'express';
import { z } from 'zod';
import { db, J } from '../db.js';
import { requireAuth, publicUser } from '../auth.js';
import { notify, emit } from '../notify.js';
import { storeDeals } from '../engine/store.js';
import { matchAndNotify, matchReason, loadPrefs, km } from '../engine/matcher.js';
import { dealOut, wrap, parse, bad, areFriends, isMember, friendIds, partyFor } from './helpers.js';
import { config } from '../config.js';
import { savingFor } from '../engine/typical.js';
import { providerStatus, runAll, providers } from '../engine/scheduler.js';
import { targets } from '../providers/util.js';
import { AIRPORT_BY_CODE, AIRPORTS, airportsNear, nearbyAirports, distanceKm, cityOf, airportLabel } from '../airports.js';

const r = Router();
r.use(requireAuth);

const LIVE = `(expires_at IS NULL OR expires_at > datetime('now','-12 hours'))`;

// Group the same route / hotel / event on different dates into one card (cheapest or best first),
// listing the other dates so people can pick.
function groupKey(d) {
  const t = J.parse(d.tags, []);
  if (d.category === 'flight' && d.origin && d.destination) return `f:${d.origin}-${d.destination}-${t.includes('oneway') ? 'ow' : 'rt'}`;
  if (d.category === 'hotel') return `h:${d.price_key}`;
  if (d.category === 'event' || d.is_free) { const m = J.parse(d.meta, {}); return `e:${d.title.toLowerCase().trim()}|${(m.venue || d.city || '').toLowerCase()}`; }
  return `x:${d.id}`;
}
function groupDates(rows) {
  const groups = new Map();
  for (const d of rows) {
    const k = groupKey(d);
    if (!groups.has(k)) groups.set(k, { lead: d, all: [] });
    groups.get(k).all.push(d);
  }
  return [...groups.values()].map(({ lead, all }) => {
    if (all.length < 2) return lead;
    const dates = all.filter((x) => x.starts_at).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))
      .map((x) => ({ id: x.id, starts_at: x.starts_at, ends_at: x.ends_at, price: x.price, is_free: !!x.is_free, meta: J.parse(x.meta, {}) }));
    // If the first one has no price but another date does, show the cheapest priced date on the card ("from $129")
    const priced = all.filter((x) => x.price != null).sort((a, b) => a.price - b.price);
    const card = lead.price == null && priced.length ? priced[0] : lead;
    return { ...card, date_count: all.length, other_dates: dates.slice(0, 40) };
  });
}

const KINDS = {
  concert: /concert|music|rock|pop|rap|hip.?hop|jazz|country|edm|electronic|r&b|indie|metal|band|singer|tour/,
  sports: /sport|nba|nhl|nfl|mlb|mls|hockey|basketball|football|baseball|soccer|ufc|mma|boxing|wrestling|racing|tennis|golf|raptors|leafs|blue jays/,
  theatre: /theat|broadway|musical|opera|ballet|dance|classical|symphony|orchestra|play\b/,
  comedy: /comedy|comedian|stand.?up|improv/,
  family: /family|kids|children|disney|circus|monster jam|on ice|puppet|magic show/,
};
const num = (v) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const dayOf = (s) => (s ? String(s).slice(0, 10) : null);
const okDay = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? String(s) : null);

/**
 * Every filter on the home screen, shared by all lists.
 *  Where:   ?country=PT &city=Lisbon &near=1 &at=lat,lon,km
 *  Trip:    ?from=YYZ [&nearby=1]  &to=lat,lon,km &toname= &tocountry= &tokind=city|country|near
 *  When:    ?datefrom=2026-12-20 &dateto=2027-01-04
 *  Price:   ?maxprice=500 &mindisc=20 &priced=1
 *  Flights: ?nonstop=1 &trip=rt|ow &nights=3-7      Hotels: ?stars=4      Events: ?kind=concert|sports|theatre|comedy|family
 */
function buildFilter(req) {
  const { country, city, near, at, from, to, toname, tocountry, tokind, nearby } = req.query;
  let circle = null;
  const home = () => db.prepare('SELECT lat, lon, radius_km, home_airport FROM prefs WHERE user_id=?').get(req.user.id);
  if (near === '1') { const p = home(); if (p?.lat != null) circle = { lat: p.lat, lon: p.lon, km: p.radius_km }; }
  else if (at) {
    const [lat, lon, kmR] = String(at).split(',').map(Number);
    if (!Number.isNaN(lat) && !Number.isNaN(lon)) circle = { lat, lon, km: kmR || 50 };
  }
  const where = []; const args = [];
  if (country) { where.push('UPPER(country)=?'); args.push(String(country).toUpperCase()); }
  if (city) { where.push('(city LIKE ? OR title LIKE ? OR subtitle LIKE ?)'); args.push(`%${city}%`, `%${city}%`, `%${city}%`); }

  // ---- dates ----
  const dFrom = okDay(req.query.datefrom), dTo = okDay(req.query.dateto);
  const dated = `category IN ('flight','hotel','event')`;
  if (dFrom) { where.push(`(substr(starts_at,1,10) >= ? OR (starts_at IS NULL AND NOT ${dated}))`); args.push(dFrom); }
  if (dTo) {
    where.push(`(substr(starts_at,1,10) <= ? OR (starts_at IS NULL AND NOT ${dated}))`); args.push(dTo);
    where.push(`(ends_at IS NULL OR category='event' OR substr(ends_at,1,10) <= date(?, '+1 day'))`); args.push(dTo);
  }
  // Exact travel dates (?depart=&ret=&flex=days): flights leave (and come back) on those days, hotels check in/out on them,
  // events and other dated things show if they're on during the trip.
  const dep = okDay(req.query.depart), ret = okDay(req.query.ret) && okDay(req.query.ret) > dep ? okDay(req.query.ret) : null;
  const flex = Math.min(7, Math.max(0, num(req.query.flex) || 0));
  if (dep) {
    const end = ret || dep;
    where.push(`(
      (category IN ('flight','hotel') AND ABS(julianday(substr(starts_at,1,10)) - julianday(?)) <= ?
        AND (? IS NULL OR (ends_at IS NOT NULL AND ABS(julianday(substr(ends_at,1,10)) - julianday(?)) <= ?)))
      OR (category NOT IN ('flight','hotel') AND (starts_at IS NULL OR substr(starts_at,1,10) BETWEEN date(?, ?) AND date(?, ?))))`);
    args.push(dep, flex, ret, ret, flex, dep, `-${flex} days`, end, `+${flex} days`);
  }

  // ---- price and kind ----
  const maxPrice = num(req.query.maxprice), minDisc = num(req.query.mindisc), stars = num(req.query.stars);
  if (maxPrice != null) { where.push('(price IS NULL OR price <= ? OR is_free=1)'); args.push(maxPrice); }
  if (req.query.priced === '1') where.push('(price IS NOT NULL OR is_free=1)');
  const [nMin, nMax] = String(req.query.nights || '').split('-').map((x) => num(x));
  const kind = KINDS[req.query.kind] ? req.query.kind : null;

  // ---- trip ----
  const fromCodes = from ? [String(from).toUpperCase(), ...(nearby === '1' ? nearbyAirports(String(from).toUpperCase(), 130) : [])] : null;
  let dest = null;
  if (tokind === 'near') { const p = home(); if (p?.lat != null) dest = { kind: 'city', lat: p.lat, lon: p.lon, km: p.radius_km, name: '' }; }
  else if (tokind === 'country' && tocountry) dest = { kind: 'country', country: String(tocountry).toUpperCase(), name: toname || '' };
  else if (to) { const [lat, lon, kmR] = String(to).split(',').map(Number); if (!Number.isNaN(lat)) dest = { kind: 'city', lat, lon, km: kmR || 60, name: toname || '' }; }
  const destAirports = dest?.kind === 'city' ? new Set(airportsNear(dest.lat, dest.lon, Math.max(dest.km, 120)).map((a) => a.code)) : null;
  const nameHit = (d) => dest?.name && `${d.title} ${d.subtitle} ${d.city}`.toLowerCase().includes(dest.name.toLowerCase());

  const tripKeep = (d) => {
    if (d.category === 'flight') {
      if (fromCodes && d.origin && !fromCodes.includes(d.origin)) return false;
      if (!dest) return true;
      if (!d.destination) return nameHit(d); // feed posts: match by name
      if (dest.kind === 'country') return (AIRPORT_BY_CODE[d.destination]?.country || d.country) === dest.country;
      return destAirports.has(d.destination) || nameHit(d);
    }
    if (!dest) return true;
    if (dest.kind === 'country') return (d.country || '').toUpperCase() === dest.country || nameHit(d);
    if (d.lat != null) return km(dest.lat, dest.lon, d.lat, d.lon) <= dest.km;
    return nameHit(d);
  };
  const detailKeep = (d) => {
    const m = J.parse(d.meta, {}); const tags = J.parse(d.tags, []);
    if (d.category === 'flight') {
      if (req.query.nonstop === '1' && !(m.stops === 0 || tags.includes('nonstop'))) return false;
      if (req.query.trip === 'ow' && !tags.includes('oneway')) return false;
      if (req.query.trip === 'rt' && tags.includes('oneway')) return false;
      if (nMin != null || nMax != null) {
        const n = m.nights ?? (d.ends_at ? Math.round((new Date(d.ends_at) - new Date(d.starts_at)) / 864e5) : null);
        if (n == null || (nMin != null && n < nMin) || (nMax != null && n > nMax)) return false;
      }
    }
    if (stars && d.category === 'hotel' && !(m.stars >= stars)) return false;
    if (kind && (d.category === 'event' || d.is_free)) {
      const text = `${m.kind || ''} ${J.parse(d.genres, []).join(' ')} ${d.title} ${J.parse(d.audience, []).join(' ')}`.toLowerCase();
      if (!KINDS[kind].test(text)) return false;
    }
    return true;
  };
  return {
    where, args, trip: !!(fromCodes || dest || dFrom || dTo || dep), dest, minDisc,
    keep: (d) => (!circle || (d.lat != null && km(circle.lat, circle.lon, d.lat, d.lon) <= circle.km)) && tripKeep(d) && detailKeep(d),
    distance: (d) => (circle && d.lat != null ? Math.round(km(circle.lat, circle.lon, d.lat, d.lon)) : null),
  };
}

/** Hotels are priced per group size. Show the price for this person's group when we have it. */
function preferParty(rows, pt) {
  const mine = `${pt.adults}a${pt.children.join('-')}`;
  const hotelKey = (d) => { const [, id] = (d.price_key || '').split(':'); return `${id}|${dayOf(d.starts_at)}`; };
  const isMine = (d) => (d.price_key || '').split(':')[2] === mine;
  const minesRows = rows.filter((d) => d.category === 'hotel' && isMine(d));
  const have = new Set(minesRows.map(hotelKey));
  const cities = new Set(minesRows.map((d) => (d.city || '').toLowerCase()));
  // once a city has prices for your group, hide the other group sizes there entirely
  return rows.filter((d) => d.category !== 'hotel' || isMine(d) || (!have.has(hotelKey(d)) && !cities.has((d.city || '').toLowerCase())));
}

function interleave(rows) {
  const by = new Map();
  for (const d of rows) { const k = d.is_free ? 'free' : d.category; if (!by.has(k)) by.set(k, []); by.get(k).push(d); }
  const lists = [...by.values()]; const out = [];
  for (let i = 0; out.length < rows.length; i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

/** Run the filters and return grouped rows with their saving worked out (before the page is cut). */
function findDeals(req, { category, q, free, sort = 'score' } = {}) {
  const f = buildFilter(req);
  const where = [LIVE, ...f.where]; const args = [...f.args];
  if (category && category !== 'all') {
    if (category === 'free') where.push(`(category='free' OR is_free=1)`); else { where.push('category=?'); args.push(category); }
  }
  if (free === '1') where.push('is_free=1');
  if (req.query.sample === '0') where.push('is_sample=0');
  if (q) { where.push('(title LIKE ? OR subtitle LIKE ? OR city LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const order = { price: 'price IS NULL, price ASC', new: 'first_seen DESC', soon: 'starts_at IS NULL, starts_at ASC' }[sort] || 'score DESC';
  let rows = db.prepare(`SELECT * FROM deals WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 40000`).all(...args).filter(f.keep);
  rows = preferParty(rows, partyFor(req.user.id));
  rows = rows.map((d) => ({ ...d, distance_km: f.distance(d), _save: savingFor(d) }));
  if (f.minDisc) rows = rows.filter((d) => d.is_free || (d._save && d._save.pct >= f.minDisc));
  // group dates after the saving is known, so the card shows the best-value date
  if (sort === 'score' || sort === 'drops') {
    const v = (d) => (d.is_free ? 0 : d._save?.pct ?? -999);
    rows.sort((a, b) => v(b) - v(a) || b.score - a.score);
  }
  rows = req.query.group === '0' ? rows : groupDates(rows);
  // "All" mixes every kind of deal (best of each in turn) so one big category can't fill the whole list
  if ((!category || category === 'all') && (sort === 'score' || sort === 'drops')) rows = interleave(rows);
  return { rows, filter: f };
}

r.get('/deals', (req, res) => {
  const { category, q, sort = 'score', free, limit = 40, offset = 0 } = req.query;
  const { rows } = findDeals(req, { category, q, sort, free });
  res.json(rows.slice(+offset, +offset + Math.min(+limit, 100)).map((d) => dealOut(d, req.user.id)));
});

// How many deals each category has with the current filters, so empty tabs can be hidden
r.get('/deals/categories', (req, res) => {
  const { rows } = findDeals(req, {});
  const counts = {};
  for (const d of rows) { counts[d.category] = (counts[d.category] || 0) + 1; if (d.is_free && d.category !== 'free') counts.free = (counts.free || 0) + 1; }
  res.json({ all: rows.length, ...counts });
});

// Countries and cities that currently have deals, for the location filter
r.get('/deals/places', (req, res) => {
  const countries = db.prepare(`SELECT UPPER(country) code, COUNT(*) n FROM deals WHERE ${LIVE} AND country!='' GROUP BY UPPER(country) ORDER BY n DESC`).all();
  const cities = db.prepare(`SELECT city, UPPER(country) country, COUNT(*) n FROM deals WHERE ${LIVE} AND city!='' GROUP BY city, UPPER(country) ORDER BY n DESC LIMIT 60`).all();
  res.json({ countries, cities, total: db.prepare(`SELECT COUNT(*) n FROM deals WHERE ${LIVE}`).get().n });
});

// Personalized: everything that matches this person's settings right now, best first (all home-screen filters apply on top)
r.get('/deals/for-you', (req, res) => {
  const p = loadPrefs(db.prepare('SELECT * FROM prefs WHERE user_id=?').get(req.user.id));
  const watches = db.prepare('SELECT * FROM watches WHERE user_id=?').all(req.user.id);
  const { rows, filter } = findDeals(req, { category: req.query.category, q: req.query.q, sort: 'score' });
  const out = [];
  for (const d of rows) {
    const dd = dealOut(d, req.user.id);
    const reason = matchReason(dd, p, watches, { browse: true, anyPlace: !!filter.dest });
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
  const key = groupKey(d);
  const siblings = (d.category === 'flight' && d.origin
    ? db.prepare(`SELECT * FROM deals WHERE ${LIVE} AND category='flight' AND origin=? AND destination=?`).all(d.origin, d.destination)
    : d.category === 'hotel' ? db.prepare(`SELECT * FROM deals WHERE ${LIVE} AND price_key=?`).all(d.price_key)
    : db.prepare(`SELECT * FROM deals WHERE ${LIVE} AND category=? AND title=?`).all(d.category, d.title))
    .filter((x) => groupKey(x) === key && x.starts_at)
    .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))
    .map((x) => ({ id: x.id, starts_at: x.starts_at, ends_at: x.ends_at, price: x.price, is_free: !!x.is_free, currency: x.currency, meta: J.parse(x.meta, {}) }));
  const claimers = db.prepare(`SELECT u.id,u.handle,u.name,u.avatar_color FROM posts p JOIN users u ON u.id=p.user_id
    WHERE p.deal_id=? AND p.type='claimed' ORDER BY p.id DESC LIMIT 20`).all(d.id);
  res.json({ ...dealOut(d, req.user.id), history, claimers, dates: siblings.length > 1 ? siblings : [],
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

// Airports near a point (for "From"): nearest first
r.get('/airports/near', (req, res) => {
  const lat = Number(req.query.lat), lon = Number(req.query.lon);
  if (Number.isNaN(lat) || Number.isNaN(lon)) return bad(res, 'lat and lon required');
  const list = airportsNear(lat, lon, 400).slice(0, 4).map((a) => ({ code: a.code, km: Math.round(a.km), country: a.country, city: cityOf(a.code), label: airportLabel(a.code) }));
  res.json(list);
});
r.get('/airports/info', (req, res) => {
  const code = String(req.query.code || '').toUpperCase();
  res.json({ code, city: cityOf(code), label: airportLabel(code), nearby: nearbyAirports(code, 130).map((c) => ({ code: c, city: cityOf(c) })) });
});

// Live search for a trip: fetch fares, hotels and events for this destination right now, then the list reloads.
const recentSearches = new Map(); // key -> time, so repeated taps reuse fresh results
r.post('/trip/search', wrap(async (req, res) => {
  const b = parse(z.object({
    from: z.string().length(3).optional(),
    to: z.object({ kind: z.enum(['city', 'country', 'anywhere', 'near']), name: z.string().max(80).optional(), country: z.string().max(2).optional(),
      lat: z.number().optional(), lon: z.number().optional() }).default({ kind: 'anywhere' }),
    depart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), ret: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }), req.body, res); if (!b) return;
  if (b.depart && b.depart < new Date().toISOString().slice(0, 10)) b.depart = undefined;
  if (b.ret && (!b.depart || b.ret <= b.depart)) b.ret = undefined;
  const p = db.prepare('SELECT * FROM prefs WHERE user_id=?').get(req.user.id) || {};
  if (!b.from && p.home_airport) b.from = p.home_airport;
  if (!['city', 'country'].includes(b.to.kind) && !b.depart) return res.json({ found: 0 }); // nothing to look up live
  const currency = p.currency || 'CAD';
  const pq = partyFor(req.user.id);
  const key = `${b.from || ''}|${b.to.kind}|${b.to.name}|${b.to.country || ''}|${pq.adults}a${pq.children.join('-')}|${b.depart || ''}|${b.ret || ''}`;
  if (Date.now() - (recentSearches.get(key) || 0) < 30 * 60_000) return res.json({ cached: true, found: 0 });
  recentSearches.set(key, Date.now());

  const byName = Object.fromEntries(providers.map((x) => [x.name, x]));
  const jobs = [];
  const stay = b.depart ? { checkin: b.depart, checkout: b.ret || new Date(new Date(b.depart).getTime() + 2 * 864e5).toISOString().slice(0, 10) } : {};
  const party = partyFor(req.user.id);
  if (!['city', 'country'].includes(b.to.kind)) {
    // Exact dates, no particular destination: cheapest flights anywhere on those days, hotels in watched cities, events near home
    if (b.from && byName.travelpayouts?.enabled()) jobs.push(byName.travelpayouts.fetch({ routes: [{ origin: b.from.toUpperCase(), currency }], depart: b.depart, ret: b.ret }));
    const watched = targets().explore;
    const home = p.lat != null ? [{ city: p.city, country: p.country, lat: p.lat, lon: p.lon, currency, radius_km: p.radius_km || 100 }] : [];
    if (byName.liteapi?.enabled()) jobs.push(byName.liteapi.fetch({ places: [...home, ...watched].filter((x) => x.city && x.country).slice(0, 12), party, ...stay }));
    for (const n of ['seatgeek', 'ticketmaster']) if (byName[n]?.enabled()) jobs.push(byName[n].fetch({ places: home.length ? home : watched.slice(0, 3), ...stay }));
  }
  // flights: from your airport to the nearest airports (city) or the main airports (country)
  else if (b.from && byName.travelpayouts?.enabled()) {
    const dests = b.to.kind === 'city' && b.to.lat != null
      ? airportsNear(b.to.lat, b.to.lon, 150).slice(0, 2).map((a) => a.code)
      : AIRPORTS.filter((a) => a.country === (b.to.country || '').toUpperCase()).slice(0, 4).map((a) => a.code);
    const routes = dests.filter((d) => d !== b.from.toUpperCase()).map((d) => ({ origin: b.from.toUpperCase(), destination: d, currency }));
    if (routes.length) jobs.push(byName.travelpayouts.fetch({ routes, months: 4, depart: b.depart, ret: b.ret }));
  }
  // hotels and events in the destination city
  if (b.to.kind === 'city' && b.to.lat != null) {
    const place = { city: b.to.name, country: (b.to.country || '').toUpperCase(), lat: b.to.lat, lon: b.to.lon, currency, radius_km: 40 };
    for (const n of ['liteapi', 'seatgeek', 'ticketmaster']) if (byName[n]?.enabled()) jobs.push(byName[n].fetch({ places: [place], party, ...stay }));
  }
  // each source saves as soon as it answers, so slow ones still land (the app refreshes again shortly after)
  const saved = jobs.map((j) => j.then((list) => storeDeals(list || []).length).catch(() => 0));
  const timeout = new Promise((r) => setTimeout(() => r('timeout'), 40000));
  const results = await Promise.race([Promise.all(saved), timeout]);
  res.json({ found: results === 'timeout' ? null : results.reduce((a, n) => a + n, 0), timedOut: results === 'timeout' });
}));

r.get('/status', (req, res) => res.json({ demo_mode: config.demoMode, providers: providerStatus(),
  deals: db.prepare('SELECT category, COUNT(*) n FROM deals GROUP BY category').all() }));

r.post('/admin/run', wrap(async (req, res) => {
  const ok = config.adminToken ? req.headers['x-admin-token'] === config.adminToken : config.demoMode;
  if (!ok) return bad(res, 'Admin token required', 403);
  res.json(await runAll());
}));

export default r;

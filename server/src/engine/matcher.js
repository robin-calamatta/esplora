import { db, J } from '../db.js';
import { notify } from '../notify.js';
import { nearbyAirports } from '../airports.js';
import { savingFor } from './typical.js';

export const km = (a, b, c, d) => {
  const R = 6371, t = (x) => (x * Math.PI) / 180;
  const dLat = t(c - a), dLon = t(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(t(a)) * Math.cos(t(c)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const LOCAL = new Set(['event', 'restaurant', 'free']);

export function loadPrefs(row) {
  return {
    ...row,
    categories: J.parse(row.categories, []), genres: J.parse(row.genres, []).map((g) => g.toLowerCase()),
    keywords: J.parse(row.keywords, []).map((k) => k.toLowerCase()), max_prices: J.parse(row.max_prices, {}),
    destinations: J.parse(row.destinations, []), anywhere: row.anywhere == null ? true : !!row.anywhere,
    nearby_airports: !!row.nearby_airports,
  };
}

/** Does this deal fit what this person said they want? Returns a reason string or null. */
export function matchReason(deal, p, watches = [], { browse = false, anyPlace = false } = {}) {
  const text = `${deal.title} ${deal.subtitle} ${deal.city}`.toLowerCase();
  const genres = deal.genres || [];

  // Explicit watches always win (route or keyword), even outside normal categories
  for (const w of watches) {
    if (w.kind === 'price' && (deal.price_key || `id:${deal.id}`) === w.price_key && deal.price != null && (!w.max_price || deal.price <= w.max_price))
      return 'Cheaper than when you set the alert';
    if (w.kind === 'route' && deal.category === 'flight' && deal.origin === w.origin && (!w.destination || deal.destination === w.destination)
      && (!w.max_price || deal.price <= w.max_price) && inWindow(deal, w.date_from, w.date_to))
      return `Your watch: ${w.origin}→${w.destination || 'anywhere'}`;
    if (w.kind === 'keyword' && w.keyword && text.includes(w.keyword.toLowerCase())
      && (!w.category || w.category === deal.category) && (!w.max_price || deal.price == null || deal.price <= w.max_price))
      return `Your watch: “${w.keyword}”`;
  }

  const cat = deal.is_free && deal.category !== 'free' ? ['free', deal.category] : [deal.category];
  if (!cat.some((c) => p.categories.includes(c))) return null;

  // Location: local things (events, food, free) must be near home or one of your saved places.
  // Hotels too, unless "travel deals anywhere" is on. Flights must leave from your airport.
  const places = [{ lat: p.lat, lon: p.lon, city: p.city, radius_km: p.radius_km }, ...(p.destinations || [])];
  const nearAPlace = () => places.some((pl) => (pl.lat != null && deal.lat != null)
    ? km(pl.lat, pl.lon, deal.lat, deal.lon) <= (pl.radius_km || 50)
    : !!(pl.city && deal.city && deal.city.toLowerCase().includes(pl.city.toLowerCase())));
  if ((LOCAL.has(deal.category) || deal.is_free) && !anyPlace) {
    if (deal.lat == null && !deal.city) return null; // unknown location: don't spam everyone
    if (!nearAPlace()) return null;
  }
  if (deal.category === 'hotel' && !p.anywhere && (deal.lat != null || deal.city) && !nearAPlace()) return null;
  if (deal.category === 'flight' && p.home_airport && deal.origin) {
    const home = p.home_airport.toUpperCase();
    if (deal.origin !== home && !(p.nearby_airports && nearbyAirports(home, 130).includes(deal.origin))) return null;
  }
  if (!inWindow(deal, p.date_from, p.date_to)) return null;
  if (p.audience !== 'any' && deal.audience?.length && !deal.audience.includes(p.audience)) return null;

  const genreHit = genres.find((g) => p.genres.some((pg) => g.includes(pg) || pg.includes(g)));
  const kwHit = p.keywords.find((k) => text.includes(k));
  const cap = p.max_prices?.[deal.category];
  const sv = deal.save_pct !== undefined ? { pct: deal.save_pct, basis: deal.save_basis } : savingFor(deal);
  const pct = Math.max(0, sv?.pct || 0);
  const why = pct ? `${pct}% below ${sv.basis === 'route' ? 'usual for this route' : sv.basis?.startsWith('city') ? 'similar hotels' : sv.basis === 'tickets' ? 'the average ticket' : 'normal'}` : null;
  const cheapEnough = deal.is_free || (pct > 0 && pct >= p.min_discount) || (cap && deal.price != null && deal.price <= cap);
  if (!cheapEnough) {
    // Browsing "For you" shows everything that fits your settings (cheapest/best first); alerts still need a real deal
    if (!browse) return null;
    if (kwHit) return `Matches “${kwHit}”`;
    if (genreHit) return `You like ${genreHit}`;
    if (LOCAL.has(deal.category)) return 'Near you';
    return why || 'Fits your settings';
  }

  if (deal.is_free && !p.notify_free) return null;
  if (deal.category === 'event' && p.genres.length && !genreHit && !kwHit) return null;

  if (kwHit) return `Matches “${kwHit}”`;
  if (genreHit) return `You like ${genreHit}`;
  if (deal.is_free) return 'Free near you';
  return why || 'Under your max price';
}

function inWindow(deal, from, to) {
  if (!deal.starts_at || (!from && !to)) return true;
  const s = deal.starts_at.slice(0, 10);
  if (from && s < from) return false;
  if (to && s > to) return false;
  return true;
}

const fmt = (d) => (d.is_free ? 'FREE' : d.price == null ? '' : `$${Math.round(d.price)}`);

/** After a provider run, check fresh deals against every user and group and send alerts. */
export async function matchAndNotify(deals) {
  if (!deals.length) return 0;
  const users = db.prepare('SELECT p.* FROM prefs p').all().map(loadPrefs);
  const allWatches = db.prepare('SELECT * FROM watches').all();
  const already = db.prepare('SELECT price FROM deal_notified WHERE user_id=? AND deal_id=?');
  const mark = db.prepare(`INSERT INTO deal_notified(user_id, deal_id, price) VALUES(?,?,?)
    ON CONFLICT(user_id, deal_id) DO UPDATE SET price=excluded.price, created_at=datetime('now')`);
  let sent = 0;

  for (const p of users) {
    const watches = allWatches.filter((w) => w.user_id === p.user_id);
    const hits = [];
    for (const d of deals) {
      const reason = matchReason(d, p, watches);
      if (!reason) continue;
      const prev = already.get(p.user_id, d.id);
      // re-alert only if it dropped another 10%+ since we last told them
      if (prev && !(d.price != null && prev.price != null && d.price < prev.price * 0.9)) continue;
      hits.push({ d, reason, dropped: !!prev });
    }
    hits.sort((a, b) => b.d.score - a.d.score);
    for (const { d, reason, dropped } of hits.slice(0, 5)) {
      mark.run(p.user_id, d.id, d.price);
      await notify(p.user_id, {
        type: dropped ? 'deal_drop' : 'deal',
        title: `${dropped ? '⬇️ Price drop' : d.is_free ? '🎁 Free' : '🔥 Deal'}: ${d.title}`.slice(0, 110),
        body: `${fmt(d)} ${d.subtitle ? '· ' + d.subtitle : ''} · ${reason}`.trim(),
        url: `/deal/${d.id}`, data: { deal_id: d.id, tag: `deal-${d.id}` },
      }, { deal: true });
      sent++;
    }
  }

  // Group watches: every member gets the alert
  const groups = db.prepare(`SELECT * FROM groups_ WHERE watch_categories!='[]' OR watch_keywords!='[]'`).all();
  for (const g of groups) {
    const cats = J.parse(g.watch_categories, []); const kws = J.parse(g.watch_keywords, []).map((k) => k.toLowerCase());
    const members = db.prepare(`SELECT user_id FROM group_members WHERE group_id=? AND status='member'`).all(g.id);
    for (const d of deals) {
      const text = `${d.title} ${d.subtitle}`.toLowerCase();
      const catOk = !cats.length || cats.includes(d.category);
      const kwOk = !kws.length || kws.some((k) => text.includes(k));
      const priceOk = g.watch_max_price ? d.price != null && d.price <= g.watch_max_price : d.discount_pct >= 30 || d.is_free;
      if (!(catOk && kwOk && priceOk)) continue;
      for (const m of members) {
        if (already.get(m.user_id, d.id)) continue;
        mark.run(m.user_id, d.id, d.price);
        await notify(m.user_id, {
          type: 'deal_group', title: `${g.emoji} ${g.name}: ${d.title}`.slice(0, 110),
          body: `${fmt(d)} · group watch`, url: `/deal/${d.id}`, data: { deal_id: d.id, group_id: g.id, tag: `deal-${d.id}` },
        }, { deal: true });
        sent++;
      }
    }
  }
  return sent;
}

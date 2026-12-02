// "How good is this price?" for things that have no price history yet.
// Compares each listing with what the same thing costs right now on other dates or nearby:
//   flights → the same route (same airports, same trip type) on other dates
//   hotels  → other hotels in the same city for the same group, per night (same star level when possible)
//   events  → the seller's own typical/median ticket price, when they give one
// Real price history (3+ checks) or a seller's "was" price always wins over this.
import { db, J } from '../db.js';

const LIVE = `(expires_at IS NULL OR expires_at > datetime('now','-12 hours'))`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

let cache = { t: 0, map: new Map() };

const partyOf = (d) => (d.price_key || '').split(':')[2] || '2a';
const nightsOf = (d, m) => m.nights || (d.starts_at && d.ends_at ? Math.max(1, Math.round((new Date(d.ends_at) - new Date(d.starts_at)) / 864e5)) : 1);
const starBand = (s) => (s ? Math.round(s) : 0);

export function keysFor(d) {
  const t = J.parse(d.tags, Array.isArray(d.tags) ? d.tags : []);
  if (d.category === 'flight' && d.origin && d.destination) return [`f:${d.origin}-${d.destination}-${t.includes('oneway') ? 'ow' : 'rt'}`];
  if (d.category === 'hotel' && d.city) {
    const m = typeof d.meta === 'string' ? J.parse(d.meta, {}) : d.meta || {};
    const c = d.city.toLowerCase();
    return [`h:${c}|${partyOf(d)}|${starBand(m.stars)}`, `h:${c}|${partyOf(d)}`];
  }
  return [];
}

function rebuild() {
  const groups = new Map();
  const rows = db.prepare(`SELECT category, origin, destination, tags, city, meta, price, price_key, starts_at, ends_at FROM deals
    WHERE ${LIVE} AND price > 0 AND category IN ('flight','hotel')`).all();
  for (const d of rows) {
    const m = J.parse(d.meta, {});
    const unit = d.category === 'hotel' ? d.price / nightsOf(d, m) : d.price;
    for (const k of keysFor(d)) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(unit); }
  }
  const map = new Map();
  for (const [k, list] of groups) {
    const need = k.startsWith('f:') ? 3 : 5; // enough prices to call it "typical"
    if (list.length >= need) map.set(k, { median: median(list), n: list.length });
  }
  cache = { t: Date.now(), map };
}

/** Saving vs. normal: { pct, typical, basis } or null. `d` is a raw deal row. */
export function savingFor(d) {
  if (d.is_free || d.price == null || d.price <= 0) return null;
  if (Date.now() - cache.t > 5 * 60_000) rebuild();
  if (d.baseline && d.baseline > d.price) {
    const pct = Math.round(((d.baseline - d.price) / d.baseline) * 100);
    if (pct >= 3) return { pct, typical: d.baseline, basis: d.category === 'event' ? 'tickets' : 'history' };
  }
  const m = typeof d.meta === 'string' ? J.parse(d.meta, {}) : d.meta || {};
  for (const k of keysFor(d)) {
    const hit = cache.map.get(k); if (!hit) continue;
    const nights = d.category === 'hotel' ? nightsOf(d, m) : 1;
    const unit = d.price / nights;
    const pct = Math.round(((hit.median - unit) / hit.median) * 100);
    return { pct, typical: Math.round(hit.median * nights), basis: d.category === 'hotel' ? (k.split('|').length === 3 ? 'city-stars' : 'city') : 'route', n: hit.n };
  }
  return null;
}

export const resetTypical = () => { cache.t = 0; };

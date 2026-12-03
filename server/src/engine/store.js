import { db, J } from '../db.js';
import { AIRPORTS } from '../airports.js';
const airportCountry = Object.fromEntries(AIRPORTS.map((a) => [a.code, a.country]));

const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Rough "normal price" fallbacks so a brand-new listing can still be judged before history builds up.
const CATEGORY_TYPICAL = { flight: 650, hotel: 210, package: 1800, cruise: 1400, event: 95, restaurant: 45 };

/**
 * Baseline = what this thing normally costs, only from real evidence:
 *   our own price history for this exact key (3+ checks), or the seller's own "was"/typical price.
 * With neither we don't claim a saving at all (no made-up "was $650").
 */
function baselineFor(d) {
  const hist = db.prepare(`SELECT price FROM price_history WHERE price_key=? AND observed_at > datetime('now','-45 days')
    ORDER BY observed_at DESC LIMIT 60`).all(d.price_key).map((r) => r.price);
  if (hist.length >= 3) return Math.max(median(hist), d.original_price || 0);
  if (d.original_price && d.original_price > d.price) return d.original_price;
  return null;
}

export function scoreDeal(d, baseline) {
  if (d.is_free) return { discount: 100, score: 70 }; // free ranks high but below huge price drops
  if (d.price == null) return { discount: 0, score: 5 };
  if (!baseline) {
    // No evidence of a discount yet: rank cheaper-than-typical things a little higher, but claim no saving
    const typical = CATEGORY_TYPICAL[d.category];
    const rel = typical ? Math.max(0, Math.min(1, (typical - d.price) / typical)) : 0;
    return { discount: 0, score: Math.round(8 + rel * 20) };
  }
  const discount = Math.max(0, Math.min(95, ((baseline - d.price) / baseline) * 100));
  let score = 30 + discount * 0.7;
  if (d.tags?.includes('limited')) score += 5;
  if (d.starts_at) {
    const days = (new Date(d.starts_at) - Date.now()) / 864e5;
    if (days > 0 && days < 21) score += 4;
  }
  return { discount: Math.round(discount), score: Math.round(Math.min(100, score)) };
}

/** One-time cleanup of savings that were based on generic typical prices in older versions */
export function clearGuessedBaselines() {
  const n = db.prepare(`UPDATE deals SET baseline=NULL, discount_pct=0
    WHERE (category='flight' AND baseline=650) OR (category='hotel' AND baseline=210) OR (category='package' AND baseline=1800)
       OR (category='cruise' AND baseline=1400) OR (category='event' AND baseline=95) OR (category='restaurant' AND baseline=45)`).run().changes;
  if (n) console.log(`[engine] removed ${n} guessed "normal prices"`);
}

const upsert = db.prepare(`
INSERT INTO deals (source, external_id, price_key, category, title, subtitle, url, image, price, currency, original_price,
  baseline, discount_pct, score, is_free, is_sample, city, country, meta, lat, lon, origin, destination, starts_at, ends_at,
  audience, genres, tags, posted_by, expires_at)
VALUES (@source, @external_id, @price_key, @category, @title, @subtitle, @url, @image, @price, @currency, @original_price,
  @baseline, @discount_pct, @score, @is_free, @is_sample, @city, @country, @meta, @lat, @lon, @origin, @destination, @starts_at, @ends_at,
  @audience, @genres, @tags, @posted_by, @expires_at)
ON CONFLICT(source, external_id) DO UPDATE SET
  title=excluded.title, subtitle=excluded.subtitle, url=excluded.url, image=excluded.image,
  price=excluded.price, original_price=excluded.original_price, baseline=excluded.baseline,
  discount_pct=excluded.discount_pct, score=excluded.score, is_free=excluded.is_free,
  starts_at=excluded.starts_at, ends_at=excluded.ends_at, tags=excluded.tags, genres=excluded.genres,
  expires_at=excluded.expires_at, city=excluded.city, country=excluded.country, meta=excluded.meta, lat=excluded.lat, lon=excluded.lon,
  audience=excluded.audience, last_seen=datetime('now')
RETURNING id`);

const addHistory = db.prepare('INSERT INTO price_history(price_key, price) VALUES(?,?)');

/** Save a batch of normalized deals. Returns the stored rows (with id). */
export function storeDeals(list) {
  const out = [];
  const tx = db.transaction((items) => {
    for (const raw of items) {
      const d = normalize(raw);
      if (!d) continue;
      const baseline = baselineFor(d);
      const { discount, score } = scoreDeal(d, baseline);
      const row = upsert.get({
        ...d, baseline, discount_pct: discount, score,
        is_free: d.is_free ? 1 : 0, is_sample: d.is_sample ? 1 : 0,
        audience: J.str(d.audience), genres: J.str(d.genres), tags: J.str(d.tags), meta: J.str(d.meta || {}),
      });
      if (d.price != null) addHistory.run(d.price_key, d.price);
      out.push({ ...d, id: row.id, baseline, discount_pct: discount, score });
    }
  });
  tx(list);
  return out;
}

function normalize(d) {
  if (!d?.source || !d.external_id || !d.title || !d.category) return null;
  const price = d.price == null || Number.isNaN(Number(d.price)) ? null : Number(d.price);
  return {
    source: d.source, external_id: String(d.external_id), price_key: d.price_key || `${d.source}:${d.external_id}`,
    category: d.category, title: String(d.title).slice(0, 200), subtitle: (d.subtitle || '').slice(0, 300),
    url: d.url || '', image: d.image || '', price, currency: d.currency || 'CAD',
    original_price: d.original_price ? Number(d.original_price) : null,
    is_free: d.is_free || price === 0, is_sample: !!d.is_sample,
    city: d.city || '', lat: d.lat ?? null, lon: d.lon ?? null,
    country: String(d.country || (d.destination && airportCountry[String(d.destination).toUpperCase()]) || '').toUpperCase().slice(0, 2),
    origin: d.origin || null, destination: d.destination || null,
    starts_at: d.starts_at || null, ends_at: d.ends_at || null,
    audience: d.audience || [], genres: (d.genres || []).map((g) => String(g).toLowerCase()), tags: d.tags || [],
    meta: d.meta && typeof d.meta === 'object' ? d.meta : {},
    posted_by: d.posted_by || null, expires_at: d.expires_at || d.ends_at || d.starts_at || null,
  };
}

/** Drop stale listings (not seen for 3 days, or already past). Keeps anything saved/posted. */
export function pruneDeals() {
  db.prepare(`DELETE FROM deals WHERE source!='community' AND (
      last_seen < datetime('now','-3 days') OR (expires_at IS NOT NULL AND expires_at < datetime('now','-1 day')))
    AND id NOT IN (SELECT deal_id FROM saved_deals) AND id NOT IN (SELECT deal_id FROM posts WHERE deal_id IS NOT NULL)`).run();
  // hotel prices go stale fast and pile up (one row per hotel, date and group size): keep only today's
  const h = db.prepare(`DELETE FROM deals WHERE category='hotel' AND source!='community' AND last_seen < datetime('now','-26 hours')
    AND id NOT IN (SELECT deal_id FROM saved_deals) AND id NOT IN (SELECT deal_id FROM posts WHERE deal_id IS NOT NULL)`).run().changes;
  if (h) console.log(`[engine] removed ${h} old hotel prices`);
  db.prepare(`DELETE FROM price_history WHERE observed_at < datetime('now','-120 days')`).run();
}

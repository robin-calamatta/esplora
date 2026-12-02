import { db, J } from '../db.js';
import { airportLabel, cityOf } from '../airports.js';
import { savingFor } from '../engine/typical.js';
import { imageFor } from '../engine/images.js';

export const areFriends = (a, b) => !!db.prepare(`SELECT 1 FROM friendships WHERE status='accepted' AND
  ((requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?))`).get(a, b, b, a);

export const friendIds = (uid) => db.prepare(`SELECT CASE WHEN requester_id=? THEN addressee_id ELSE requester_id END id
  FROM friendships WHERE status='accepted' AND (requester_id=? OR addressee_id=?)`).all(uid, uid, uid).map((r) => r.id);

export const isMember = (gid, uid) => !!db.prepare(`SELECT 1 FROM group_members WHERE group_id=? AND user_id=? AND status='member'`).get(gid, uid);

const enc = encodeURIComponent;

const partyCache = new Map();
export const clearParty = (uid) => partyCache.delete(uid);
export function partyFor(uid) {
  if (!uid) return { adults: 1, children: [] };
  const hit = partyCache.get(uid);
  if (hit && Date.now() - hit.t < 5000) return hit.v;
  const p = db.prepare('SELECT adults, children FROM prefs WHERE user_id=?').get(uid);
  const v = { adults: p?.adults || 1, children: J.parse(p?.children, []) };
  partyCache.set(uid, { t: Date.now(), v });
  return v;
}
const partyText = (pt) => {
  const kids = pt.children.length;
  return `${pt.adults} adult${pt.adults > 1 ? 's' : ''}${kids ? ` and ${kids} child${kids > 1 ? 'ren' : ''}` : ''}`;
};
const day = (s) => (s ? String(s).slice(0, 10) : '');

/**
 * Every deal gets somewhere to go. If the source gave a direct link we use it;
 * otherwise we build a search on the best booking site for that kind of deal.
 */
export function bookingLink(d, pt = { adults: 1, children: [] }) {
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const infants = pt.children.filter((a) => a < 2).length, kids = pt.children.length - infants, people = pt.adults + pt.children.length;
  if (d.url) {
    const h = host(d.url);
    let link = d.url;
    try {
      const u = new URL(d.url);
      if (/aviasales/.test(h)) {
        // Aviasales search paths end with passenger digits: adults, then children and infants if any
        u.pathname = u.pathname.replace(/^(\/search\/[A-Z]{3}\d{4}[A-Z]{3}(?:\d{4})?)\d{1,3}$/, `$1${pt.adults}${kids || infants ? kids : ''}${infants ? infants : ''}`);
        link = u.toString();
      } else if (/seatgeek/.test(h)) { u.searchParams.set('quantity', String(people)); link = u.toString(); }
    } catch { /* keep the original link */ }
    const label = /ticketmaster/.test(h) ? 'Get tickets on Ticketmaster' : /seatgeek/.test(h) ? 'Get tickets on SeatGeek'
      : /aviasales/.test(h) ? `Book for ${partyText(pt)}` : `Open on ${h || 'site'}`;
    return { link, link_label: label, link_is_search: false };
  }
  const city = d.city || '';
  switch (d.category) {
    case 'hotel': {
      const q = new URLSearchParams({ ss: `${d.title} ${city}`.trim(), group_adults: String(pt.adults), group_children: String(pt.children.length), no_rooms: '1' });
      pt.children.forEach((a) => q.append('age', String(a)));
      if (d.starts_at) q.set('checkin', day(d.starts_at));
      if (d.ends_at) q.set('checkout', day(d.ends_at));
      return { link: `https://www.booking.com/searchresults.html?${q}`, link_label: `Check price for ${partyText(pt)}`, link_is_search: true };
    }
    case 'flight': {
      if (d.origin && d.destination) {
        const q = `Flights from ${d.origin} to ${d.destination}${d.starts_at ? ` on ${day(d.starts_at)}` : ''}${d.ends_at ? ` through ${day(d.ends_at)}` : ''} for ${partyText(pt)}`;
        return { link: `https://www.google.com/travel/flights?q=${enc(q)}`, link_label: 'Search on Google Flights', link_is_search: true };
      }
      break;
    }
    case 'package':
      return { link: `https://www.google.com/search?q=${enc(`${d.title} all inclusive deal`)}`, link_label: 'Search this deal', link_is_search: true };
    case 'cruise':
      return { link: `https://www.google.com/search?q=${enc(`${d.title} cruise`)}`, link_label: 'Search this cruise', link_is_search: true };
    case 'event':
      return { link: `https://www.google.com/search?q=${enc(`${d.title} ${city} tickets`)}`, link_label: 'Find tickets', link_is_search: true };
    case 'restaurant':
      return { link: `https://www.google.com/maps/search/${enc(`${d.title} ${city}`)}`, link_label: 'Open in Maps', link_is_search: true };
  }
  return { link: `https://www.google.com/search?q=${enc(`${d.title} ${city}`.trim())}`, link_label: 'Search this deal', link_is_search: true };
}

/** Rough total for the group. Flights: per-person fare × seats (lap infants ~10%). Events: one ticket each. Labelled as an estimate. */
function groupEstimate(d, pt) {
  if (d.price == null || d.is_free) return null;
  const people = pt.adults + pt.children.length;
  if (people < 2) return null;
  if (d.category === 'flight') {
    const infants = pt.children.filter((a) => a < 2).length, kids = pt.children.length - infants;
    return Math.round(d.price * (pt.adults + kids) + d.price * 0.1 * infants);
  }
  if (d.category === 'event') return Math.round(d.price * people);
  return null;
}
/** Hotels: is this price for the same group as the person's? */
function hotelParty(d, pt, meta) {
  if (d.category !== 'hotel') return {};
  const a = meta.guests || 2, k = meta.children || 0;
  return { price_for: { adults: a, children: k }, party_match: a === pt.adults && k === pt.children.length };
}

export function dealOut(d, uid) {
  if (!d) return null;
  const pt = partyFor(uid);
  const meta = typeof d.meta === 'string' ? J.parse(d.meta, {}) : d.meta || {};
  const save = d._save !== undefined ? d._save : savingFor(d);
  const { _save, ...rest } = d;
  return {
    ...rest, ...bookingLink(d, pt), party: pt, group_total: groupEstimate(d, pt), audience: J.parse(d.audience, []), genres: J.parse(d.genres, []), tags: J.parse(d.tags, []),
    meta, image: imageFor(d), ...hotelParty(d, pt, meta),
    save_pct: save?.pct ?? null, typical_price: save?.typical ?? null, save_basis: save?.basis ?? null,
    ...(d.origin ? { origin_city: cityOf(d.origin), origin_label: airportLabel(d.origin) } : {}),
    ...(d.destination ? { destination_city: cityOf(d.destination), destination_label: airportLabel(d.destination) } : {}),
    is_free: !!d.is_free, is_sample: !!d.is_sample,
    claimed_count: db.prepare(`SELECT COUNT(*) c FROM posts WHERE deal_id=? AND type='claimed'`).get(d.id).c,
    saved: uid ? !!db.prepare('SELECT 1 FROM saved_deals WHERE user_id=? AND deal_id=?').get(uid, d.id) : false,
  };
}

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function bad(res, msg, code = 400) { res.status(code).json({ error: msg }); }

export function parse(schema, body, res) {
  const r = schema.safeParse(body ?? {});
  if (!r.success) { bad(res, r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')); return null; }
  return r.data;
}

import { db, J } from '../db.js';
import { airportLabel, cityOf } from '../airports.js';

export const areFriends = (a, b) => !!db.prepare(`SELECT 1 FROM friendships WHERE status='accepted' AND
  ((requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?))`).get(a, b, b, a);

export const friendIds = (uid) => db.prepare(`SELECT CASE WHEN requester_id=? THEN addressee_id ELSE requester_id END id
  FROM friendships WHERE status='accepted' AND (requester_id=? OR addressee_id=?)`).all(uid, uid, uid).map((r) => r.id);

export const isMember = (gid, uid) => !!db.prepare(`SELECT 1 FROM group_members WHERE group_id=? AND user_id=? AND status='member'`).get(gid, uid);

const enc = encodeURIComponent;
const day = (s) => (s ? String(s).slice(0, 10) : '');

/**
 * Every deal gets somewhere to go. If the source gave a direct link we use it;
 * otherwise we build a search on the best booking site for that kind of deal.
 */
export function bookingLink(d) {
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  if (d.url) {
    const h = host(d.url);
    const label = /ticketmaster/.test(h) ? 'Get tickets on Ticketmaster' : /seatgeek/.test(h) ? 'Get tickets on SeatGeek'
      : /aviasales/.test(h) ? 'Book this flight' : /news\.google/.test(h) ? 'Read the deal' : `Open on ${h || 'site'}`;
    return { link: d.url, link_label: label, link_is_search: false };
  }
  const city = d.city || '';
  switch (d.category) {
    case 'hotel': {
      const q = new URLSearchParams({ ss: `${d.title} ${city}`.trim(), group_adults: '2', no_rooms: '1' });
      if (d.starts_at) q.set('checkin', day(d.starts_at));
      if (d.ends_at) q.set('checkout', day(d.ends_at));
      return { link: `https://www.booking.com/searchresults.html?${q}`, link_label: 'Check price on Booking.com', link_is_search: true };
    }
    case 'flight': {
      if (d.origin && d.destination) {
        const q = `Flights from ${d.origin} to ${d.destination}${d.starts_at ? ` on ${day(d.starts_at)}` : ''}${d.ends_at ? ` through ${day(d.ends_at)}` : ''}`;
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

export function dealOut(d, uid) {
  if (!d) return null;
  return {
    ...d, ...bookingLink(d), audience: J.parse(d.audience, []), genres: J.parse(d.genres, []), tags: J.parse(d.tags, []),
    meta: J.parse(d.meta, {}),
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

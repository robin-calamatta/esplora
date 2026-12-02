// SeatGeek Platform API — free client_id (seatgeek.com/account/develop).
// Includes resale "lowest_price", which is where truly cheap last-minute tickets show up.
import { config } from '../config.js';
import { getJSON, targets, sleep, audienceFrom } from './util.js';

const lowOf = (s = {}) => s.lowest_price ?? s.lowest_sg_base_price ?? s.lowest_price_good_deals ?? s.lowest_sg_base_price_good_deals ?? null;

// The search list often leaves prices out. Ask for each upcoming unpriced event on its own
// (the single-event lookup usually includes the ticket stats). Limited per run to stay polite.
async function fillPrices(list, max = 120) {
  const seen = new Set();
  const todo = list.filter((d) => d.price == null && d.meta.listings !== 0 && !seen.has(d.external_id) && seen.add(d.external_id)).slice(0, max);
  let got = 0;
  for (const d of todo) {
    try {
      const e = await getJSON(`https://api.seatgeek.com/2/events/${d.external_id}?client_id=${config.keys.seatgeek}`);
      const s = e?.stats || {}; const low = lowOf(s);
      if (low != null) { d.price = low; d.original_price = s.median_price || s.average_price || null; got++; }
      d.meta.listings = s.listing_count ?? s.visible_listing_count ?? d.meta.listings;
      if (s.highest_price) d.meta.price_max = s.highest_price;
      for (const x of list) if (x !== d && x.external_id === d.external_id) Object.assign(x, { price: d.price, original_price: d.original_price, meta: d.meta });
    } catch { /* keep it unpriced */ }
    await sleep(120);
  }
  const priced = list.filter((d) => d.price != null).length;
  console.log(`[seatgeek] ${priced}/${list.length} events have a price (${got} filled by event lookup)`);
}

export default {
  name: 'seatgeek',
  label: 'SeatGeek',
  enabled: () => !!config.keys.seatgeek,
  async fetch(opts = {}) {
    const places = opts.places || targets().explore;
    const out = [];
    for (const p of places.filter((x) => x.lat != null)) {
      const q = new URLSearchParams({
        client_id: config.keys.seatgeek, lat: p.lat, lon: p.lon, range: `${Math.min(p.radius_km, 300)}km`,
        per_page: '100', sort: 'datetime_utc.asc',
      });
      if (opts.checkin) { q.set('datetime_utc.gte', opts.checkin); q.set('datetime_utc.lte', `${opts.checkout || opts.checkin}T23:59:59`); }
      const json = await getJSON(`https://api.seatgeek.com/2/events?${q}`);
      for (const e of json?.events || []) {
        const s = e.stats || {};
        // SeatGeek often omits prices for API partners now; keep the event anyway (it still links to tickets)
        const low = lowOf(s);
        const genres = (e.performers || []).flatMap((pf) => (pf.genres || []).map((g) => g.name)).concat(e.type ? [e.type.replace(/_/g, ' ')] : []);
        out.push({
          source: 'seatgeek', external_id: e.id, category: 'event',
          title: e.short_title || e.title, subtitle: [e.venue?.name, e.venue?.city].filter(Boolean).join(' · '),
          url: e.url, image: e.performers?.[0]?.image,
          price: low, original_price: low != null ? (s.median_price || s.average_price || null) : null, currency: 'USD',
          city: e.venue?.city, country: (e.venue?.country || p.country || '').slice(0, 2), lat: e.venue?.location?.lat, lon: e.venue?.location?.lon,
          starts_at: e.datetime_utc ? e.datetime_utc + 'Z' : null, genres,
          audience: audienceFrom(`${e.title} ${e.type}`),
          tags: s.listing_count && s.listing_count < 10 ? ['limited'] : [],
          meta: { venue: e.venue?.name || null, address: [e.venue?.address, e.venue?.extended_address].filter(Boolean).join(', ') || null,
            local_time: e.datetime_local || null, kind: e.type ? e.type.replace(/_/g, ' ') : null, listings: s.listing_count ?? null, price_max: s.highest_price ?? null },
        });
      }
      await sleep(300);
    }
    await fillPrices(out);
    return out;
  },
};

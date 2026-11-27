// SeatGeek Platform API — free client_id (seatgeek.com/account/develop).
// Includes resale "lowest_price", which is where truly cheap last-minute tickets show up.
import { config } from '../config.js';
import { getJSON, targets, sleep, audienceFrom } from './util.js';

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
      const json = await getJSON(`https://api.seatgeek.com/2/events?${q}`);
      for (const e of json?.events || []) {
        const s = e.stats || {};
        // SeatGeek often omits prices for API partners now; keep the event anyway (it still links to tickets)
        const low = s.lowest_price ?? s.lowest_sg_base_price ?? s.lowest_price_good_deals ?? null;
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
            local_time: e.datetime_local || null, kind: e.type ? e.type.replace(/_/g, ' ') : null, listings: s.listing_count ?? null },
        });
      }
      await sleep(300);
    }
    return out;
  },
};

// SeatGeek Platform API — free client_id (seatgeek.com/account/develop).
// Includes resale "lowest_price", which is where truly cheap last-minute tickets show up.
import { config } from '../config.js';
import { getJSON, targets, sleep, audienceFrom } from './util.js';

export default {
  name: 'seatgeek',
  label: 'SeatGeek',
  enabled: () => !!config.keys.seatgeek,
  async fetch() {
    const { explore: places } = targets();
    const out = [];
    for (const p of places.filter((x) => x.lat != null)) {
      const q = new URLSearchParams({
        client_id: config.keys.seatgeek, lat: p.lat, lon: p.lon, range: `${Math.min(p.radius_km, 300)}km`,
        per_page: '100', sort: 'datetime_utc.asc',
      });
      const json = await getJSON(`https://api.seatgeek.com/2/events?${q}`);
      for (const e of json?.events || []) {
        const s = e.stats || {};
        if (s.lowest_price == null) continue;
        const genres = (e.performers || []).flatMap((pf) => (pf.genres || []).map((g) => g.name)).concat(e.type ? [e.type.replace(/_/g, ' ')] : []);
        out.push({
          source: 'seatgeek', external_id: e.id, category: 'event',
          title: e.short_title || e.title, subtitle: [e.venue?.name, e.venue?.city].filter(Boolean).join(' · '),
          url: e.url, image: e.performers?.[0]?.image,
          price: s.lowest_price, original_price: s.median_price || s.average_price || null, currency: 'USD',
          city: e.venue?.city, country: (e.venue?.country || p.country || '').slice(0, 2), lat: e.venue?.location?.lat, lon: e.venue?.location?.lon,
          starts_at: e.datetime_utc ? e.datetime_utc + 'Z' : null, genres,
          audience: audienceFrom(`${e.title} ${e.type}`),
          tags: s.listing_count && s.listing_count < 10 ? ['limited'] : [],
        });
      }
      await sleep(300);
    }
    return out;
  },
};

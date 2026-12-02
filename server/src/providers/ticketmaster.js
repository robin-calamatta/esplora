// Ticketmaster Discovery API — free key (developer.ticketmaster.com), ~5,000 calls/day.
// Gives concerts, sports, theatre, family shows with face-value price ranges and genre classifications.
import { config } from '../config.js';
import { getJSON, targets, sleep, audienceFrom } from './util.js';

export default {
  name: 'ticketmaster',
  label: 'Ticketmaster',
  enabled: () => !!config.keys.ticketmaster,
  async fetch(opts = {}) {
    const places = opts.places || targets().explore;
    const out = [];
    for (const p of places) {
      const q = new URLSearchParams({ apikey: config.keys.ticketmaster, size: '100', sort: 'date,asc' });
      if (p.lat != null) { q.set('latlong', `${p.lat},${p.lon}`); q.set('radius', String(Math.min(p.radius_km, 300))); q.set('unit', 'km'); }
      else q.set('city', p.city);
      if (opts.checkin) { q.set('startDateTime', `${opts.checkin}T00:00:00Z`); q.set('endDateTime', `${opts.checkout || opts.checkin}T23:59:59Z`); }
      const json = await getJSON(`https://app.ticketmaster.com/discovery/v2/events.json?${q}`);
      for (const e of json?._embedded?.events || []) {
        const venue = e._embedded?.venues?.[0];
        const pr = e.priceRanges?.[0];
        const cls = e.classifications?.[0] || {};
        const genres = [cls.genre?.name, cls.subGenre?.name, cls.segment?.name].filter((g) => g && g !== 'Undefined');
        const family = cls.family || /family/i.test(cls.segment?.name || '');
        out.push({
          source: 'ticketmaster', external_id: e.id, category: 'event',
          title: e.name, subtitle: [venue?.name, venue?.city?.name].filter(Boolean).join(' · '),
          url: e.url, image: (e.images || []).sort((a, b) => b.width - a.width)[0]?.url,
          price: pr?.min ?? null, original_price: pr?.max && pr?.min ? (pr.min + pr.max) / 2 : null, currency: pr?.currency || p.currency,
          city: venue?.city?.name || p.city, country: venue?.country?.countryCode || p.country, lat: venue?.location ? Number(venue.location.latitude) : null,
          lon: venue?.location ? Number(venue.location.longitude) : null,
          starts_at: e.dates?.start?.dateTime || e.dates?.start?.localDate, genres,
          audience: family ? ['family'] : audienceFrom(e.name),
          tags: e.dates?.status?.code === 'onsale' ? ['onsale'] : [],
          meta: { venue: venue?.name || null, address: [venue?.address?.line1, venue?.city?.name].filter(Boolean).join(', ') || null,
            local_time: e.dates?.start?.localDate ? `${e.dates.start.localDate}T${e.dates.start.localTime || '00:00:00'}` : null, kind: genres[0] || null,
            price_max: pr?.max ?? null, status: e.dates?.status?.code || null,
            onsale_at: e.sales?.public?.startDateTime || null, presale_at: e.sales?.presales?.[0]?.startDateTime || null },
        });
      }
      await sleep(250);
    }
    return out;
  },
};

// LiteAPI (liteapi.travel) — self-serve hotel rates. We check a 2-night stay in each place people
// follow and in the cities they fly to cheaply, and keep per-hotel price history to spot drops.
import { config } from '../config.js';
import { getJSON, targets, sleep, ymd, addDays } from './util.js';

import { db, J } from '../db.js';
export function topParties(max = 2) {
  const rows = db.prepare('SELECT adults, children, COUNT(*) n FROM prefs GROUP BY adults, children ORDER BY n DESC LIMIT ?').all(max);
  const list = rows.map((r) => ({ adults: r.adults || 1, children: J.parse(r.children, []) }));
  return list.length ? list : [{ adults: 2, children: [] }];
}

const H = () => ({ 'X-API-Key': config.keys.liteapi, 'Content-Type': 'application/json', Accept: 'application/json' });

export default {
  name: 'liteapi',
  label: 'LiteAPI hotels',
  enabled: () => !!config.keys.liteapi,
  async fetch(opts = {}) {
    const places = opts.places || targets().explore;
    // Background checks price hotels for the group sizes people actually set (most common first)
    const parties = opts.party ? [opts.party] : topParties();
    const out = [];
    for (const party of parties) out.push(...await this.fetchFor(places, party, opts));
    return out;
  },
  async fetchFor(places, party, opts) {
    const partyKey = `${party.adults}a${party.children.join('-')}`;
    const out = [];
    for (const p of places.filter((x) => x.city && x.country)) {
      const checkin = opts.checkin || ymd(addDays(14)); const checkout = opts.checkout || ymd(addDays(16));
      const nights = Math.max(1, Math.round((new Date(checkout) - new Date(checkin)) / 864e5));
      const list = await getJSON(`https://api.liteapi.travel/v3.0/data/hotels?countryCode=${encodeURIComponent(p.country)}&cityName=${encodeURIComponent(p.city)}&limit=40`, { headers: H() });
      const hotels = list?.data || [];
      if (!hotels.length) continue;
      const byId = Object.fromEntries(hotels.map((h) => [h.id, h]));
      const rates = await getJSON('https://api.liteapi.travel/v3.0/hotels/rates', {
        method: 'POST', headers: H(),
        body: JSON.stringify({ hotelIds: hotels.map((h) => h.id), checkin, checkout, currency: p.currency || 'CAD',
          guestNationality: p.country, occupancies: [party.children.length ? { adults: party.adults, children: party.children } : { adults: party.adults }], timeout: 8 }),
      }, 30000);
      for (const r of rates?.data || []) {
        const h = byId[r.hotelId]; if (!h) continue;
        const rate = r.roomTypes?.[0]?.rates?.[0];
        const total = rate?.retailRate?.total?.[0]?.amount ?? r.roomTypes?.[0]?.offerRetailRate?.amount;
        const suggested = rate?.retailRate?.suggestedSellingPrice?.[0]?.amount;
        if (!total) continue;
        out.push({
          source: 'liteapi', external_id: `${h.id}-${checkin}-${nights}n-${partyKey}`, price_key: `hotel:${h.id}:${partyKey}:${nights}n`,
          category: 'hotel', title: h.name, subtitle: [h.stars ? `${'★'.repeat(Math.round(h.stars))}` : '', p.city, `${new Date(checkin + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })} · ${nights} night${nights > 1 ? 's' : ''}`].filter(Boolean).join(' · '),
          image: h.main_photo || h.thumbnail, price: Number(total), original_price: suggested ? Number(suggested) : null,
          currency: p.currency || 'CAD', city: p.city, country: p.country, lat: h.latitude, lon: h.longitude,
          starts_at: checkin, ends_at: checkout, url: '', audience: [],
          meta: { hotel_id: h.id, stars: h.stars || null, rating: h.rating || null, address: h.address || null, nights, guests: party.adults, children: party.children.length, board: rate?.boardName || null,
            refundable: rate?.cancellationPolicies?.refundableTag ? rate.cancellationPolicies.refundableTag === 'RFN' : null },
        });
      }
      await sleep(500);
    }
    return out;
  },
};

// Duffel — self-serve flight search (duffel.com). Used for specific route watches people add
// (e.g. YYZ→LIS in March under $600). Test tokens return sandbox airlines; live tokens return real fares.
import { config } from '../config.js';
import { db } from '../db.js';
import { getJSON, sleep, ymd, addDays } from './util.js';

export default {
  name: 'duffel',
  label: 'Duffel (route watches)',
  enabled: () => !!config.keys.duffel,
  async fetch() {
    const watches = db.prepare(`SELECT DISTINCT origin, destination, date_from, date_to FROM watches
      WHERE kind='route' AND origin IS NOT NULL AND destination IS NOT NULL LIMIT 30`).all();
    const out = [];
    for (const w of watches) {
      const dep = w.date_from && new Date(w.date_from) > new Date() ? w.date_from : ymd(addDays(21));
      const ret = w.date_to && w.date_to > dep ? w.date_to : ymd(addDays(7, new Date(dep).getTime()));
      const json = await getJSON('https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=20000', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.keys.duffel}`, 'Duffel-Version': 'v2', 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: {
          slices: [{ origin: w.origin, destination: w.destination, departure_date: dep }, { origin: w.destination, destination: w.origin, departure_date: ret }],
          passengers: [{ type: 'adult' }], cabin_class: 'economy',
        } }),
      }, 40000);
      const offers = (json?.data?.offers || []).sort((a, b) => Number(a.total_amount) - Number(b.total_amount)).slice(0, 3);
      for (const o of offers) {
        const s0 = o.slices?.[0];
        out.push({
          source: 'duffel', external_id: `${w.origin}-${w.destination}-${dep}-${ret}-${o.owner?.iata_code}`,
          price_key: `flight:${w.origin}-${w.destination}:${dep.slice(0, 7)}`,
          category: 'flight', title: `${w.origin} → ${w.destination}`,
          subtitle: `${o.owner?.name || ''} · ${(s0?.segments?.length || 1) - 1 === 0 ? 'nonstop' : `${s0.segments.length - 1} stop`} · ${dep} → ${ret}`,
          price: Number(o.total_amount), currency: o.total_currency, origin: w.origin, destination: w.destination,
          starts_at: dep, ends_at: ret, url: '', tags: [],
        });
      }
      await sleep(500);
    }
    return out;
  },
};

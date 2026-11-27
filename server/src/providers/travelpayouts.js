// Travelpayouts / Aviasales Data API — free with a Travelpayouts affiliate account (travelpayouts.com).
// Returns the cheapest recently-seen fares from an origin, which is exactly the "where can I go cheap" signal.
import { config } from '../config.js';
import { getJSON, targets, sleep, ymd } from './util.js';

function toDeal(f, month, currency) {
  const link = f.link ? `https://www.aviasales.com${f.link}${config.keys.travelpayoutsMarker ? `&marker=${config.keys.travelpayoutsMarker}` : ''}` : '';
  return {
    source: 'travelpayouts', external_id: `${f.origin}-${f.destination}-${f.departure_at?.slice(0, 10)}-${f.return_at?.slice(0, 10)}`,
    price_key: `flight:${f.origin}-${f.destination}:${month}`, // history per route-month, so drops are compared fairly
    category: 'flight', title: `${f.origin_airport || f.origin} → ${f.destination_airport || f.destination}`,
    subtitle: `${f.airline || ''} · ${f.transfers === 0 ? 'nonstop' : `${f.transfers ?? '?'} stop`} · ${f.departure_at?.slice(0, 10)}${f.return_at ? ' → ' + f.return_at.slice(0, 10) : ''}`,
    url: link, price: f.price, currency: (currency || 'CAD').toUpperCase(),
    origin: f.origin, destination: f.destination, starts_at: f.departure_at, ends_at: f.return_at,
    tags: f.transfers === 0 ? ['nonstop'] : [],
  };
}

export default {
  name: 'travelpayouts',
  label: 'Aviasales (Travelpayouts)',
  enabled: () => !!config.keys.travelpayouts,
  async fetch() {
    const { airports, routes } = targets();
    const out = [];
    for (const a of airports) {
      // search the next 3 months, or the user's window
      const months = [];
      const start = a.date_from ? new Date(a.date_from) : new Date();
      for (let i = 0; i < 3; i++) { const d = new Date(start); d.setMonth(d.getMonth() + i); months.push(ymd(d).slice(0, 7)); }
      for (const month of months) {
        const q = new URLSearchParams({
          origin: a.code, departure_at: month, currency: (a.currency || 'cad').toLowerCase(), sorting: 'price',
          unique: 'true', one_way: 'false', direct: 'false', limit: '30', token: config.keys.travelpayouts,
        });
        const json = await getJSON(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${q}`);
        for (const f of json?.data || []) out.push(toDeal(f, month, a.currency));
        await sleep(300);
      }
    }
    // Fares to the specific places people said they want to go (next 2 months)
    for (const r of routes) {
      for (let i = 0; i < 2; i++) {
        const d = new Date(r.date_from && new Date(r.date_from) > new Date() ? r.date_from : Date.now()); d.setMonth(d.getMonth() + i);
        const month = ymd(d).slice(0, 7);
        const q = new URLSearchParams({ origin: r.origin, destination: r.destination, departure_at: month, currency: (r.currency || 'cad').toLowerCase(),
          sorting: 'price', unique: 'false', one_way: 'false', limit: '5', token: config.keys.travelpayouts });
        const json = await getJSON(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${q}`);
        for (const f of json?.data || []) out.push(toDeal(f, month, r.currency));
        await sleep(300);
      }
    }
    return out;
  },
};

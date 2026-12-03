// Travelpayouts / Aviasales Data API — free with a Travelpayouts affiliate account (travelpayouts.com).
// Returns the cheapest recently-seen fares from an origin, which is exactly the "where can I go cheap" signal.
import { config } from '../config.js';
import { getJSON, targets, sleep, ymd } from './util.js';
import { nearbyAirports, cityOf, airlineName } from '../airports.js';

function toDeal(f, month, currency, oneWay = false, nearbyOf = null) {
  const link = f.link ? `https://www.aviasales.com${f.link}${config.keys.travelpayoutsMarker ? `&marker=${config.keys.travelpayoutsMarker}` : ''}` : '';
  const dep = f.departure_at?.slice(0, 10); const ret = f.return_at?.slice(0, 10);
  const stops = f.transfers ?? null;
  const nights = !oneWay && dep && ret ? Math.round((new Date(ret) - new Date(dep)) / 864e5) : null;
  const fmt = (d) => new Date(d + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  return {
    source: 'travelpayouts', external_id: `${f.origin}-${f.destination}-${dep}-${ret || 'ow'}`,
    price_key: `flight:${f.origin}-${f.destination}:${month}:${oneWay ? 'ow' : 'rt'}`, // history per route-month-type, so drops compare fairly
    category: 'flight', title: `${cityOf(f.origin)} → ${cityOf(f.destination)}`,
    subtitle: [oneWay ? `One way · ${fmt(dep)}` : `${fmt(dep)} – ${ret ? fmt(ret) : '?'}${nights ? ` · ${nights} nights` : ''}`,
      stops === 0 ? 'Nonstop' : stops != null ? `${stops} stop${stops > 1 ? 's' : ''}` : '', airlineName(f.airline)].filter(Boolean).join(' · '),
    url: link, price: f.price, currency: (currency || 'CAD').toUpperCase(),
    origin: f.origin, destination: f.destination, starts_at: f.departure_at, ends_at: oneWay ? null : f.return_at,
    tags: [stops === 0 ? 'nonstop' : null, oneWay ? 'oneway' : 'roundtrip'].filter(Boolean),
    meta: { airline: f.airline || null, airline_name: airlineName(f.airline) || null, stops, one_way: oneWay, nights,
      duration_min: f.duration || f.duration_to || null, flight_number: f.flight_number || null, nearby_of: nearbyOf || null },
  };
}

/** Cheapest fares for specific origin→destination pairs over the next few months (used by trip search). */
async function searchRoutes(routes, months, depart, ret) {
  const out = [];
  if (depart) {
    // exact dates picked on the home screen (plus the whole month around them, for flexible travellers)
    for (const r of routes) {
      for (const [dep, back, oneWay] of [[depart, ret, !ret], [depart.slice(0, 7), ret ? ret.slice(0, 7) : null, !ret]]) {
        const q = new URLSearchParams({ origin: r.origin, departure_at: dep, currency: (r.currency || 'cad').toLowerCase(),
          sorting: 'price', unique: r.destination ? 'false' : 'true', one_way: String(oneWay), limit: r.destination ? '15' : '100', token: config.keys.travelpayouts });
        if (r.destination) q.set('destination', r.destination); // no destination = cheapest to anywhere
        if (back) q.set('return_at', back);
        try {
          const json = await getJSON(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${q}`);
          for (const f of json?.data || []) out.push(toDeal(f, depart.slice(0, 7), r.currency, oneWay));
        } catch (e) { console.warn(`[travelpayouts] ${r.origin}-${r.destination || 'anywhere'} ${dep}: ${e.message}`); }
        await sleep(250);
      }
    }
    return out;
  }
  for (const r of routes) {
    for (let i = 0; i < months; i++) {
      const d = new Date(); d.setMonth(d.getMonth() + i); const month = ymd(d).slice(0, 7);
      for (const oneWay of [false, true]) {
        const q = new URLSearchParams({ origin: r.origin, destination: r.destination, departure_at: month, currency: (r.currency || 'cad').toLowerCase(),
          sorting: 'price', unique: 'false', one_way: String(oneWay), limit: '10', token: config.keys.travelpayouts });
        try {
          const json = await getJSON(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${q}`);
          for (const f of json?.data || []) out.push(toDeal(f, month, r.currency, oneWay));
        } catch (e) { console.warn(`[travelpayouts] ${r.origin}-${r.destination}: ${e.message}`); }
        await sleep(250);
      }
    }
  }
  return out;
}

export default {
  name: 'travelpayouts',
  label: 'Aviasales (Travelpayouts)',
  enabled: () => !!config.keys.travelpayouts,
  async fetch(opts = {}) {
    if (opts.routes) return searchRoutes(opts.routes, opts.months || 4, opts.depart, opts.ret);
    const { airports, routes } = targets();
    const out = [];
    // Cheapest fares to ANYWHERE: from each home airport plus big airports nearby (e.g. YYZ → also YHM, BUF),
    // round trips for the next 6 months and one-ways for the next 3, up to 100 destinations per search.
    const origins = new Map();
    for (const a of airports) {
      origins.set(a.code, a);
      for (const n of nearbyAirports(a.code, 130)) if (!origins.has(n)) origins.set(n, { ...a, code: n, nearbyOf: a.code });
    }
    for (const a of [...origins.values()].slice(0, 12)) {
      const start = a.date_from && new Date(a.date_from) > new Date() ? new Date(a.date_from) : new Date();
      for (let i = 0; i < 6; i++) {
        const d = new Date(start); d.setMonth(d.getMonth() + i); const month = ymd(d).slice(0, 7);
        for (const oneWay of i < 3 ? [false, true] : [false]) {
          const q = new URLSearchParams({
            origin: a.code, departure_at: month, currency: (a.currency || 'cad').toLowerCase(), sorting: 'price',
            unique: 'true', one_way: String(oneWay), direct: 'false', limit: '100', token: config.keys.travelpayouts,
          });
          try {
            const json = await getJSON(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${q}`);
            for (const f of json?.data || []) out.push(toDeal(f, month, a.currency, oneWay, a.nearbyOf));
          } catch (e) { console.warn(`[travelpayouts] ${a.code} ${month}: ${e.message}`); }
          await sleep(350);
        }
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
        for (const f of json?.data || []) out.push(toDeal(f, month, r.currency, false));
        await sleep(300);
      }
    }
    return out;
  },
};

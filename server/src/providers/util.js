import { db, J } from '../db.js';
import { nearestAirport, POPULAR_PLACES } from '../airports.js';

/**
 * What the providers should search, merged across all users so each place is fetched once:
 *  places      — home cities + "places I want to go" (events, local deals)
 *  explore     — places + popular destinations when anyone has "travel deals anywhere" on (hotels, events)
 *  airports    — home airports (cheapest-anywhere fares)
 *  routes      — home airport → destination airport pairs (fares to the places people want to go)
 */
export function targets() {
  const rows = db.prepare('SELECT * FROM prefs').all();
  const places = new Map(); const airports = new Map(); const genres = new Set(); const routes = new Map();
  let anyAnywhere = false;
  const addPlace = (pl, currency) => {
    if (pl.lat != null && pl.lon != null) {
      const k = `${Number(pl.lat).toFixed(1)},${Number(pl.lon).toFixed(1)}`;
      const prev = places.get(k);
      places.set(k, { lat: Number(pl.lat), lon: Number(pl.lon), city: pl.city, country: pl.country, currency: currency || prev?.currency,
        radius_km: Math.max(prev?.radius_km || 0, pl.radius_km || 50) });
    } else if (pl.city) places.set(pl.city.toLowerCase(), { city: pl.city, country: pl.country, currency, radius_km: pl.radius_km || 50 });
  };
  for (const r of rows) {
    addPlace(r, r.currency);
    const dests = J.parse(r.destinations, []);
    dests.forEach((d) => addPlace(d, r.currency));
    if (r.anywhere) anyAnywhere = true;
    if (r.home_airport) {
      const code = r.home_airport.toUpperCase();
      airports.set(code, { code, currency: r.currency, date_from: r.date_from, date_to: r.date_to });
      for (const d of dests) {
        const a = nearestAirport(d.lat, d.lon);
        if (a && a.code !== code) routes.set(`${code}-${a.code}`, { origin: code, destination: a.code, currency: r.currency, date_from: r.date_from });
      }
    }
    J.parse(r.genres, []).forEach((g) => genres.add(g.toLowerCase()));
  }
  const placeList = [...places.values()];
  const explore = [...placeList];
  if (anyAnywhere) for (const p of POPULAR_PLACES) {
    if (!placeList.some((x) => x.lat != null && Math.abs(x.lat - p.lat) < 0.3 && Math.abs(x.lon - p.lon) < 0.3)) explore.push({ ...p, currency: placeList[0]?.currency || 'CAD', radius_km: 30 });
  }
  return { places: placeList.slice(0, 60), explore: explore.slice(0, 70), airports: [...airports.values()].slice(0, 25),
    routes: [...routes.values()].slice(0, 30), genres: [...genres] };
}

export async function getJSON(url, opts = {}, timeoutMs = 15000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal, headers: { 'User-Agent': 'EsploraDeals/1.0', Accept: 'application/json', ...(opts.headers || {}) } });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} ${(await r.text()).slice(0, 200)}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const ymd = (d) => new Date(d).toISOString().slice(0, 10);
export const addDays = (n, from = Date.now()) => new Date(from + n * 864e5);

/** Guess who a listing suits from its text. */
export function audienceFrom(text) {
  const t = text.toLowerCase(); const a = new Set();
  if (/(family|kids|children|all ages|disney|zoo|aquarium|resort)/.test(t)) a.add('family');
  if (/(couple|romantic|adults only|honeymoon|wine)/.test(t)) a.add('couple');
  if (/(solo|hostel|backpack)/.test(t)) a.add('solo');
  if (/(group|party|festival)/.test(t)) a.add('group');
  return [...a];
}

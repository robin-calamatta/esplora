import { db, J } from '../db.js';

/** Distinct places/airports/genres people care about, so each provider only queries what's needed. */
export function targets() {
  const rows = db.prepare('SELECT * FROM prefs').all();
  const places = new Map(); const airports = new Map(); const genres = new Set();
  for (const r of rows) {
    if (r.lat != null && r.lon != null) {
      const k = `${r.lat.toFixed(1)},${r.lon.toFixed(1)}`;
      const prev = places.get(k);
      places.set(k, { lat: r.lat, lon: r.lon, city: r.city, country: r.country, currency: r.currency,
        radius_km: Math.max(prev?.radius_km || 0, r.radius_km) });
    } else if (r.city) {
      places.set(r.city.toLowerCase(), { city: r.city, country: r.country, currency: r.currency, radius_km: r.radius_km });
    }
    if (r.home_airport) airports.set(r.home_airport.toUpperCase(), { code: r.home_airport.toUpperCase(), currency: r.currency, date_from: r.date_from, date_to: r.date_to });
    J.parse(r.genres, []).forEach((g) => genres.add(g.toLowerCase()));
  }
  return { places: [...places.values()].slice(0, 40), airports: [...airports.values()].slice(0, 25), genres: [...genres] };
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

// Photos for listings that come without one (flights, some hotels and events):
// a picture of the destination city from Wikipedia (free, no key). Looked up once per city and cached.
import { db } from '../db.js';
import { AIRPORT_BY_CODE, cityOf } from '../airports.js';

db.exec(`CREATE TABLE IF NOT EXISTS place_images (
  name TEXT PRIMARY KEY, url TEXT NOT NULL DEFAULT '', fetched_at TEXT NOT NULL DEFAULT (datetime('now')))`);

const regionName = (() => { try { const n = new Intl.DisplayNames(['en'], { type: 'region' }); return (c) => { try { return n.of(c); } catch { return ''; } }; } catch { return () => ''; } })();

let mem = null;
const load = () => { mem = new Map(db.prepare("SELECT name, url FROM place_images WHERE url!=''").all().map((r) => [r.name, r.url])); };

const placeName = (d) => {
  if (d.category === 'flight' && d.destination) return cityOf(d.destination);
  return d.city || '';
};
const keyOf = (name, country) => `${name}|${(country || '').toUpperCase()}`.toLowerCase();

/** Image to show for a deal: its own, else a photo of the place */
export function imageFor(d) {
  if (d.image) return d.image;
  if (!mem) load();
  const name = placeName(d); if (!name) return '';
  const country = d.category === 'flight' ? AIRPORT_BY_CODE[d.destination]?.country || d.country : d.country;
  return mem.get(keyOf(name, country)) || '';
}

const ALIAS = { US: ['United States', 'U.S.', 'American'], GB: ['United Kingdom', 'England', 'Scotland', 'Wales', 'British'],
  AE: ['United Arab Emirates', 'Emirati', 'Dubai'], DO: ['Dominican Republic'], NL: ['Netherlands', 'Dutch'], CZ: ['Czech'], KR: ['South Korea', 'Korea'] };
const mentions = (text, country) => {
  if (!country) return true;
  const names = [regionName(country), ...(ALIAS[country.toUpperCase()] || [])].filter(Boolean);
  return names.some((n) => text.includes(n));
};

async function lookup(title) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`,
      { signal: ctl.signal, headers: { 'User-Agent': 'EsploraDeals/1.0 (travel deals app; city photos)', Accept: 'application/json' } });
    if (r.status === 404) return null;
    if (!r.ok) return false; // try again next time
    const j = await r.json();
    if (j.type !== 'standard' || !j.thumbnail?.source) return null;
    if (/\.svg$/i.test(j.originalimage?.source || '')) return null; // flags, maps, logos
    let url = j.thumbnail.source;
    if ((j.originalimage?.width || 0) > 800) url = url.replace(/\/\d+px-/, '/800px-');
    return { url, text: `${j.description || ''} ${j.extract || ''}` };
  } catch { return false; } finally { clearTimeout(t); }
}

let running = false;
/** Find photos for places that don't have one yet (a few dozen per run, politely) */
export async function fillPlaceImages(limit = 40) {
  if (running) return 0; running = true;
  try {
    const rows = db.prepare(`SELECT DISTINCT category, destination, city, country FROM deals
      WHERE (image IS NULL OR image='') AND (expires_at IS NULL OR expires_at > datetime('now','-12 hours'))`).all();
    const want = new Map();
    for (const d of rows) {
      const name = placeName(d); if (!name || /^[A-Z]{3}$/.test(name)) continue;
      const country = d.category === 'flight' ? AIRPORT_BY_CODE[d.destination]?.country || d.country : d.country;
      want.set(keyOf(name, country), { name, country });
    }
    const known = new Set(db.prepare(`SELECT name FROM place_images WHERE url!='' OR fetched_at > datetime('now','-14 days')`).all().map((r) => r.name));
    const todo = [...want.entries()].filter(([k]) => !known.has(k)).slice(0, limit);
    const save = db.prepare(`INSERT INTO place_images(name,url,fetched_at) VALUES(?,?,datetime('now'))
      ON CONFLICT(name) DO UPDATE SET url=excluded.url, fetched_at=excluded.fetched_at`);
    let found = 0;
    for (const [k, { name, country }] of todo) {
      const cn = regionName(country || '');
      // Make sure we got the right place (London, Ontario is not London, England)
      let hit = await lookup(name);
      if (hit === false) continue; // network trouble: don't remember a miss
      if ((!hit || !mentions(hit.text, country)) && cn) {
        const alt = await lookup(`${name}, ${cn}`);
        if (alt === false) continue;
        if (alt) hit = alt; else if (hit && !mentions(hit.text, country)) hit = null;
      }
      const url = hit?.url || '';
      save.run(k, url);
      if (url) found++;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (todo.length) { load(); console.log(`[images] ${found}/${todo.length} place photos found`); }
    return found;
  } finally { running = false; }
}

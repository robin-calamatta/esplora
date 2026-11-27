// Sample source so the whole app (feed, alerts, push, groups) can be tried before any API keys exist.
// Every item is flagged is_sample and shown with a "Sample" badge. Disable with DEMO_MODE=false.
import { config } from '../config.js';
import { targets, ymd, addDays } from './util.js';

const DEST = [
  ['LIS', 'Lisbon', 'package'], ['CUN', 'Cancún', 'package'], ['FLL', 'Fort Lauderdale', 'flight'], ['LAX', 'Los Angeles', 'flight'],
  ['NRT', 'Tokyo', 'flight'], ['DUB', 'Dublin', 'flight'], ['PUJ', 'Punta Cana', 'package'], ['MIA', 'Miami', 'cruise'],
  ['YVR', 'Vancouver', 'flight'], ['MCO', 'Orlando', 'package'], ['BCN', 'Barcelona', 'flight'], ['SJU', 'San Juan', 'cruise'],
];
const BASE = { flight: 620, package: 1650, cruise: 1300, hotel: 190, event: 85, restaurant: 40 };
const LOCAL = [
  ['event', 'Indie Rock Night at the Rec Hall', ['rock', 'indie'], ['group']],
  ['event', 'Symphony Pops: Film Scores', ['classical'], ['family', 'couple']],
  ['event', 'Hip-Hop Showcase', ['hip-hop', 'rap'], ['group']],
  ['event', 'Country Under the Lights', ['country'], []],
  ['event', 'Jazz on the Waterfront', ['jazz'], ['couple']],
  ['event', 'EDM Warehouse Party', ['electronic', 'edm'], ['group', 'solo']],
  ['event', 'Hockey: Minor League Home Opener', ['hockey', 'sports'], ['family', 'group']],
  ['event', 'Kids Science Live Show', ['family'], ['family']],
  ['restaurant', '2-for-1 Pasta Tuesdays', [], ['couple', 'family']],
  ['restaurant', 'Kids Eat Free (with adult entrée)', [], ['family']],
  ['restaurant', 'Half-price Wings & Trivia', [], ['group']],
  ['restaurant', 'Prix-fixe 3 courses — Winterlicious-style', [], ['couple']],
  ['hotel', 'Lakeside Inn — midweek escape', [], ['couple']],
  ['hotel', 'Downtown Suites (pool + breakfast)', [], ['family']],
  ['free', 'Free Outdoor Skating + Hot Cocoa', [], ['family']],
  ['free', 'Free Museum Evening', [], ['solo', 'couple']],
  ['free', 'Community Holiday Market & Carols', [], ['family', 'group']],
  ['free', 'Free Yoga in the Park', [], ['solo']],
  ['free', 'Open-mic Comedy (no cover)', ['comedy'], ['group']],
];

// smooth pseudo-random walk: price wobbles over time with occasional sharp dips
const wobble = (seed) => {
  const t = Date.now() / 36e5; // hours
  const s = Math.sin(seed * 12.9898 + t * 0.35) * 0.18 + Math.sin(seed * 3.1 + t * 0.07) * 0.12;
  const dip = Math.sin(seed * 7.7 + t * 0.9) > 0.93 ? -0.38 : 0;
  return 1 + s + dip;
};

export default {
  name: 'demo',
  label: 'Sample data',
  enabled: () => config.demoMode,
  async fetch() {
    const t = targets();
    const places = t.places.length ? t.places : [{ city: 'Toronto', lat: 43.65, lon: -79.38, currency: 'CAD', radius_km: 50 }];
    const airports = t.airports.length ? t.airports : [{ code: 'YYZ', currency: 'CAD' }];
    const out = [];

    airports.forEach((a, ai) => DEST.forEach(([code, city, cat], i) => {
      if (code === a.code) return;
      const seed = ai * 31 + i;
      const base = BASE[cat] * (code === 'NRT' ? 1.8 : 1);
      const price = Math.round(base * wobble(seed));
      const dep = ymd(addDays(20 + (i * 9) % 70));
      const nights = cat === 'cruise' ? 7 : cat === 'package' ? 7 : 6;
      out.push({
        source: 'demo', is_sample: true, external_id: `${cat}-${a.code}-${code}`, price_key: `demo:${cat}:${a.code}-${code}`,
        category: cat, title: cat === 'cruise' ? `${nights}-night Caribbean cruise from ${city}` : cat === 'package' ? `${city} all-inclusive · flight + hotel` : `${a.code} → ${code} (${city})`,
        subtitle: `${dep} · ${nights} nights${cat === 'flight' ? ' · round trip' : ' · per person'}`,
        price, original_price: base, currency: a.currency || 'CAD', origin: a.code, destination: code,
        starts_at: dep, ends_at: ymd(addDays(nights, new Date(dep).getTime())),
        audience: cat === 'package' || cat === 'cruise' ? ['family', 'couple'] : [], url: '',
        tags: price < base * 0.7 ? ['limited'] : [],
      });
    }));

    places.forEach((p, pi) => LOCAL.forEach(([cat, name, genres, audience], i) => {
      const seed = 500 + pi * 17 + i;
      const base = cat === 'free' ? 0 : BASE[cat];
      const price = cat === 'free' ? 0 : Math.max(5, Math.round(base * wobble(seed)));
      const lat = (p.lat ?? 43.65) + Math.sin(seed) * 0.06, lon = (p.lon ?? -79.38) + Math.cos(seed) * 0.08;
      out.push({
        source: 'demo', is_sample: true, external_id: `local-${pi}-${i}`, price_key: `demo:local:${pi}-${i}`,
        category: cat, title: name, subtitle: `${p.city || 'Near you'}${cat === 'restaurant' ? ' · ongoing promo' : ''}`,
        price, original_price: base || null, currency: p.currency || 'CAD', city: p.city || 'Toronto', country: p.country || 'CA', lat, lon,
        starts_at: cat === 'restaurant' ? null : ymd(addDays(2 + (i * 3) % 25)), genres, audience, url: '',
      });
    }));
    return out;
  },
};

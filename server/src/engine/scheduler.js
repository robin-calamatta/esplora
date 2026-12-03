import { config } from '../config.js';
import { db } from '../db.js';
import { storeDeals, pruneDeals, clearGuessedBaselines } from './store.js';
import { matchAndNotify } from './matcher.js';
import demo from '../providers/demo.js';
import ticketmaster from '../providers/ticketmaster.js';
import seatgeek from '../providers/seatgeek.js';
import travelpayouts from '../providers/travelpayouts.js';
import duffel from '../providers/duffel.js';
import liteapi from '../providers/liteapi.js';
import rss from '../providers/rss.js';
import { fillPlaceImages } from './images.js';
import { targets } from '../providers/util.js';
import { resetTypical } from './typical.js';

// Add a provider: write a module with { name, label, enabled(), fetch() → normalized deals[] } and list it here.
export const providers = [demo, ticketmaster, seatgeek, travelpayouts, duffel, liteapi, rss];

const running = new Set();
const recordRun = db.prepare(`INSERT INTO provider_runs(provider,last_run,last_ok,last_error,items) VALUES(@p, datetime('now'), @ok, @err, @n)
  ON CONFLICT(provider) DO UPDATE SET last_run=excluded.last_run, last_ok=COALESCE(excluded.last_ok, provider_runs.last_ok),
  last_error=excluded.last_error, items=excluded.items`);

export async function runProvider(p) {
  if (running.has(p.name) || !p.enabled()) return { skipped: true };
  running.add(p.name);
  const t0 = Date.now();
  try {
    const raw = await p.fetch();
    const stored = storeDeals(raw);
    resetTypical();
    const sent = await matchAndNotify(stored);
    recordRun.run({ p: p.name, ok: new Date().toISOString(), err: null, n: stored.length });
    resetTypical();
    fillPlaceImages().catch(() => {});
    console.log(`[engine] ${p.name}: ${stored.length} items, ${sent} alerts, ${Date.now() - t0}ms`);
    return { items: stored.length, alerts: sent };
  } catch (e) {
    recordRun.run({ p: p.name, ok: null, err: String(e.message).slice(0, 300), n: 0 });
    console.warn(`[engine] ${p.name} failed: ${e.message}`);
    return { error: e.message };
  } finally { running.delete(p.name); }
}

export const runAll = () => Promise.all(providers.map(runProvider));

// When someone sets a new location, fetch for it soon instead of waiting for the next scheduled run.
// Throttled globally so it can't burn through API quotas.
let lastKick = 0, kickTimer = null;
export function kickSoon() {
  if (!config.engineEnabled || kickTimer) return;
  const wait = Math.max(5000, lastKick + 10 * 60_000 - Date.now());
  kickTimer = setTimeout(() => {
    kickTimer = null; lastKick = Date.now();
    providers.filter((p) => p.name !== 'rss').forEach((p) => runProvider(p));
  }, wait);
  kickTimer.unref?.();
}

export function startScheduler() {
  clearGuessedBaselines();
  pruneDeals();
  const gone = db.prepare("DELETE FROM deals WHERE source='rss' AND url LIKE '%news.google.com%'").run().changes;
  if (gone) console.log(`[engine] removed ${gone} news items`);
  if (!config.engineEnabled) return console.log('[engine] disabled (ENGINE_ENABLED=false)');
  for (const p of providers) {
    if (!p.enabled()) continue;
    const mins = config.intervals[p.name] ?? 60;
    setTimeout(() => runProvider(p), 3000 + Math.random() * 5000);
    setInterval(() => runProvider(p), mins * 60_000).unref();
    console.log(`[engine] ${p.label}: every ${mins} min`);
  }
  setInterval(pruneDeals, 6 * 36e5).unref();
  setTimeout(() => fillPlaceImages().catch(() => {}), 20000);
  setInterval(() => fillPlaceImages().catch(() => {}), 30 * 60_000).unref();
}

export function providerStatus() {
  const runs = Object.fromEntries(db.prepare('SELECT * FROM provider_runs').all().map((r) => [r.provider, r]));
  return providers.map((p) => ({ name: p.name, label: p.label, enabled: p.enabled(), interval_min: config.intervals[p.name], ...(runs[p.name] || {}) }));
}

// When someone changes who's travelling, re-check hotel prices for their group in their places
// (home city + places they follow), so listings show prices for the right number of people.
const partyRuns = new Map();
export async function refreshForParty(prefs, party) {
  const liteapi = providers.find((p) => p.name === 'liteapi');
  if (!config.engineEnabled || !liteapi?.enabled() || !prefs) return;
  const key = `${prefs.user_id}|${party.adults}a${party.children.join('-')}`;
  if (Date.now() - (partyRuns.get(key) || 0) < 10 * 60_000) return;
  partyRuns.set(key, Date.now());
  // their own places first, then every destination Esplora watches
  const own = [prefs, ...JSON.parse(prefs.destinations || '[]')].filter((x) => x.city && x.country)
    .map((x) => ({ city: x.city, country: x.country, lat: x.lat, lon: x.lon, currency: prefs.currency, radius_km: 40 }));
  const places = [...own, ...targets().explore.filter((e) => !own.some((o) => o.city === e.city))].slice(0, 45);
  try {
    const stored = storeDeals(await liteapi.fetch({ places, party }));
    console.log(`[engine] hotels re-checked for ${party.adults} adults + ${party.children.length} children: ${stored.length}`);
    resetTypical();
  } catch (e) { console.warn(`[engine] party hotel refresh failed: ${e.message}`); }
}

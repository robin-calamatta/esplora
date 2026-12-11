import { useState, useEffect, useRef } from 'react';
import { get, post, CATS, pushSupport, pushEnabled, enablePush, money, autoLocate, locParams, locLabel, flag, countryName } from '../api.js';
import { DealCard, Skeleton, Empty, useAsync, useRouter, useToast, Sheet, LoadBar, useSticky , Logo } from '../components.jsx';
import { TopBar, useApp } from '../App.jsx';
import TravellersSheet, { partyLabel } from './Travellers.jsx';
import { FilterPanel, NO_FILTERS, filterParams, activeFilters } from './Filters.jsx';

export default function Deals({ mode }) {
  const { me, openDeal, live } = useApp(); const { go } = useRouter();
  const [cat, setCat] = useSticky('esplora_cat', 'all'); const [sort, setSort] = useSticky('esplora_sort', 'foryou'); const [q, setQ] = useState('');
  const [posting, setPosting] = useState(false);
  const [fRaw, setF] = useSticky('esplora_filters', NO_FILTERS); const f = { ...NO_FILTERS, ...fRaw };
  const [fOpen, setFOpen] = useSticky('esplora_filters_open', true);
  const [partyOpen, setPartyOpen] = useState(false);
  const toast = useToast();
  const free = mode === 'free';
  const p = me.prefs;
  const storeKey = free ? 'esplora_loc_free2' : 'esplora_loc';
  const [loc, setLocState] = useState(() => { try { return JSON.parse(localStorage.getItem(storeKey)) || { type: 'anywhere' }; } catch { return { type: 'anywhere' }; } });
  const setLoc = (f) => { setLocState(f); try { localStorage.setItem(storeKey, JSON.stringify(f)); } catch {} };
  const [picking, setPicking] = useState(false);
  const [trip, setTripState] = useState(() => { try { return JSON.parse(localStorage.getItem('esplora_trip')) || null; } catch { return null; } });
  const tripNow = trip || { from: p.home_airport ? { code: p.home_airport } : null, to: { kind: 'anywhere' } };
  const setTrip = (t) => { setTripState(t); try { localStorage.setItem('esplora_trip', JSON.stringify(t)); } catch {} };
  const [searching, setSearching] = useState(null);
  const lp = free ? locParams(loc) : tripParams(tripNow);
  const fp = free ? '' : filterParams(f);
  const [counts, setCounts] = useState(null);
  useEffect(() => { if (!free) get(`/deals/categories?x=1${lp}${fp}`).then(setCounts).catch(() => setCounts(null)); }, [free, lp, fp, live]);
  // Check live prices for a destination (and the picked dates) right away
  const liveSearch = async (t, ff) => {
    const exact = ff.datemode === 'exact' && ff.depart;
    const somewhere = t.to?.kind === 'city' || t.to?.kind === 'country';
    if (!somewhere && !exact) return;
    const dates = exact ? { depart: ff.depart, ...(ff.ret ? { ret: ff.ret } : {}) } : { ...(ff.datefrom ? { depart: ff.datefrom } : {}), ...(ff.dateto ? { ret: ff.dateto } : {}) };
    setSearching(somewhere ? t.to.name : 'your dates');
    try {
      const r = await post('/trip/search', { from: t.from?.code, to: somewhere ? t.to : { kind: 'anywhere' }, ...dates });
      if (r.timedOut) setTimeout(() => refresh(), 20000); // slow sources keep arriving
    } catch { /* list still shows what we have */ }
    setSearching(null); reload();
  };
  // New dates: check live prices for them (exact trip dates search everywhere; a date window searches the picked destination)
  const setFilters = (nf) => {
    setF(nf);
    const exact = nf.datemode === 'exact';
    const changed = exact ? (nf.depart !== f.depart || nf.ret !== f.ret || f.datemode !== 'exact') : (nf.datefrom !== f.datefrom || nf.dateto !== f.dateto);
    if (!changed) return;
    if (exact && nf.depart) liveSearch(tripNow, nf, true);
    else if (!exact && nf.datefrom) liveSearch(tripNow, nf);
  };

  const { data, loading, stale, reload, refresh } = useAsync(async () => {
    if (free) {
      const [a, b, t] = await Promise.all([get(`/deals?category=free&sort=soon&limit=60${lp}`), get(`/deals?free=1&sort=soon&limit=60${lp}`), get('/tickets?free=1')]);
      const seen = new Set(); const deals = [...a, ...b].filter((d) => !seen.has(d.id) && seen.add(d.id));
      return { deals, tickets: t };
    }
    const qs = `${q ? `&q=${encodeURIComponent(q)}` : ''}${lp}${fp}`;
    if (sort === 'foryou') return { deals: await get(`/deals/for-you?category=${cat}${qs}`) };
    return { deals: await get(`/deals?category=${cat}&sort=${sort}&limit=60${qs}`) };
  }, [free, cat, sort, q, lp, fp]);
  // live updates (new alerts etc.) refresh quietly in the background instead of flashing the list
  const firstLive = useRef(true);
  useEffect(() => { if (firstLive.current) { firstLive.current = false; return; } refresh(); }, [live]); // eslint-disable-line

  useEffect(() => { const t = setInterval(refresh, 120000); return () => clearInterval(t); }, [refresh]);

  return (<>
    <TopBar title={free ? 'Free near you' : <span className="logo"><Logo size={32} /><b>Esplora</b></span>} />
    {!free && <SearchBox value={q} onChange={setQ} />}

    {!p.city && !p.home_airport && (
      <LocateHero onDone={reload} />
    )}
    <PushBanner />

    {free ? (
      <div className="chips" style={{ paddingBottom: 6 }}>
        <button className="chip on" onClick={() => setPicking(true)}>{locLabel(loc)} ▾</button>
        {loc.type !== 'anywhere' && <button className="chip sm" onClick={() => setLoc({ type: 'anywhere' })}>Clear ✕</button>}
      </div>
    ) : (
      <TripBar trip={tripNow} prefs={p} searching={searching} onChange={(t) => { setTrip(t); liveSearch(t, f); }} />
    )}
    {searching && <div className="banner" style={{ background: 'var(--brand-soft)' }}><div className="spinner" style={{ width: 20, height: 20, margin: 0, borderWidth: 2 }} />
      <div><b>Checking live prices for {searching}…</b>Flights, hotels and events. This can take up to 30 seconds.</div></div>}
    {!free && <FilterPanel f={f} setF={setFilters} cat={cat} setCat={setCat} counts={counts} sort={sort} setSort={setSort} open={fOpen} setOpen={setFOpen}
      party={partyLabel(p)} onParty={() => setPartyOpen(true)} hasFrom={!!tripNow.from?.code} nearby={!!tripNow.from?.nearby}
      onNearby={(v) => setTrip({ ...tripNow, from: { ...tripNow.from, nearby: v } })} />}
    <TravellersSheet open={partyOpen} onClose={() => setPartyOpen(false)} onSaved={() => {
      reload(); toast('Re-checking hotel prices for your group…'); setTimeout(() => refresh(), 30000); }} />

    {free && <div className="banner" style={{ background: 'var(--brand-soft)' }}><span style={{ fontSize: 24 }}>🎁</span>
      <div style={{ flex: 1 }}><b>Know about something free?</b>Post it so friends and neighbours see it.</div>
      <button className="btn sm" onClick={() => setPosting(true)}>Post</button></div>}

    <LoadBar on={loading} />
    {!free && cat === 'all' && !q && <BestStrip qs={`${lp}${fp}`} live={live} onOpen={openDeal} />}
    {!free && data?.deals?.length > 0 && <div className="section-h" style={{ marginTop: 4 }}><h2>{{ foryou: 'Picked for you', score: 'Biggest savings', price: 'Lowest prices', soon: 'Coming up soon', new: 'Just found' }[sort] || 'Deals'}</h2>
      <span className="muted">{data.deals.length >= 60 ? '60+' : data.deals.length} deals</span></div>}
    {loading && (!data || stale) ? <Skeleton /> : (<>
      {data?.deals.length === 0 && (free
        ? <Empty e="🌤️">Nothing free {loc.type === 'near' ? `within ${p.radius_km} km` : 'here'} yet. Esplora keeps checking. Try 🌍 Anywhere or another place.</Empty>
        : <Empty e="✈️">{activeFilters(f).length ? <>Nothing matches these filters.<br /><button className="btn soft sm" style={{ marginTop: 10 }} onClick={() => setF(NO_FILTERS)}>Reset filters</button></>
          : sort === 'foryou' ? <>Nothing matches your settings here yet.<br /><button className="btn soft sm" style={{ marginTop: 10 }} onClick={() => setSort('price')}>Show everything by lowest price</button></> : 'No deals here right now. Try another destination or category.'}</Empty>)}
      {data?.deals.map((d) => <DealCard key={d.id} d={d} onOpen={openDeal} />)}
      {free && data?.tickets?.length > 0 && (<>
        <div className="section-h"><h2>Free tickets from people</h2><button className="muted" onClick={() => go('/tickets')}>See all</button></div>
        {data.tickets.map((t) => (
          <button key={t.id} className="card deal" onClick={() => go('/tickets')}>
            <div className="thumb">🎟️</div>
            <div className="body"><div className="t">{t.title}</div><div className="s">{t.quantity} × from {t.seller.name}{t.city ? ' · ' + t.city : ''}</div>
              <div className="row"><span className="price" style={{ color: 'var(--mint)' }}>FREE</span></div></div>
          </button>))}
      </>)}
      {!free && !loading && (
        <div style={{ textAlign: 'center', padding: '8px 0 20px' }}><button className="btn soft sm" onClick={() => setPosting(true)}>＋ Share a deal you found</button></div>
      )}
    </>)}
    <LocationPicker open={picking} onClose={() => setPicking(false)} value={loc} onPick={(f) => { setLoc(f); setPicking(false); }} prefs={p} />
    <PostDealSheet open={posting} onClose={() => setPosting(false)} defaultCat={free ? 'free' : 'restaurant'} onPosted={reload} />
  </>);
}

const tripParams = (t) => {
  let q = t.from?.code ? `&from=${t.from.code}${t.from.nearby ? '&nearby=1' : ''}` : '';
  const to = t.to || { kind: 'anywhere' };
  if (to.kind === 'near') q += '&tokind=near';
  if (to.kind === 'country') q += `&tokind=country&tocountry=${to.country}&toname=${encodeURIComponent(to.name)}`;
  if (to.kind === 'city') q += `&tokind=city&to=${to.lat},${to.lon},60&toname=${encodeURIComponent(to.name)}`;
  return q;
};
const POPULAR = [['Cancún', 'MX', 21.1619, -86.8515], ['Punta Cana', 'DO', 18.5601, -68.3725], ['Orlando', 'US', 28.5383, -81.3792], ['Las Vegas', 'US', 36.1699, -115.1398],
  ['New York', 'US', 40.7128, -74.006], ['Miami', 'US', 25.7617, -80.1918], ['Vancouver', 'CA', 49.2827, -123.1207], ['Montreal', 'CA', 45.5019, -73.5674],
  ['London', 'GB', 51.5072, -0.1276], ['Paris', 'FR', 48.8566, 2.3522], ['Lisbon', 'PT', 38.7223, -9.1393], ['Rome', 'IT', 41.9028, 12.4964],
  ['Reykjavík', 'IS', 64.1466, -21.9426], ['Tokyo', 'JP', 35.6762, 139.6503], ['Montego Bay', 'JM', 18.4762, -77.8939], ['Honolulu', 'US', 21.3069, -157.8583]];

function useGeoSearch(q) {
  const [res, setRes] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) return setRes([]);
    const t = setTimeout(() => fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en`)
      .then((r) => r.json()).then((j) => setRes(j.results || [])).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q]);
  return res;
}

function SearchBox({ value, onChange }) {
  const [t, setT] = useState(value);
  useEffect(() => setT(value), [value]);
  useEffect(() => { const x = setTimeout(() => { if (t !== value) onChange(t.trim()); }, 450); return () => clearTimeout(x); }, [t]); // eslint-disable-line
  return (<div style={{ margin: '0 16px 10px', position: 'relative' }}>
    <input className="input" type="search" placeholder="🔎 Search a city, artist, team, hotel, airline…" value={t} onChange={(e) => setT(e.target.value)} style={{ paddingRight: 36 }} />
    {t && <button aria-label="Clear search" onClick={() => { setT(''); onChange(''); }} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-3)' }}>✕</button>}
  </div>);
}

function TripBar({ trip, prefs, onChange, searching }) {
  const [which, setWhich] = useState(null);
  const [fromName, setFromName] = useState(trip.from?.label || '');
  useEffect(() => { if (trip.from?.code && !trip.from.label) get(`/airports/info?code=${trip.from.code}`).then((i) => setFromName(i.label)).catch(() => {}); else setFromName(trip.from?.label || ''); }, [trip.from?.code]); // eslint-disable-line
  const to = trip.to || { kind: 'anywhere' };
  const toText = to.kind === 'anywhere' ? 'Anywhere' : to.kind === 'near' ? `Near ${prefs.city || 'me'}` : `${to.name}${to.kind === 'city' && to.country ? `, ${countryName(to.country)}` : ''}`;
  const box = { flex: 1, minWidth: 0, textAlign: 'left', padding: '9px 12px', borderRadius: 14, background: 'var(--card)', border: '1px solid var(--line)' };
  return (<>
    <div className="card" style={{ margin: '0 16px 10px', padding: 8, display: 'flex', gap: 6, alignItems: 'stretch' }}>
      <button style={box} onClick={() => setWhich('from')}>
        <div className="muted" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.04em' }}>LEAVING FROM</div>
        <div style={{ fontWeight: 700, fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{trip.from?.code ? (fromName.split(' (')[0] || trip.from.code) + ` (${trip.from.code})` : 'Any airport'}</div>
      </button>
      <span style={{ alignSelf: 'center', color: 'var(--ink-3)' }}>→</span>
      <button style={box} onClick={() => setWhich('to')}>
        <div className="muted" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.04em' }}>GOING TO</div>
        <div style={{ fontWeight: 700, fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{searching ? '…' : toText}</div>
      </button>
    </div>
    <FromPicker open={which === 'from'} onClose={() => setWhich(null)} prefs={prefs} onPick={(from) => { setWhich(null); onChange({ ...trip, from }); }} />
    <ToPicker open={which === 'to'} onClose={() => setWhich(null)} prefs={prefs} onPick={(t) => { setWhich(null); onChange({ ...trip, to: t }); }} />
  </>);
}

function FromPicker({ open, onClose, prefs, onPick }) {
  const [q, setQ] = useState(''); const results = useGeoSearch(q); const [airports, setAirports] = useState(null); const [home, setHome] = useState(null);
  useEffect(() => { if (open) { setQ(''); setAirports(null); if (prefs.home_airport) get(`/airports/info?code=${prefs.home_airport}`).then(setHome).catch(() => {}); } }, [open]); // eslint-disable-line
  const pickCity = async (c) => { setAirports({ city: c.name, list: await get(`/airports/near?lat=${c.latitude}&lon=${c.longitude}`) }); };
  return (<Sheet open={open} onClose={onClose}>
    <h2>Leaving from</h2>
    <p className="muted" style={{ marginTop: 0 }}>The airport you’d fly out of. Only flights from this airport are shown, unless you turn on “Nearby airports too”.</p>
    {!airports && <>
      {home && <button className="card person" style={{ margin: '0 0 8px', width: '100%' }} onClick={() => onPick({ code: home.code, label: home.label })}>
        <span style={{ fontSize: 22 }}>🏠</span><div className="who" style={{ textAlign: 'left' }}><b>{home.label}</b><span>Your home airport</span></div></button>}
      <input className="input" placeholder="Search a city (e.g. Toronto, Buffalo, Montreal)" value={q} onChange={(e) => setQ(e.target.value)} style={{ margin: '6px 0 8px' }} />
      {results.map((c) => <button key={c.id} className="kv" style={{ width: '100%' }} onClick={() => pickCity(c)}><span>{c.name}</span><span className="muted">{[c.admin1, c.country].filter(Boolean).join(', ')}</span></button>)}
      <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => onPick(null)}>Any airport (don’t filter flights)</button>
    </>}
    {airports && <>
      <p style={{ margin: '4px 0 8px' }}>Airports near <b>{airports.city}</b>:</p>
      {airports.list.length === 0 && <Empty e="🛫">No major airport nearby. Try a bigger city close to you.</Empty>}
      {airports.list.map((a) => <button key={a.code} className="card person" style={{ margin: '0 0 8px', width: '100%' }} onClick={() => onPick({ code: a.code, label: a.label })}>
        <span style={{ fontSize: 22 }}>✈️</span><div className="who" style={{ textAlign: 'left' }}><b>{a.label}</b><span>{a.km} km away</span></div></button>)}
      <button className="btn ghost block" onClick={() => setAirports(null)}>Back</button>
    </>}
  </Sheet>);
}

function ToPicker({ open, onClose, prefs, onPick }) {
  const [q, setQ] = useState(''); const results = useGeoSearch(q); const [places, setPlaces] = useState(null);
  useEffect(() => { if (open) { setQ(''); get('/deals/places').then(setPlaces).catch(() => {}); } }, [open]);
  const ql = q.trim().toLowerCase();
  const countries = (places?.countries || []).filter((c) => ql.length >= 2 && countryName(c.code).toLowerCase().startsWith(ql));
  const city = (name, country, lat, lon) => onPick({ kind: 'city', name, country, lat: +(+lat).toFixed(4), lon: +(+lon).toFixed(4) });
  return (<Sheet open={open} onClose={onClose}>
    <h2>Going to</h2>
    <p className="muted" style={{ marginTop: 0 }}>Pick a city or country to see flights there, hotels and things to do. Esplora checks live prices when you choose.</p>
    <input className="input" placeholder="Search a city or country (e.g. Lisbon, Mexico)" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 8 }} />
    {!ql && <>
      <div className="card" style={{ padding: '4px 14px', marginBottom: 12 }}>
        <button className="kv" style={{ width: '100%' }} onClick={() => onPick({ kind: 'anywhere' })}><span>🌍 Anywhere</span><span className="muted">all deals</span></button>
        {prefs.lat != null && <button className="kv" style={{ width: '100%' }} onClick={() => onPick({ kind: 'near' })}><span>📍 Near {prefs.city || 'me'}</span><span className="muted">local things to do</span></button>}
      </div>
      <div className="section-h" style={{ margin: '4px 0 8px' }}><h2 style={{ fontSize: 16 }}>Popular trips</h2></div>
      <div className="chips wrap">{POPULAR.map(([n, c, la, lo]) => <button key={n} className="chip sm" onClick={() => city(n, c, la, lo)}>{flag(c)} {n}</button>)}</div>
    </>}
    {countries.map((c) => <button key={c.code} className="kv" style={{ width: '100%' }} onClick={() => onPick({ kind: 'country', name: countryName(c.code), country: c.code })}>
      <span>{flag(c.code)} {countryName(c.code)} <span className="muted">(whole country)</span></span><span className="muted">{c.n} deals</span></button>)}
    {results.map((c) => <button key={c.id} className="kv" style={{ width: '100%' }} onClick={() => city(c.name, c.country_code, c.latitude, c.longitude)}>
      <span>{flag(c.country_code)} {c.name}</span><span className="muted">{[c.admin1, c.country].filter(Boolean).join(', ')}</span></button>)}
  </Sheet>);
}

function LocationPicker({ open, onClose, value, onPick, prefs }) {
  const [data, setData] = useState(null); const [q, setQ] = useState('');
  useEffect(() => { if (open) { setQ(''); get('/deals/places').then(setData).catch(() => setData({ countries: [], cities: [], total: 0 })); } }, [open]);
  const ql = q.trim().toLowerCase();
  const countries = (data?.countries || []).filter((c) => !ql || countryName(c.code).toLowerCase().includes(ql) || c.code.toLowerCase() === ql);
  const cities = (data?.cities || []).filter((c) => !ql || c.city.toLowerCase().includes(ql));
  const on = (f) => JSON.stringify(f) === JSON.stringify(value);
  const Row = ({ f, label, n }) => (
    <button className="kv" style={{ width: '100%', fontWeight: on(f) ? 700 : 400 }} onClick={() => onPick(f)}>
      <span>{label}</span><span className="muted">{n != null ? n : ''}{on(f) ? ' ✓' : ''}</span></button>);
  return (<Sheet open={open} onClose={onClose}>
    <h2>Where?</h2>
    <p className="muted" style={{ marginTop: 0 }}>See deals everywhere, or narrow to a country, city or one of your places.</p>
    <input className="input" placeholder="Search countries or cities…" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10 }} />
    {!ql && <div className="card" style={{ padding: '4px 14px', marginBottom: 12 }}>
      <Row f={{ type: 'anywhere' }} label="🌍 Anywhere" n={data?.total} />
      {prefs.lat != null && <Row f={{ type: 'near' }} label={`📍 Near me (${prefs.city || 'home'}, ${prefs.radius_km} km)`} />}
      {(prefs.destinations || []).map((d) => <Row key={d.city + d.lat} f={{ type: 'place', city: d.city, lat: d.lat, lon: d.lon, radius_km: d.radius_km }} label={`📌 ${d.city} (${d.radius_km} km)`} />)}
    </div>}
    {countries.length > 0 && <><div className="section-h" style={{ margin: '8px 0' }}><h2 style={{ fontSize: 16 }}>Countries</h2></div>
      <div className="card" style={{ padding: '4px 14px', marginBottom: 12 }}>{countries.map((c) => <Row key={c.code} f={{ type: 'country', code: c.code }} label={`${flag(c.code)} ${countryName(c.code)}`} n={c.n} />)}</div></>}
    {cities.length > 0 && <><div className="section-h" style={{ margin: '8px 0' }}><h2 style={{ fontSize: 16 }}>Cities</h2></div>
      <div className="card" style={{ padding: '4px 14px' }}>{cities.map((c) => <Row key={c.city + c.country} f={{ type: 'city', city: c.city, country: c.country }} label={`${flag(c.country)} ${c.city}`} n={c.n} />)}</div></>}
    {data && !countries.length && !cities.length && ql && <Empty e="🔎">No deals in “{q}” yet. Add it under Settings → Places you want to go and Esplora will start watching it.</Empty>}
  </Sheet>);
}

export function LocateHero({ onDone }) {
  const { refreshMe } = useApp(); const { go } = useRouter(); const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await autoLocate(); await refreshMe(); onDone?.();
      toast(`📍 ${r.prefs.city || 'Location'} set${r.prefs.home_airport ? ` · flights from ${r.prefs.home_airport}` : ''} · ${r.prefs.currency}`);
    } catch (e) { toast(e.message); go('/settings'); } finally { setBusy(false); }
  };
  return (
    <div className="hero"><h2>Find deals near you</h2>
      <p>One tap sets your city, nearest airport, currency and a 100 km radius. Fresh deals start arriving in a minute.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" disabled={busy} onClick={run}>{busy ? 'Finding you…' : '📍 Use my location'}</button>
        <button className="btn" style={{ background: 'rgba(255,255,255,.2)', color: '#fff' }} onClick={() => go('/settings')}>Choose a city</button>
      </div>
    </div>);
}

/** Swipeable row of the biggest price drops right now, with photos */
function BestStrip({ qs, live, onOpen }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    let off = false;
    get(`/deals?category=all&sort=score&limit=40${qs}`).then((d) => {
      if (off) return;
      const good = d.filter((x) => x.save_pct >= 15 && x.price != null);
      good.sort((a, b) => (b.image ? 1 : 0) - (a.image ? 1 : 0) || b.save_pct - a.save_pct);
      setList(good.slice(0, 10));
    }).catch(() => setList([]));
    return () => { off = true; };
  }, [qs, live]);
  if (!list?.length) return null;
  return (<>
    <div className="section-h" style={{ marginTop: 6 }}><h2>Best price drops right now</h2></div>
    <div className="best">{list.map((d) => (
      <button key={d.id} className="b" onClick={() => onOpen(d)}>
        <div className="img" style={d.image ? { backgroundImage: `url("${d.image}")` } : undefined}>
          {!d.image && catIconOf(d)}<span className="badge save">−{d.save_pct}%</span></div>
        <div className="tx"><b>{d.title}</b><span className="price">{money(d.price, d.currency)}</span>{' '}
          <span>{d.category === 'flight' ? 'per person' : d.category === 'hotel' ? 'total stay' : d.category === 'event' ? 'per ticket' : ''}</span></div>
      </button>))}</div>
  </>);
}
const catIconOf = (d) => (CATS.find((c) => c.id === (d.is_free ? 'free' : d.category))?.icon || '✨');

function PushBanner() {
  const toast = useToast(); const { refreshMe } = useApp();
  const [state, setState] = useState('checking');
  useEffect(() => { pushEnabled().then((on) => setState(on ? 'on' : pushSupport().ok ? 'off' : pushSupport().reason)); }, []);
  if (state === 'on' || state === 'checking' || state === 'unsupported' || localStorage.getItem('esplora_hide_push')) return null;
  if (state === 'ios-install') return (
    <div className="banner"><span style={{ fontSize: 22 }}>📲</span><div style={{ flex: 1 }}><b>Get alerts on your iPhone</b>Tap Share ↑ then “Add to Home Screen”, open Esplora from there, and turn on alerts.</div>
      <button className="muted" onClick={() => { localStorage.setItem('esplora_hide_push', 1); setState('on'); }}>✕</button></div>);
  return (
    <div className="banner"><span style={{ fontSize: 22 }}>🔔</span><div style={{ flex: 1 }}><b>Turn on price alerts</b>We'll ping your phone when something drops.</div>
      <button className="btn sm" onClick={async () => { try { await enablePush(); setState('on'); toast('Alerts on ✓'); refreshMe(); } catch (e) { toast(e.message); } }}>Enable</button></div>);
}

export function PostDealSheet({ open, onClose, defaultCat = 'restaurant', onPosted }) {
  const toast = useToast(); const { me } = useApp();
  const [f, setF] = useState({ title: '', category: defaultCat, price: '', original_price: '', url: '', city: '', details: '', starts_at: '' });
  useEffect(() => { if (open) setF((x) => ({ ...x, category: defaultCat, city: me.prefs.city || '' })); }, [open]); // eslint-disable-line
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit() {
    try {
      await post('/deals', { ...f, price: f.category === 'free' ? 0 : f.price === '' ? null : Number(f.price),
        original_price: f.original_price ? Number(f.original_price) : null, starts_at: f.starts_at || undefined });
      toast('Posted — thanks for sharing!'); onClose(); onPosted?.();
      setF({ ...f, title: '', price: '', original_price: '', url: '', details: '' });
    } catch (e) { toast(e.message); }
  }
  return (<Sheet open={open} onClose={onClose}>
    <h2>Share a deal</h2><p className="muted" style={{ marginTop: 0 }}>Restaurant specials, free events, a fare you spotted — anything that saves money.</p>
    <div className="chips wrap" style={{ marginBottom: 12 }}>{CATS.filter((c) => c.id !== 'all').map((c) => <button key={c.id} className={`chip sm ${f.category === c.id ? 'on' : ''}`} onClick={() => setF({ ...f, category: c.id })}>{c.icon} {c.label}</button>)}</div>
    <div className="field"><label>What is it?</label><input className="input" value={f.title} onChange={set('title')} placeholder="Half-price pizza Tuesdays at Luigi's" /></div>
    {f.category !== 'free' && <div className="row2">
      <div className="field"><label>Price</label><input className="input" inputMode="decimal" value={f.price} onChange={set('price')} placeholder="12" /></div>
      <div className="field"><label>Normally</label><input className="input" inputMode="decimal" value={f.original_price} onChange={set('original_price')} placeholder="24" /></div></div>}
    <div className="row2">
      <div className="field"><label>City</label><input className="input" value={f.city} onChange={set('city')} /></div>
      <div className="field"><label>Date (optional)</label><input className="input" type="date" value={f.starts_at} onChange={set('starts_at')} /></div></div>
    <div className="field"><label>Link (optional)</label><input className="input" value={f.url} onChange={set('url')} placeholder="https://" /></div>
    <div className="field"><label>Details</label><textarea className="input" value={f.details} onChange={set('details')} placeholder="Dine-in only, after 5pm" /></div>
    <button className="btn block" disabled={f.title.length < 3} onClick={submit}>Post {f.category === 'free' ? 'free thing' : 'deal'}</button>
    {f.price && f.original_price && <p className="muted" style={{ textAlign: 'center' }}>{Math.round((1 - f.price / f.original_price) * 100)}% off · {money(+f.price)}</p>}
  </Sheet>);
}

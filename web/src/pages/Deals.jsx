import { useState, useEffect, useRef } from 'react';
import { get, post, CATS, pushSupport, pushEnabled, enablePush, money, autoLocate, locParams, locLabel, flag, countryName } from '../api.js';
import { DealCard, Skeleton, Empty, useAsync, useRouter, useToast, Sheet, LoadBar } from '../components.jsx';
import { TopBar, useApp } from '../App.jsx';

const SORTS = [['foryou', 'For you'], ['score', 'Biggest drops'], ['price', 'Cheapest'], ['soon', 'Soonest'], ['new', 'Newest']];

export default function Deals({ mode }) {
  const { me, openDeal, live } = useApp(); const { go } = useRouter();
  const [cat, setCat] = useState('all'); const [sort, setSort] = useState('foryou'); const [q, setQ] = useState('');
  const [posting, setPosting] = useState(false);
  const free = mode === 'free';
  const p = me.prefs;
  const storeKey = free ? 'esplora_loc_free2' : 'esplora_loc';
  const [loc, setLocState] = useState(() => { try { return JSON.parse(localStorage.getItem(storeKey)) || { type: 'anywhere' }; } catch { return { type: 'anywhere' }; } });
  const setLoc = (f) => { setLocState(f); try { localStorage.setItem(storeKey, JSON.stringify(f)); } catch {} };
  const [picking, setPicking] = useState(false);
  const lp = locParams(loc);

  const { data, loading, stale, reload, refresh } = useAsync(async () => {
    if (free) {
      const [a, b, t] = await Promise.all([get(`/deals?category=free&sort=soon&limit=60${lp}`), get(`/deals?free=1&sort=soon&limit=60${lp}`), get('/tickets?free=1')]);
      const seen = new Set(); const deals = [...a, ...b].filter((d) => !seen.has(d.id) && seen.add(d.id));
      return { deals, tickets: t };
    }
    if (sort === 'foryou' && !q) {
      const d = await get(`/deals/for-you?x=1${lp}`);
      return { deals: cat === 'all' ? d : d.filter((x) => x.category === cat || (cat === 'free' && x.is_free)) };
    }
    return { deals: await get(`/deals?category=${cat}&sort=${sort === 'foryou' ? 'score' : sort}${q ? `&q=${encodeURIComponent(q)}` : ''}${lp}`) };
  }, [free, cat, sort, q, lp]);
  // live updates (new alerts etc.) refresh quietly in the background instead of flashing the list
  const firstLive = useRef(true);
  useEffect(() => { if (firstLive.current) { firstLive.current = false; return; } refresh(); }, [live]); // eslint-disable-line

  useEffect(() => { const t = setInterval(refresh, 120000); return () => clearInterval(t); }, [refresh]);

  return (<>
    <TopBar title={free ? 'Free near you' : <span className="logo"><i>🧭</i>Esplora</span>}>
      {!free && <button className="iconbtn" onClick={() => setQ(prompt('Search deals (city, artist, airline…)', q) ?? q)}>🔎</button>}
    </TopBar>

    {!p.city && !p.home_airport && (
      <LocateHero onDone={reload} />
    )}
    <PushBanner />

    <div className="chips" style={{ paddingBottom: 6 }}>
      <button className="chip on" onClick={() => setPicking(true)}>{locLabel(loc)} ▾</button>
      {loc.type !== 'anywhere' && <button className="chip sm" onClick={() => setLoc({ type: 'anywhere' })}>Clear ✕</button>}
    </div>
    {!free && <>
      <div className="chips">{CATS.map((c) => <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>{c.icon} {c.label}</button>)}</div>
      <div className="chips" style={{ paddingTop: 0 }}>{SORTS.map(([id, l]) => <button key={id} className={`chip sm ${sort === id ? 'on' : ''}`} onClick={() => setSort(id)}>{l}</button>)}
        {q && <button className="chip sm on" onClick={() => setQ('')}>“{q}” ✕</button>}</div>
    </>}

    {free && <div className="banner" style={{ background: 'var(--brand-soft)' }}><span style={{ fontSize: 24 }}>🎁</span>
      <div style={{ flex: 1 }}><b>Know about something free?</b>Post it so friends and neighbours see it.</div>
      <button className="btn sm" onClick={() => setPosting(true)}>Post</button></div>}

    <LoadBar on={loading} />
    {loading && (!data || stale) ? <Skeleton /> : (<>
      {data?.deals.length === 0 && (free
        ? <Empty e="🌤️">Nothing free {loc.type === 'near' ? `within ${p.radius_km} km` : 'here'} yet. Esplora keeps checking. Try 🌍 Anywhere or another place.</Empty>
        : <Empty e="🧭">{sort === 'foryou' ? 'No deals match your settings yet. Try “Biggest drops”, or loosen your filters in Settings.' : 'No deals here right now.'}</Empty>)}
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
      <button className="btn mint sm" onClick={async () => { try { await enablePush(); setState('on'); toast('Alerts on ✓'); refreshMe(); } catch (e) { toast(e.message); } }}>Enable</button></div>);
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

import { useEffect, useState } from 'react';
import { api, get, put, post, del, patch, auth, CATS, GENRES, enablePush, pushEnabled, pushSupport, autoLocate } from '../api.js';
import { Switch, useToast, useAsync, DealCard, Sheet } from '../components.jsx';
import { TopBar, useApp } from '../App.jsx';
import { LocateHero } from './Deals.jsx';
import TravellersSheet, { partyLabel } from './Travellers.jsx';

const AUD = [['any', '🌍 Anyone'], ['solo', '🧍 Just me'], ['couple', '💑 Couple'], ['family', '👨‍👩‍👧 Family'], ['group', '🎉 Group']];

export default function Settings() {
  const { me, refreshMe, openDeal } = useApp(); const toast = useToast();
  const [p, setP] = useState(me.prefs); const [dirty, setDirty] = useState(false);
  const [push, setPush] = useState(false); const [cityQ, setCityQ] = useState(''); const [cities, setCities] = useState([]);
  const [genre, setGenre] = useState(''); const [kw, setKw] = useState(p.keywords.join(', '));
  const [watchOpen, setWatchOpen] = useState(false); const [partyOpen, setPartyOpen] = useState(false);
  const [destQ, setDestQ] = useState(''); const [destResults, setDestResults] = useState([]);
  useEffect(() => {
    if (destQ.length < 2) return setDestResults([]);
    const t = setTimeout(() => fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(destQ)}&count=6&language=en`)
      .then((r) => r.json()).then((j) => setDestResults(j.results || [])).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [destQ]);
  const welcome = location.search.includes('welcome');
  const watches = useAsync(() => get('/watches'), []);
  const saved = useAsync(() => get('/deals/saved'), []);
  const status = useAsync(() => get('/status'), []);

  useEffect(() => { pushEnabled().then(setPush); }, []);
  useEffect(() => {
    if (cityQ.length < 2) return setCities([]);
    const t = setTimeout(() => fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityQ)}&count=6&language=en`)
      .then((r) => r.json()).then((j) => setCities(j.results || [])).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [cityQ]);

  const set = (k, v) => { setP((x) => ({ ...x, [k]: v })); setDirty(true); };
  const tog = (k, v) => set(k, p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v]);
  const save = async () => {
    const body = { ...p, keywords: kw.split(',').map((s) => s.trim()).filter(Boolean) };
    for (const k of ['user_id']) delete body[k];
    try { await put('/prefs', body); await refreshMe(); setDirty(false); toast('Saved — Esplora is watching ✓'); } catch (e) { toast(e.message); }
  };
  const locate = async () => {
    try { const r = await autoLocate(); setP(r.prefs); setKw(r.prefs.keywords.join(', ')); await refreshMe(); toast(`📍 ${r.prefs.city || 'Location'} · ${r.prefs.home_airport || 'no airport nearby'} · ${r.prefs.currency}`); }
    catch (e) { toast(e.message); }
  };
  const turnOnPush = async () => { try { await enablePush(); setPush(true); toast('Alerts on ✓'); refreshMe(); } catch (e) { toast(e.message); } };
  const support = pushSupport();

  return (<>
    <TopBar title="Settings" back="/" />
    {welcome && !p.city && <LocateHero onDone={() => location.replace('/settings')} />}
    {welcome && p.city && <div className="hero"><h2>Welcome, {me.user.name.split(' ')[0]} 👋</h2><p>You're set up for {p.city}{p.home_airport ? ` with flights from ${p.home_airport}` : ''}. Pick your interests below, then turn on alerts.</p></div>}

    <Section title="🔔 Alerts on this phone" note="Turn on to get a notification the moment a deal you care about drops.">
      {push ? <div className="kv"><span>Push notifications</span><b style={{ color: 'var(--mint)' }}>On ✓</b></div>
        : support.ok ? <button className="btn block" onClick={turnOnPush}>Turn on push alerts</button>
        : <p className="muted">{support.reason === 'ios-install' ? 'On iPhone: tap Share ↑ → “Add to Home Screen”, then open Esplora from your home screen to enable alerts.' : 'This browser can’t do push. Try Chrome on Android or Safari (installed to Home Screen) on iPhone.'}</p>}
      {push && <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => post('/push/test').then(() => toast('Test sent'))}>Send test alert</button>}
      <Row label={`Max deal pings per hour: ${p.push_per_hour}`}><input type="range" min="0" max="12" value={p.push_per_hour} onChange={(e) => set('push_per_hour', +e.target.value)} /></Row>
      <div className="row2">
        <Row label="Quiet from"><select className="input" value={p.quiet_start ?? ''} onChange={(e) => set('quiet_start', e.target.value === '' ? null : +e.target.value)}><option value="">Off</option>{hours()}</select></Row>
        <Row label="until"><select className="input" value={p.quiet_end ?? ''} onChange={(e) => set('quiet_end', e.target.value === '' ? null : +e.target.value)}><option value="">Off</option>{hours()}</select></Row>
      </div>
    </Section>

    <Section title="🏠 Where you live" note="Used for things you’d go to locally: events, food deals and free stuff near you. Travel deals (flights, hotels, cruises) are shown everywhere regardless.">
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="input" placeholder={p.city ? `${p.city}${p.country ? ', ' + p.country : ''}` : 'Search your city or town'} value={cityQ} onChange={(e) => setCityQ(e.target.value)} />
        <button className="btn ghost" onClick={locate} title="Use my location">📍</button>
      </div>
      {cities.map((c) => <button key={c.id} className="kv" style={{ width: '100%' }} onClick={() => { setP((x) => ({ ...x, city: c.name, country: c.country_code, lat: c.latitude, lon: c.longitude, home_airport: x.city && x.city !== c.name ? '' : x.home_airport })); setDirty(true); setCityQ(''); setCities([]); }}>
        <span>{c.name}</span><span className="muted">{[c.admin1, c.country].filter(Boolean).join(', ')}</span></button>)}
      {p.city && !cities.length && <p className="muted" style={{ margin: '8px 0 0' }}>Currently: <b>{p.city}{p.country ? `, ${p.country}` : ''}</b>. Search above to change it, or tap 📍.</p>}
      <Row label={`How far you’ll travel for local stuff: ${p.radius_km} km`}><input type="range" min="5" max="300" step="5" value={p.radius_km} onChange={(e) => set('radius_km', +e.target.value)} /></Row>
      <Row label="Currency for prices"><select className="input" value={p.currency} onChange={(e) => set('currency', e.target.value)}>{['CAD', 'USD', 'EUR', 'GBP', 'AUD', 'MXN'].map((c) => <option key={c}>{c}</option>)}</select></Row>
    </Section>

    <Section title="✈️ Flying from" note="The airport you’d fly out of. Esplora finds the cheapest flights from here (and big airports close by) to anywhere in the world.">
      <Row label="Home airport code (3 letters)"><input className="input" maxLength={3} value={p.home_airport} onChange={(e) => set('home_airport', e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} placeholder="e.g. YYZ for Toronto Pearson" /></Row>
      <p className="muted" style={{ margin: '6px 0 0', fontSize: 13 }}>{p.home_airport ? `Searching flights from ${p.home_airport} to anywhere in the world.` : 'Not set yet. Tap 📍 above and it’s filled in for you, or type your airport code.'}</p>
    </Section>

    <Section title="👨‍👩‍👧 Who’s travelling" note="Hotel prices are checked for your group, and booking links open with everyone filled in.">
      <div className="kv" style={{ alignItems: 'center' }}><b>{partyLabel(me.prefs)}</b><button className="btn soft sm" onClick={() => setPartyOpen(true)}>Change</button></div>
      <div className="kv" style={{ alignItems: 'center' }}><span style={{ paddingRight: 10 }}><b>Nearby airports for alerts</b><br /><span className="muted" style={{ fontSize: 12.5 }}>Also alert me about flights from big airports close to mine (e.g. Hamilton, Buffalo).</span></span>
        <Switch on={!!p.nearby_airports} onChange={(v) => set('nearby_airports', v)} /></div>
    </Section>
    <TravellersSheet open={partyOpen} onClose={() => setPartyOpen(false)} />

    <Section title="🌍 Extra places to watch (optional)" note="You already see travel deals everywhere. Add a city here only if you want extra coverage there: its events, hotels and flights to it from your airport.">
      <div className="kv" style={{ alignItems: 'center' }}><span style={{ paddingRight: 10 }}><b>Show travel deals everywhere</b><br /><span className="muted">Hotels and events in 40+ popular destinations worldwide. Leave this on.</span></span>
        <Switch on={p.anywhere !== false} onChange={(v) => set('anywhere', v)} /></div>
      <Row label="Add a city">
        <input className="input" placeholder="Lisbon, New York, Cancún…" value={destQ} onChange={(e) => setDestQ(e.target.value)} />
      </Row>
      {destResults.map((c) => <button key={c.id} className="kv" style={{ width: '100%' }} onClick={() => {
        if ((p.destinations || []).some((d) => d.city === c.name && d.country === c.country_code)) return;
        set('destinations', [...(p.destinations || []), { city: c.name, country: c.country_code, region: c.admin1 || '', lat: +c.latitude.toFixed(4), lon: +c.longitude.toFixed(4), radius_km: 50 }]);
        setDestQ(''); setDestResults([]);
      }}><span>＋ {c.name}</span><span className="muted">{[c.admin1, c.country].filter(Boolean).join(', ')}</span></button>)}
      {(p.destinations || []).length === 0 && <p className="muted" style={{ marginBottom: 0 }}>None added, which is fine.</p>}
      {(p.destinations || []).map((d, i) => (
        <div key={d.city + i} className="kv" style={{ alignItems: 'center', gap: 8 }}>
          <span style={{ flex: 1 }}>📌 <b>{d.city}</b> <span className="muted">{d.region || d.country}</span></span>
          <select className="input" style={{ width: 96, padding: '6px 8px' }} value={d.radius_km} onChange={(e) => set('destinations', p.destinations.map((x, j) => (j === i ? { ...x, radius_km: +e.target.value } : x)))}>
            {[10, 25, 50, 100, 200].map((k) => <option key={k} value={k}>{k} km</option>)}</select>
          <button className="muted" aria-label={`Remove ${d.city}`} onClick={() => set('destinations', p.destinations.filter((_, j) => j !== i))}>✕</button>
        </div>))}
    </Section>

    <Section title="🗓️ When you can travel (optional)" note="Only show trips and events in this window. Leave blank for any time.">
      <div className="row2">
        <Row label="From"><input className="input" type="date" value={p.date_from || ''} onChange={(e) => set('date_from', e.target.value || null)} /></Row>
        <Row label="To"><input className="input" type="date" value={p.date_to || ''} onChange={(e) => set('date_to', e.target.value || null)} /></Row>
      </div>
    </Section>

    <Section title="🎯 What you’re into" note="Shapes your “For you” list and which alerts you get.">
      <Row label="Who's going"><div className="chips wrap">{AUD.map(([k, l]) => <button key={k} className={`chip sm ${p.audience === k ? 'on' : ''}`} onClick={() => set('audience', k)}>{l}</button>)}</div></Row>
      <Row label="Alert me about"><div className="chips wrap">{CATS.filter((c) => c.id !== 'all').map((c) => <button key={c.id} className={`chip sm ${p.categories.includes(c.id) ? 'on' : ''}`} onClick={() => tog('categories', c.id)}>{c.icon} {c.label}</button>)}</div></Row>
      <Row label="Music & event genres you like">
        <div className="chips wrap">{[...new Set([...GENRES, ...p.genres])].map((g) => <button key={g} className={`chip sm ${p.genres.includes(g) ? 'on' : ''}`} onClick={() => tog('genres', g)}>{g}</button>)}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><input className="input" placeholder="Add a genre…" value={genre} onChange={(e) => setGenre(e.target.value)} />
          <button className="btn ghost" disabled={!genre} onClick={() => { set('genres', [...p.genres, genre.toLowerCase().trim()]); setGenre(''); }}>Add</button></div>
      </Row>
      <Row label="Events, artists, teams or places to watch (comma-separated)"><input className="input" value={kw} onChange={(e) => { setKw(e.target.value); setDirty(true); }} placeholder="Taylor Swift, Raptors, Lisbon, Disney" /></Row>
    </Section>

    <Section title="💸 When to alert me" note="You get a phone alert when something is at least this much below its normal price, or under a price you set.">
      <Row label={`At least ${p.min_discount}% below the normal price`}><input type="range" min="5" max="70" step="5" value={p.min_discount} onChange={(e) => set('min_discount', +e.target.value)} /></Row>
      <p className="muted" style={{ marginTop: 0 }}>…or under these prices (optional):</p>
      <div className="row2">{['flight', 'hotel', 'package', 'cruise', 'event', 'restaurant'].map((c) => (
        <Row key={c} label={`${CATS.find((x) => x.id === c).icon} ${CATS.find((x) => x.id === c).label}`}>
          <input className="input" inputMode="decimal" placeholder="—" value={p.max_prices[c] ?? ''} onChange={(e) => { const v = e.target.value; const m = { ...p.max_prices }; v ? (m[c] = Number(v)) : delete m[c]; set('max_prices', m); }} />
        </Row>))}</div>
      <div className="kv"><span>Always tell me about free stuff nearby</span><Switch on={p.notify_free} onChange={(v) => set('notify_free', v)} /></div>
    </Section>

    <Section title="👀 Watch something specific" note="Get alerted about one route or thing, e.g. YYZ → LIS under $600, or “Coldplay”." action={<button className="btn soft sm" onClick={() => setWatchOpen(true)}>＋ Add</button>}>
      {watches.data?.length === 0 && <p className="muted" style={{ margin: 0 }}>Watch a route (YYZ → LIS under $600) or a keyword (“Coldplay”).</p>}
      {watches.data?.map((w) => <div key={w.id} className="kv"><span>{w.kind === 'route' ? `✈️ ${w.origin} → ${w.destination || 'anywhere'}` : w.kind === 'price' ? `🔔 ${w.keyword}` : `🔎 “${w.keyword}”`}{w.max_price ? ` under $${Math.round(w.max_price)}` : ''}</span>
        <button className="muted" onClick={async () => { await del(`/watches/${w.id}`); watches.reload(); }}>Remove</button></div>)}
    </Section>

    {saved.data?.length > 0 && <><div className="section-h"><h2>★ Saved deals</h2></div>{saved.data.map((d) => <DealCard key={d.id} d={d} onOpen={openDeal} />)}</>}

    <Section title="🙂 Profile">
      <Profile />
    </Section>

    <Section title="📡 Deal sources">
      {status.data?.demo_mode && <p className="muted" style={{ marginTop: 0 }}>Sample data is on so you can try everything. Add API keys on the server to get live deals.</p>}
      {status.data?.providers.map((s) => <div key={s.name} className="kv"><span>{s.label}</span>
        <span className={`badge ${!s.enabled ? 'gray' : s.last_error ? '' : 'mint'}`}>{!s.enabled ? 'not set up' : s.last_error ? 'error' : s.last_ok ? `${s.items} items` : 'starting'}</span></div>)}
    </Section>

    <div className="pad" style={{ marginBottom: 30 }}><button className="btn ghost block" onClick={() => { auth.set(null); location.href = '/'; }}>Sign out</button>
      <button className="btn block" style={{ marginTop: 10, background: 'transparent', color: 'var(--danger)' }} onClick={async () => {
        const hasPw = !!me.user.has_password;
        const v = prompt(hasPw ? 'Delete your account and everything in it? Enter your password to confirm.' : 'Delete your account and everything in it? Type DELETE to confirm.');
        if (!v) return;
        try { await api('/me', { method: 'DELETE', body: hasPw ? { password: v } : { confirm: v } }); auth.set(null); location.href = '/'; } catch (e) { toast(e.message); }
      }}>Delete account</button>
      <p className="muted" style={{ textAlign: 'center', fontSize: 12 }}>Esplora version {window.__ESPLORA_BUILD__ || 'dev'} · updates install automatically</p></div>

    {dirty && <div style={{ position: 'fixed', left: 0, right: 0, bottom: 'calc(76px + env(safe-area-inset-bottom))', padding: '0 16px', zIndex: 25, maxWidth: 560, margin: '0 auto' }}>
      <button className="btn block" style={{ boxShadow: '0 8px 24px rgba(255,94,58,.4)' }} onClick={save}>Save changes</button></div>}
    <WatchSheet open={watchOpen} onClose={() => setWatchOpen(false)} home={p.home_airport} onDone={() => { setWatchOpen(false); watches.reload(); }} />
  </>);
}

const hours = () => Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${(h % 12) || 12}${h < 12 ? 'am' : 'pm'}`}</option>);
const Section = ({ title, note, children, action }) => (<>
  <div className="section-h"><h2>{title}</h2>{action}</div>
  {note && <p className="muted" style={{ margin: '-4px 16px 8px', fontSize: 13 }}>{note}</p>}
  <div className="card" style={{ margin: '0 16px', padding: 16 }}>{children}</div>
</>);
const Row = ({ label, children }) => <div className="field" style={{ marginTop: 12, marginBottom: 4 }}><label>{label}</label>{children}</div>;

function Profile() {
  const { me, refreshMe } = useApp(); const toast = useToast();
  const [name, setName] = useState(me.user.name); const [bio, setBio] = useState(me.user.bio || ''); const [handle, setHandle] = useState(me.user.handle);
  const [pw, setPw] = useState({ current_password: '', new_password: '' });
  const saveProfile = async () => { try { await patch('/me', { name, bio, handle }); refreshMe(); toast('Profile saved'); } catch (e) { toast(e.message); } };
  const savePw = async () => { try { await patch('/me', pw); setPw({ current_password: '', new_password: '' }); refreshMe(); toast('Password saved'); } catch (e) { toast(e.message); } };
  return (<>
    <p className="muted" style={{ marginTop: 0 }}>{me.user.email}{me.user.google ? ' · Google connected ✓' : ''}</p>
    <div className="row2"><Row label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Row>
      <Row label="Handle"><input className="input" value={handle} onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} /></Row></div>
    <Row label="Bio"><input className="input" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Always chasing a cheap flight" /></Row>
    <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={saveProfile}>Save profile</button>
    <Row label={me.user.has_password ? 'Change password' : 'Set a password (optional — you sign in with Google)'}>
      {!!me.user.has_password && <input className="input" type="password" placeholder="Current password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />}
      <input className="input" type="password" placeholder="New password (8+ characters)" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />
    </Row>
    <button className="btn ghost sm" style={{ marginTop: 6 }} disabled={pw.new_password.length < 8} onClick={savePw}>Save password</button>
  </>);
}

function WatchSheet({ open, onClose, home, onDone }) {
  const toast = useToast();
  const [w, setW] = useState({ kind: 'route', origin: home || '', destination: '', keyword: '', max_price: '', date_from: '', date_to: '' });
  const submit = async () => {
    const body = { kind: w.kind, max_price: w.max_price ? Number(w.max_price) : undefined };
    if (w.kind === 'route') Object.assign(body, { origin: w.origin, destination: w.destination || undefined, date_from: w.date_from || undefined, date_to: w.date_to || undefined });
    else body.keyword = w.keyword;
    try { await post('/watches', body); toast('Watching ✓'); onDone(); } catch (e) { toast(e.message); }
  };
  return (<Sheet open={open} onClose={onClose}>
    <h2>New watch</h2>
    <div className="seg" style={{ margin: '12px 0' }}><button className={w.kind === 'route' ? 'on' : ''} onClick={() => setW({ ...w, kind: 'route' })}>✈️ Route</button><button className={w.kind === 'keyword' ? 'on' : ''} onClick={() => setW({ ...w, kind: 'keyword' })}>🔎 Keyword</button></div>
    {w.kind === 'route' ? (<>
      <div className="row2"><Row label="From"><input className="input" maxLength={3} value={w.origin} onChange={(e) => setW({ ...w, origin: e.target.value.toUpperCase() })} placeholder="YYZ" /></Row>
        <Row label="To"><input className="input" maxLength={3} value={w.destination} onChange={(e) => setW({ ...w, destination: e.target.value.toUpperCase() })} placeholder="LIS" /></Row></div>
      <div className="row2"><Row label="Leave"><input className="input" type="date" value={w.date_from} onChange={(e) => setW({ ...w, date_from: e.target.value })} /></Row>
        <Row label="Return"><input className="input" type="date" value={w.date_to} onChange={(e) => setW({ ...w, date_to: e.target.value })} /></Row></div>
    </>) : <Row label="Keyword"><input className="input" value={w.keyword} onChange={(e) => setW({ ...w, keyword: e.target.value })} placeholder="Coldplay, Disney cruise, sushi" /></Row>}
    <Row label="Max price (optional)"><input className="input" inputMode="decimal" value={w.max_price} onChange={(e) => setW({ ...w, max_price: e.target.value })} /></Row>
    <button className="btn block" style={{ marginTop: 14 }} disabled={w.kind === 'route' ? w.origin.length !== 3 : !w.keyword} onClick={submit}>Start watching</button>
  </Sheet>);
}

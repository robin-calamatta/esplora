import { useState, useEffect } from 'react';
import { CATS, money } from '../api.js';
import { Switch } from '../components.jsx';

export const NO_FILTERS = { datemode: '', datefrom: '', dateto: '', depart: '', ret: '', flex: 0, maxprice: '', mindisc: 0, unpriced: false, nonstop: false, trip: '', nights: '', stars: 0, kind: '' };

export const SORTS = [['foryou', '✨ Best for you'], ['score', '📉 Biggest savings'], ['price', '💲 Lowest price'], ['soon', '📅 Soonest'], ['new', '🆕 Just found']];
const DISCS = [[0, 'Any'], [10, '10%+'], [25, '25%+'], [40, '40%+'], [50, '50%+']];
const PRICES = [['', 'Any'], ['100', 'Under $100'], ['250', 'Under $250'], ['500', 'Under $500'], ['1000', 'Under $1,000']];
const TRIPS = [['', 'Any'], ['rt', 'Round trip'], ['ow', 'One way']];
const NIGHTS = [['', 'Any length'], ['1-4', 'Weekend (1–4 nights)'], ['5-9', 'About a week'], ['10-30', '10+ nights']];
const FLEX = [[0, 'Exact days'], [1, '± 1 day'], [3, '± 3 days']];
const STARS = [[0, 'Any'], [3, '3★ and up'], [4, '4★ and up'], [5, '5★']];
export const KINDS = [['', 'All events'], ['concert', '🎸 Concerts'], ['sports', '🏒 Sports'], ['theatre', '🎭 Theatre'], ['comedy', '😂 Comedy'], ['family', '👨‍👩‍👧 Family']];

const today = () => new Date().toISOString().slice(0, 10);
const fmtDay = (s) => new Date(s + 'T12:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });

/** Query string for the server */
export function filterParams(f) {
  const q = new URLSearchParams();
  if (f.datemode === 'exact') {
    if (f.depart) { q.set('depart', f.depart); if (f.ret) q.set('ret', f.ret); if (f.flex) q.set('flex', f.flex); }
  } else {
    if (f.datefrom) q.set('datefrom', f.datefrom);
    if (f.dateto) q.set('dateto', f.dateto);
  }
  if (f.maxprice) q.set('maxprice', f.maxprice);
  if (f.mindisc) q.set('mindisc', f.mindisc);
  if (!f.unpriced) q.set('priced', '1'); // only things with a real price, unless asked
  if (f.nonstop) q.set('nonstop', '1');
  if (f.trip) q.set('trip', f.trip);
  if (f.nights) q.set('nights', f.nights);
  if (f.stars) q.set('stars', f.stars);
  if (f.kind) q.set('kind', f.kind);
  const s = q.toString();
  return s ? `&${s}` : '';
}

/** Plain-language list of what's switched on, each with a way to turn it off */
export function activeFilters(f) {
  const out = [];
  if (f.datemode === 'exact' && f.depart) out.push(['dates', `✈️ ${fmtDay(f.depart)}${f.ret ? ` → ${fmtDay(f.ret)}` : ' (one way)'}${f.flex ? ` ±${f.flex}d` : ''}`, { depart: '', ret: '', flex: 0, datemode: '' }]);
  else if (f.datemode !== 'exact' && (f.datefrom || f.dateto)) out.push(['dates', `📅 ${f.datefrom ? fmtDay(f.datefrom) : 'Now'} – ${f.dateto ? fmtDay(f.dateto) : 'any time'}`, { datefrom: '', dateto: '', datemode: '' }]);
  if (f.maxprice) out.push(['maxprice', `Under ${money(+f.maxprice)}`, { maxprice: '' }]);
  if (f.mindisc) out.push(['mindisc', `${f.mindisc}%+ off`, { mindisc: 0 }]);
  if (f.unpriced) out.push(['unpriced', 'Incl. no listed price', { unpriced: false }]);
  if (f.nonstop) out.push(['nonstop', 'Nonstop', { nonstop: false }]);
  if (f.trip) out.push(['trip', f.trip === 'rt' ? 'Round trip' : 'One way', { trip: '' }]);
  if (f.nights) out.push(['nights', NIGHTS.find((x) => x[0] === f.nights)?.[1] || f.nights, { nights: '' }]);
  if (f.stars) out.push(['stars', `${f.stars}★+`, { stars: 0 }]);
  if (f.kind) out.push(['kind', KINDS.find((x) => x[0] === f.kind)?.[1] || f.kind, { kind: '' }]);
  return out;
}

// Phones show an empty box for a blank date input, so draw our own text on top
const DateBox = ({ value, min, onChange, placeholder = 'Pick a date' }) => (
  <div style={{ position: 'relative', marginTop: 4 }}>
    <input className="input" type="date" min={min} value={value} onChange={(e) => onChange(e.target.value)}
      style={{ padding: '8px 10px', color: value ? undefined : 'transparent' }} />
    {!value && <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--ink-2)', fontSize: 15 }}>📅 {placeholder}</span>}
    {value && <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', paddingLeft: 12, pointerEvents: 'none', background: 'var(--card)', borderRadius: 13, margin: 1, color: 'var(--ink)', fontWeight: 600, fontSize: 15 }}>📅 {fmtDay(value)}</span>}
  </div>);

const Row = ({ label, children, hint }) => (
  <div style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 7 }}>
      <b style={{ fontSize: 13.5 }}>{label}</b>{hint && <span className="muted" style={{ fontSize: 12 }}>{hint}</span>}
    </div>
    {children}
  </div>);
const Pick = ({ opts, value, set }) => (
  <div className="chips wrap" style={{ gap: 6 }}>{opts.map(([v, l]) => <button key={String(v)} className={`chip sm ${String(value) === String(v) ? 'on' : ''}`} onClick={() => set(v)}>{l}</button>)}</div>);

/**
 * Everything you can narrow the list by, on the home screen. Collapses to a summary row.
 */
export function FilterPanel({ f, setF, cat, setCat, counts, sort, setSort, open, setOpen, party, onParty, nearby, onNearby, hasFrom }) {
  const set = (patch) => setF({ ...f, ...patch });
  const active = activeFilters(f);
  const showFlights = cat === 'all' || cat === 'flight';
  const showHotels = cat === 'all' || cat === 'hotel';
  const showEvents = cat === 'all' || cat === 'event' || cat === 'free';
  const [maxText, setMaxText] = useState(f.maxprice);
  useEffect(() => setMaxText(f.maxprice), [f.maxprice]);

  return (<>
    {/* categories are always visible */}
    <div className="chips">{CATS.filter((c) => c.id === 'all' || !counts || counts[c.id] > 0 || cat === c.id).map((c) => (
      <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>{c.icon} {c.label}{counts?.[c.id] != null ? <span style={{ opacity: .55, fontWeight: 500 }}> {counts[c.id] > 999 ? '999+' : counts[c.id]}</span> : ''}</button>))}</div>

    <div className="chips" style={{ paddingTop: 0, alignItems: 'center' }}>
      <button className={`chip sm ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        ⚙️ {open ? 'Hide filters' : 'Filters'}{active.length ? ` (${active.length})` : ''} {open ? '▴' : '▾'}</button>
      {!open && active.map(([k, label, off]) => <button key={k} className="chip sm on" onClick={() => set(off)}>{label} ✕</button>)}
      <button className="chip sm" onClick={onParty}>👤 {party}</button>
      {!open && <select className="chip sm" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" style={{ appearance: 'none', paddingRight: 11 }}>
        {SORTS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>}
    </div>

    {open && (
      <div className="card" style={{ margin: '0 16px 12px', padding: '4px 14px 12px' }}>
        <Row label="Sort by"><Pick opts={SORTS} value={sort} set={setSort} /></Row>

        <Row label="When" hint={active.some((x) => x[0] === 'dates') ? <button className="muted" onClick={() => set({ datemode: '', datefrom: '', dateto: '', depart: '', ret: '', flex: 0 })}>Clear</button> : null}>
          <div className="seg" style={{ margin: '0 0 10px' }}>
            {[['', 'Any time'], ['range', 'Between dates'], ['exact', 'Exact trip dates']].map(([m, l]) => (
              <button key={m} className={(f.datemode || (f.datefrom || f.dateto ? 'range' : '')) === m ? 'on' : ''} onClick={() => set({ datemode: m })}>{l}</button>))}
          </div>
          {(f.datemode === 'range' || (!f.datemode && (f.datefrom || f.dateto))) && <>
            <p className="muted" style={{ margin: '0 0 8px', fontSize: 12.5 }}>Anything happening in this window: trips that leave and get back inside it, hotel stays, events.</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8 }}>
              <label className="muted" style={{ fontSize: 12 }}>From
                <DateBox value={f.datefrom} min={today()} onChange={(v) => set({ datemode: 'range', datefrom: v, dateto: f.dateto && v > f.dateto ? '' : f.dateto })} /></label>
              <label className="muted" style={{ fontSize: 12 }}>To
                <DateBox value={f.dateto} min={f.datefrom || today()} onChange={(v) => set({ datemode: 'range', dateto: v })} /></label>
            </div>
          </>}
          {f.datemode === 'exact' && <>
            <p className="muted" style={{ margin: '0 0 8px', fontSize: 12.5 }}>Flights that leave and return on these days and hotels for exactly this stay (Esplora checks live prices). Events show if they’re on while you’re away.</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8 }}>
              <label className="muted" style={{ fontSize: 12 }}>Leave / check in
                <DateBox value={f.depart} min={today()} onChange={(v) => set({ depart: v, ret: f.ret && v >= f.ret ? '' : f.ret })} /></label>
              <label className="muted" style={{ fontSize: 12 }}>Return / check out
                <DateBox value={f.ret} min={f.depart || today()} placeholder="One way" onChange={(v) => set({ ret: v })} /></label>
            </div>
            {f.depart && <div style={{ marginTop: 8 }}><Pick opts={FLEX} value={f.flex} set={(v) => set({ flex: v })} /></div>}
            {f.ret && <button className="muted" style={{ marginTop: 6, fontSize: 12.5 }} onClick={() => set({ ret: '' })}>Make it one way</button>}
          </>}
        </Row>

        <Row label="Max price" hint={cat === 'flight' ? 'per person' : cat === 'hotel' ? 'whole stay' : 'flights per person, hotels whole stay'}>
          <Pick opts={PRICES} value={PRICES.some((p) => p[0] === f.maxprice) ? f.maxprice : 'custom'} set={(v) => set({ maxprice: v })} />
          <input className="input" inputMode="numeric" placeholder="Or type an amount" value={maxText} style={{ marginTop: 8, padding: '8px 10px' }}
            onChange={(e) => setMaxText(e.target.value.replace(/[^\d]/g, ''))} onBlur={() => set({ maxprice: maxText })} onKeyDown={(e) => e.key === 'Enter' && set({ maxprice: maxText })} />
        </Row>

        <Row label="How much cheaper than usual" hint="vs. other dates & similar options">
          <Pick opts={DISCS} value={f.mindisc} set={(v) => set({ mindisc: v })} />
        </Row>

        <Row label="Also show things without a listed price"><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span className="muted">Off: every deal you see has a real price. On: also shows events whose seller doesn’t share prices.</span><Switch on={f.unpriced} onChange={(v) => set({ unpriced: v })} /></div></Row>

        {showFlights && <>
          <Row label="✈️ Flights">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}><span>Nonstop only</span><Switch on={f.nonstop} onChange={(v) => set({ nonstop: v })} /></div>
            {hasFrom && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}><span>Include nearby airports</span><Switch on={nearby} onChange={onNearby} /></div>}
            <Pick opts={TRIPS} value={f.trip} set={(v) => set({ trip: v, nights: v === 'ow' ? '' : f.nights })} />
            {f.trip !== 'ow' && !(f.datemode === 'exact' && f.ret) && <div style={{ marginTop: 8 }}><Pick opts={NIGHTS} value={f.nights} set={(v) => set({ nights: v })} /></div>}
          </Row>
        </>}
        {showHotels && <Row label="🏨 Hotel stars"><Pick opts={STARS} value={f.stars} set={(v) => set({ stars: v })} /></Row>}
        {showEvents && <Row label="🎟️ Kind of event"><Pick opts={KINDS} value={f.kind} set={(v) => set({ kind: v })} /></Row>}

        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button className="btn ghost sm" style={{ flex: 1 }} disabled={!active.length} onClick={() => setF(NO_FILTERS)}>Reset filters</button>
          <button className="btn sm" style={{ flex: 1 }} onClick={() => setOpen(false)}>Done</button>
        </div>
      </div>)}
  </>);
}

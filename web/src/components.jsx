import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { money, catIcon, shortDate } from './api.js';

// ---------- tiny router ----------
const RouterCtx = createContext(null);
export function RouterProvider({ children }) {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'navigate') go(e.data.url); });
    return () => window.removeEventListener('popstate', on);
  }, []);
  const go = useCallback((to) => { if (to !== location.pathname) history.pushState({}, '', to); setPath(to); window.scrollTo(0, 0); }, []);
  return <RouterCtx.Provider value={{ path, go }}>{children}</RouterCtx.Provider>;
}
export const useRouter = () => useContext(RouterCtx);

// ---------- toast ----------
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState(null);
  const show = useCallback((m) => { setMsg(m); clearTimeout(window.__t); window.__t = setTimeout(() => setMsg(null), 2600); }, []);
  return <ToastCtx.Provider value={show}>{children}{msg && <div className="toast">{msg}</div>}</ToastCtx.Provider>;
}
export const useToast = () => useContext(ToastCtx);

export function Avatar({ user, size = 38 }) {
  const initials = (user?.name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: user?.avatar_color || '#ccc' }}>{initials}</div>;
}

export function Sheet({ open, onClose, children }) {
  const ref = useRef(null); const drag = useRef(null); const [dy, setDy] = useState(0);
  useEffect(() => { document.body.style.overflow = open ? 'hidden' : ''; if (open) setDy(0); return () => { document.body.style.overflow = ''; }; }, [open]);
  if (!open) return null;
  // Swipe down to close: starts when the sheet is scrolled to the top (or from the handle)
  const start = (e) => { const t = e.touches[0]; drag.current = { y: t.clientY, t: Date.now(), ok: ref.current.scrollTop <= 0 || e.target.closest?.('.grab') }; };
  const move = (e) => {
    if (!drag.current?.ok) return;
    const d = e.touches[0].clientY - drag.current.y;
    if (d > 0) setDy(d); else if (dy) setDy(0);
  };
  const end = () => {
    if (!drag.current) return;
    const speed = dy / Math.max(1, Date.now() - drag.current.t);
    drag.current = null;
    if (dy > 110 || speed > 0.6) onClose(); else setDy(0);
  };
  return (<>
    <div className="sheet-bg" onClick={onClose} style={{ opacity: Math.max(0.2, 1 - dy / 400) }} />
    <div className="sheet" role="dialog" ref={ref} onTouchStart={start} onTouchMove={move} onTouchEnd={end}
      style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: dy ? 'none' : 'transform .2s ease' }}>
      <div className="grab" style={{ padding: '6px 0', margin: '-6px auto 6px', backgroundClip: 'content-box', height: 17 }} />
      <button aria-label="Close" onClick={onClose} style={{ position: 'absolute', top: 10, right: 14, width: 32, height: 32, borderRadius: 16, background: 'var(--line)', fontSize: 15, color: 'var(--ink-2)' }}>✕</button>
      {children}
    </div>
  </>);
}

/** useState that survives refreshes (stored in localStorage) */
export function useSticky(key, initial) {
  const [v, setV] = useState(() => { try { const x = localStorage.getItem(key); return x == null ? initial : JSON.parse(x); } catch { return initial; } });
  const set = useCallback((n) => setV((old) => { const val = typeof n === 'function' ? n(old) : n; try { localStorage.setItem(key, JSON.stringify(val)); } catch {} return val; }), [key]);
  return [v, set];
}

export const Switch = ({ on, onChange }) => <button className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} aria-pressed={on} />;

export const Empty = ({ e = '🔍', children }) => <div className="empty"><span className="e">{e}</span>{children}</div>;

/** Why there's no price: not on sale yet, nothing listed, cancelled… */
export function priceNote(d) {
  const m = d.meta || {};
  const day = (x) => new Date(x).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  if (m.status === 'cancelled' || m.status === 'canceled') return 'Cancelled';
  if (m.status === 'postponed') return 'Postponed';
  if (m.status === 'rescheduled') return 'Rescheduled';
  if (m.onsale_at && new Date(m.onsale_at) > new Date()) return `Tickets on sale ${day(m.onsale_at)}`;
  if (m.status === 'offsale') return 'Tickets not on sale';
  if (m.listings === 0) return 'No tickets listed yet';
  if (d.source === 'seatgeek') return 'See price on SeatGeek';
  if (d.source === 'ticketmaster') return 'See price on Ticketmaster';
  return d.link && !d.link_is_search ? 'See price on site' : 'Price not listed';
}

const people = (pt) => (pt ? pt.adults + (pt.children?.length || 0) : 1);
const groupText = (pt) => { const a = pt.adults, k = pt.children?.length || 0; return `${a} adult${a > 1 ? 's' : ''}${k ? ` + ${k} child${k > 1 ? 'ren' : ''}` : ''}`; };

/** "−38%" with what it's compared to, or "+12% above usual" */
export function SaveBadge({ d, long }) {
  if (d.is_free || d.save_pct == null) return null;
  const vs = { route: 'vs other dates', 'city-stars': 'vs similar hotels', city: 'vs hotels nearby', tickets: 'vs average ticket', history: 'vs usual price' }[d.save_basis] || 'vs usual';
  if (d.save_pct >= 3) return <span className="badge save">−{d.save_pct}%{long ? ` ${vs}` : ''}</span>;
  if (d.save_pct <= -10) return <span className="badge gray">+{-d.save_pct}% {long ? vs : 'above usual'}</span>;
  return long ? <span className="badge gray">About usual</span> : null;
}

/** Small line under the price: per person / group total / who a hotel price is for */
export function PriceFor({ d }) {
  if (d.is_free || d.price == null) return null;
  const pt = d.party || { adults: 1, children: [] };
  if (d.category === 'hotel') {
    const n = d.meta?.nights;
    if (d.price_for && d.party_match === false) return <span className="pricefor warn">Price for {groupText(d.price_for)}{n ? `, ${n} nights` : ''} · tap to check yours</span>;
    return <span className="pricefor">Total for {groupText(pt)}{n ? `, ${n} night${n > 1 ? 's' : ''}` : ''}</span>;
  }
  if (d.category === 'flight') return <span className="pricefor">per person{d.group_total ? ` · ≈ ${money(d.group_total, d.currency)} for ${people(pt)}` : ''}</span>;
  if (d.category === 'event') return <span className="pricefor">per ticket{d.group_total ? ` · ≈ ${money(d.group_total, d.currency)} for ${people(pt)}` : ''}</span>;
  return null;
}

export function PriceTag({ d, big }) {
  if (d.is_free) return <span className="price" style={{ color: 'var(--mint)', fontSize: big ? 30 : undefined }}>FREE</span>;
  if (d.price == null) return <span className="badge gray" style={big ? { fontSize: 14, padding: '6px 10px' } : undefined}>{priceNote(d)}</span>;
  const was = d.typical_price && d.save_pct >= 3 ? d.typical_price : null;
  return (<>
    {d.date_count > 1 && !big && <span className="muted" style={{ fontSize: 12, marginRight: -2 }}>from</span>}
    <span className="price" style={{ fontSize: big ? 32 : undefined }}>{money(d.price, d.currency)}</span>
    {was && <span className="was">{money(was, d.currency)}</span>}
  </>);
}

export function DealCard({ d, onOpen }) {
  const open = () => onOpen?.(d);
  return (
    <div className="card deal" role="button" tabIndex={0} onClick={open} onKeyDown={(e) => (e.key === 'Enter' ? open() : null)} style={{ cursor: 'pointer' }}>
      <div className="thumb" style={d.image ? { backgroundImage: `url("${d.image}")` } : undefined}>
        {!d.image && catIcon(d.is_free ? 'free' : d.category)}
        {d.image && <span className="thumb-ic">{catIcon(d.is_free ? 'free' : d.category)}</span>}
      </div>
      <div className="body">
        <div className="t">{d.title}</div>
        <div className="s">{[d.subtitle, d.starts_at && d.category === 'event' ? shortDate(d.starts_at) : null].filter(Boolean).join(' · ')}</div>
        {d.reason && <div className="reason">✓ {d.reason}</div>}
        <div className="row">
          <PriceTag d={d} />
          <SaveBadge d={d} />
          {d.date_count > 1 && <span className="badge gold">📅 {d.date_count} dates</span>}
          {d.claimed_count > 0 && <span className="badge mint">{d.claimed_count} grabbed</span>}
          {d.source === 'community' && <span className="badge gold">Community</span>}
          {d.is_sample && <span className="badge gray">Sample</span>}
          {d.link && <a className="badge" href={d.link} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}
            style={{ marginLeft: 'auto', background: d.link_is_search ? 'var(--line)' : 'var(--brand)', color: d.link_is_search ? 'var(--ink-2)' : '#fff', padding: '5px 9px' }}>
            {d.link_is_search ? 'Search ↗' : 'Open deal ↗'}</a>}
        </div>
        <PriceFor d={d} />
      </div>
    </div>
  );
}

export function Sparkline({ points, currency }) {
  if (!points || points.length < 2) return <div className="muted">Price history builds up as Esplora keeps checking.</div>;
  const ys = points.map((p) => p.price); const min = Math.min(...ys), max = Math.max(...ys); const W = 320, H = 70, P = 6;
  const x = (i) => P + (i / (points.length - 1)) * (W - 2 * P);
  const y = (v) => H - P - ((v - min) / (max - min || 1)) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.price).toFixed(1)}`).join(' ');
  return (<div>
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#0b8de0" stopOpacity=".25" /><stop offset="1" stopColor="#0b8de0" stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${x(points.length - 1)},${H} L${x(0)},${H} Z`} fill="url(#g)" />
      <path d={d} fill="none" stroke="#0b8de0" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="muted" style={{ display: 'flex', justifyContent: 'space-between' }}><span>Low {money(min, currency)}</span><span>{points.length} checks</span><span>High {money(max, currency)}</span></div>
  </div>);
}

export function useAsync(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const seq = useRef(0);
  const run = useCallback((opts = {}) => {
    const id = ++seq.current; // ignore responses from older requests (fast tab switching)
    setState((s) => ({ ...s, loading: true, stale: !opts.keep }));
    return fn().then((data) => { if (id === seq.current) setState({ loading: false, stale: false, data, error: null }); })
      .catch((error) => { if (id === seq.current) setState((s) => ({ ...s, loading: false, stale: false, error })); });
  }, deps); // eslint-disable-line
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: (o) => run(o), refresh: () => run({ keep: true }), setData: (data) => setState((s) => ({ ...s, data: typeof data === 'function' ? data(s.data) : data })) };
}

export const Skeleton = ({ n = 4 }) => (<><div className="spinner" aria-label="Loading" />{Array.from({ length: n }, (_, i) => <div key={i} className="skel" />)}</>);
export const LoadBar = ({ on }) => (on ? <div className="loadbar" /> : null);

/** Line icons for the tab bar */
const ICONS = {
  deals: 'M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.7 6.7a1.4 1.4 0 0 1-2 0zM8 8h.01',
  free: 'M4 11h16v9H4zM3 7.5h18V11H3zM12 7.5V20M12 7.5S10.5 3.5 8 4s-1.5 3.5 4 3.5zM12 7.5s1.5-4 4-3.5 1.5 3.5-4 3.5z',
  feed: 'M4 6h16M4 12h16M4 18h10',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.7 3.1 2.6 3.5 5.2',
  inbox: 'M4 5h16v11H9l-5 4z',
};
export const Icon = ({ name }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>);

/** The app mark: a sky-blue streak with a plane at the end */
export const Logo = ({ size = 32 }) => (
  <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
    <defs>
      <linearGradient id="lg-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0f3560" /><stop offset="1" stopColor="#081a30" /></linearGradient>
      <linearGradient id="lg-st" x1="10" y1="88" x2="72" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#7dd3fc" stopOpacity="0" /><stop offset=".55" stopColor="#7dd3fc" stopOpacity=".75" /><stop offset="1" stopColor="#38bdf8" /></linearGradient>
    </defs>
    <rect width="100" height="100" rx="24" fill="url(#lg-bg)" />
    <circle cx="27" cy="27" r="6" fill="#ffe11a" />
    <path d="M6 92 C 28 80, 46 64, 61 40 L 71 48 C 52 68, 32 82, 6 92 Z" fill="url(#lg-st)" />
    <g transform="translate(70 37) rotate(-52)" fill="#fff">
      <path d="M-15 -2.6 L11 -2.6 C16 -2.6 19 -1.2 19 0 C19 1.2 16 2.6 11 2.6 L-15 2.6 Z" />
      <path d="M3 -2 L-5 -16 L-9.5 -16 L-4 -2 Z M3 2 L-5 16 L-9.5 16 L-4 2 Z" />
      <path d="M-11 -2 L-16 -8.5 L-19 -8.5 L-16 -2 Z M-11 2 L-16 8.5 L-19 8.5 L-16 2 Z" />
    </g>
  </svg>);

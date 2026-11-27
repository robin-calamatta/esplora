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
  useEffect(() => { document.body.style.overflow = open ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [open]);
  if (!open) return null;
  return (<>
    <div className="sheet-bg" onClick={onClose} />
    <div className="sheet" role="dialog"><div className="grab" />{children}</div>
  </>);
}

export const Switch = ({ on, onChange }) => <button className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} aria-pressed={on} />;

export const Empty = ({ e = '🔍', children }) => <div className="empty"><span className="e">{e}</span>{children}</div>;

export function PriceTag({ d, big }) {
  if (d.is_free) return <span className="price" style={{ color: 'var(--mint)', fontSize: big ? 30 : undefined }}>FREE</span>;
  if (d.price == null) return <span className="badge gray">See price</span>;
  return (<>
    <span className="price" style={{ fontSize: big ? 32 : undefined }}>{money(d.price, d.currency)}</span>
    {d.baseline > d.price * 1.05 && <span className="was">{money(d.baseline, d.currency)}</span>}
  </>);
}

export function DealCard({ d, onOpen }) {
  return (
    <button className="card deal" onClick={() => onOpen?.(d)}>
      <div className="thumb" style={d.image ? { backgroundImage: `url(${d.image})` } : undefined}>{!d.image && catIcon(d.is_free ? 'free' : d.category)}</div>
      <div className="body">
        <div className="t">{d.title}</div>
        <div className="s">{[d.subtitle, d.starts_at && d.category === 'event' ? shortDate(d.starts_at) : null].filter(Boolean).join(' · ')}</div>
        {d.reason && <div className="reason">✓ {d.reason}</div>}
        <div className="row">
          <PriceTag d={d} />
          {!d.is_free && d.discount_pct >= 15 && <span className="badge">−{d.discount_pct}%</span>}
          {d.claimed_count > 0 && <span className="badge mint">{d.claimed_count} grabbed</span>}
          {d.source === 'community' && <span className="badge gold">Community</span>}
          {d.is_sample && <span className="badge gray">Sample</span>}
        </div>
      </div>
    </button>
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
      <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ff5e3a" stopOpacity=".25" /><stop offset="1" stopColor="#ff5e3a" stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${x(points.length - 1)},${H} L${x(0)},${H} Z`} fill="url(#g)" />
      <path d={d} fill="none" stroke="#ff5e3a" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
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

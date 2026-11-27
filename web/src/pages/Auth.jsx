import { useEffect, useRef, useState } from 'react';
import { get, post, auth } from '../api.js';

// Google Identity Services button. Popup in the browser; full-page redirect inside an installed app.
function GoogleButton({ onToken, onError }) {
  const el = useRef(null); const [clientId, setClientId] = useState(null); const [failed, setFailed] = useState(false);
  useEffect(() => { get('/auth/config').then((c) => setClientId(c.google_client_id)).catch(() => {}); }, []);
  useEffect(() => {
    if (!clientId) return;
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const init = () => {
      window.google.accounts.id.initialize({
        client_id: clientId, ux_mode: standalone ? 'redirect' : 'popup', login_uri: `${location.origin}/api/auth/google/redirect`,
        callback: async ({ credential }) => { try { const r = await post('/auth/google', { credential }); onToken(r); } catch (e) { onError(e.message); } },
      });
      window.google.accounts.id.renderButton(el.current, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(el.current.offsetWidth || 340, 400) });
    };
    if (window.google?.accounts?.id) return init();
    const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = init;
    sc.onerror = () => setFailed(true); // e.g. blocked by a content blocker: email sign-up still works document.head.appendChild(sc);
  }, [clientId]); // eslint-disable-line
  if (!clientId || failed) return null;
  return (<>
    <div ref={el} style={{ display: 'flex', justifyContent: 'center', minHeight: 44 }} />
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '16px 0', color: 'var(--ink-3)', fontSize: 13 }}>
      <div style={{ flex: 1, height: 1, background: 'var(--line)' }} />or use email<div style={{ flex: 1, height: 1, background: 'var(--line)' }} /></div>
  </>);
}

export default function Auth({ onDone }) {
  const [mode, setMode] = useState('register');
  const [f, setF] = useState({ name: '', handle: '', email: '', password: '' });
  const [err, setErr] = useState(() => new URLSearchParams(location.search).get('auth_error') === 'csrf' ? 'Google sign-in expired, please try again.' : new URLSearchParams(location.search).get('auth_error') || '');
  const [busy, setBusy] = useState(false);
  const onGoogle = (r) => { auth.set(r.token); if (r.created) history.replaceState({}, '', '/settings?welcome=1'); onDone(); };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const r = mode === 'register' ? await post('/auth/register', f) : await post('/auth/login', { email: f.email, password: f.password });
      auth.set(r.token);
      if (mode === 'register') history.replaceState({}, '', '/settings?welcome=1');
      onDone();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  return (
    <form className="auth" onSubmit={submit}>
      <div className="logo" style={{ marginBottom: 18 }}><i style={{ width: 52, height: 52, fontSize: 26, borderRadius: 16 }}>🧭</i></div>
      <h1>Esplora.</h1>
      <p className="tag">Cheap flights, hotels, cruises, tickets, food deals and free stuff near you — and a ping the moment prices drop.</p>
      <GoogleButton onToken={onGoogle} onError={setErr} />
      {mode === 'register' && (<div className="row2">
        <div className="field"><label>Name</label><input className="input" value={f.name} onChange={set('name')} required autoComplete="name" /></div>
        <div className="field"><label>Handle</label><input className="input" value={f.handle} onChange={(e) => setF({ ...f, handle: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} placeholder="robin" required /></div>
      </div>)}
      <div className="field"><label>{mode === 'login' ? 'Email or handle' : 'Email'}</label><input className="input" type={mode === 'login' ? 'text' : 'email'} value={f.email} onChange={set('email')} required autoComplete="email" /></div>
      <div className="field"><label>Password</label><input className="input" type="password" value={f.password} onChange={set('password')} required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></div>
      {err && <p style={{ color: 'var(--danger)', fontSize: 14, margin: '0 0 12px' }}>{err}</p>}
      <button className="btn block" disabled={busy}>{busy ? '…' : mode === 'register' ? 'Create account' : 'Sign in'}</button>
      <button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(''); }}>
        {mode === 'login' ? 'New here? Create an account' : 'I already have an account'}
      </button>
      <p className="muted" style={{ textAlign: 'center', marginTop: 18 }}>
        By continuing you agree to the <a href="/terms.html">Terms</a> and <a href="/privacy.html">Privacy Policy</a>.
      </p>
    </form>
  );
}

import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { get, auth, openStream } from './api.js';
import { useRouter, Avatar, useToast, Icon } from './components.jsx';
import Auth from './pages/Auth.jsx';
import Deals from './pages/Deals.jsx';
import Feed from './pages/Feed.jsx';
import People from './pages/People.jsx';
import GroupPage from './pages/Group.jsx';
import Inbox from './pages/Inbox.jsx';
import Thread from './pages/Thread.jsx';
import Settings from './pages/Settings.jsx';
import DealSheet from './pages/DealSheet.jsx';
import HelpSheet from './pages/Help.jsx';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

export default function App() {
  const { path, go } = useRouter();
  const [me, setMe] = useState(null);
  const [booting, setBooting] = useState(!!auth.token);
  const [dealId, setDealId] = useState(null);
  const [counts, setCounts] = useState({ alerts: 0, messages: 0, requests: 0 });
  const [live, setLive] = useState(0); // bump on any live event so pages can refresh
  const [help, setHelp] = useState(false);

  const refreshMe = useCallback(() => get('/me').then(setMe).catch(() => setMe(null)).finally(() => setBooting(false)), []);
  const refreshCounts = useCallback(async () => {
    if (!auth.token) return;
    const [n, t, f] = await Promise.all([get('/notifications'), get('/messages'), get('/friends')]).catch(() => [{}, [], {}]);
    setCounts({ alerts: n.unread || 0, messages: (t || []).reduce((s, x) => s + x.unread, 0), requests: f.incoming?.length || 0 });
  }, []);

  useEffect(() => { if (auth.token) refreshMe(); }, [refreshMe]);
  useEffect(() => {
    if (!me) return;
    refreshCounts();
    const close = openStream({ notification: () => { refreshCounts(); setLive((x) => x + 1); }, message: () => { refreshCounts(); setLive((x) => x + 1); } });
    const onVis = () => document.visibilityState === 'visible' && refreshCounts();
    document.addEventListener('visibilitychange', onVis);
    return () => { close(); document.removeEventListener('visibilitychange', onVis); };
  }, [me?.user?.id]); // eslint-disable-line

  // deep links like /deal/12 from push notifications
  useEffect(() => { const m = path.match(/^\/deal\/(\d+)/); if (m) { setDealId(+m[1]); go('/'); } }, [path, go]);
  useEffect(() => { navigator.clearAppBadge?.().catch(() => {}); }, [path]);
  const toastUpdated = useToast();
  useEffect(() => { try { if (sessionStorage.getItem('esplora_updated')) { sessionStorage.removeItem('esplora_updated'); setTimeout(() => toastUpdated('✨ Esplora updated to the latest version'), 600); } } catch {} }, []); // eslint-disable-line
  useEffect(() => { if (me && !localStorage.getItem('esplora_seen_guide3')) { setHelp(true); localStorage.setItem('esplora_seen_guide3', '1'); } }, [me]);

  if (booting) return <div className="auth"><div className="skel" /></div>;
  if (!me) return <Auth onDone={refreshMe} />;

  const ctx = { me, refreshMe, openDeal: (d) => setDealId(d.id ?? d), counts, refreshCounts, live, openHelp: () => setHelp(true) };
  let page; let m;
  if (path === '/' || path.startsWith('/deal')) page = <Deals mode="deals" />;
  else if (path === '/free') page = <Deals mode="free" />;
  else if (path.startsWith('/feed') || path.startsWith('/tickets') || path.startsWith('/post')) page = <Feed initial={path.startsWith('/tickets') ? 'tickets' : 'all'} />;
  else if ((m = path.match(/^\/groups\/(\d+)/))) page = <GroupPage id={+m[1]} />;
  else if (path.startsWith('/friends') || path.startsWith('/groups') || path.startsWith('/people')) page = <People initial={path.startsWith('/groups') ? 'groups' : 'friends'} />;
  else if ((m = path.match(/^\/messages\/(\d+)/))) page = <Thread uid={+m[1]} />;
  else if (path.startsWith('/inbox') || path.startsWith('/messages')) page = <Inbox initial={path.startsWith('/messages') ? 'messages' : 'alerts'} />;
  else if (path.startsWith('/settings')) page = <Settings />;
  else page = <Deals mode="deals" />;

  const tab = (p, e, label, badge) => {
    const on = p === '/' ? path === '/' : path.startsWith(p) || (p === '/feed' && path.startsWith('/tickets')) || (p === '/people' && (path.startsWith('/friends') || path.startsWith('/groups'))) || (p === '/inbox' && path.startsWith('/messages'));
    return <button className={on ? 'on' : ''} onClick={() => go(p)} aria-label={label}><Icon name={e} />{label}{badge > 0 && <span className="dot">{badge > 9 ? '9+' : badge}</span>}</button>;
  };

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        {page}
        <nav className="nav"><div className="nav-in">
          {tab('/', 'deals', 'Deals')}
          {tab('/free', 'free', 'Free')}
          {tab('/feed', 'feed', 'Feed')}
          {tab('/people', 'people', 'People', counts.requests)}
          {tab('/inbox', 'inbox', 'Inbox', counts.alerts + counts.messages)}
        </div></nav>
        <DealSheet id={dealId} onClose={() => setDealId(null)} />
        <HelpSheet open={help} onClose={() => setHelp(false)} />
      </div>
    </AppCtx.Provider>
  );
}

export function TopBar({ title, children, back }) {
  const { go } = useRouter(); const { me, openHelp } = useApp();
  return (
    <header className="top">
      {back && <button className="iconbtn" onClick={() => history.length > 1 ? history.back() : go(back)}>←</button>}
      <h1>{title}</h1>
      {children}
      <button className="iconbtn" onClick={openHelp} aria-label="How Esplora works" style={{ fontWeight: 800 }}>?</button>
      <button onClick={() => go('/settings')} aria-label="Settings"><Avatar user={me.user} size={38} /></button>
    </header>
  );
}

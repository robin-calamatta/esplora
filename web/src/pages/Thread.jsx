import { useEffect, useRef, useState } from 'react';
import { get, post, ago } from '../api.js';
import { DealCard, Skeleton, useAsync, useToast } from '../components.jsx';
import { TopBar, useApp } from '../App.jsx';

export default function Thread({ uid }) {
  const { me, live, openDeal, refreshCounts } = useApp(); const toast = useToast();
  const { data, setData } = useAsync(() => get(`/messages/${uid}`), [uid, live]);
  const [text, setText] = useState(''); const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); if (data) refreshCounts(); }, [data?.messages?.length]); // eslint-disable-line
  const send = async () => {
    const body = text.trim(); if (!body) return; setText('');
    try { const m = await post(`/messages/${uid}`, { body }); setData((d) => ({ ...d, messages: d.messages.some((x) => x.id === m.id) ? d.messages : [...d.messages, m] })); }
    catch (e) { toast(e.message); setText(body); }
  };
  if (!data) return <><TopBar title="…" back="/inbox" /><Skeleton n={3} /></>;
  return (<>
    <TopBar title={data.user.name} back="/messages" />
    <div className="thread">
      {data.messages.length === 0 && <p className="muted" style={{ textAlign: 'center' }}>Say hi 👋 — share a deal or plan a trip.</p>}
      {data.messages.map((m) => (
        <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: m.from_id === me.user.id ? 'flex-end' : 'flex-start' }}>
          {m.deal && <div style={{ width: '82%' }}><DealCard d={m.deal} onOpen={openDeal} /></div>}
          <div className={`msg ${m.from_id === me.user.id ? 'me' : ''}`}>{m.body}</div>
          <span className="muted" style={{ fontSize: 11, margin: '2px 6px' }}>{ago(m.created_at)}</span>
        </div>))}
      <div ref={end} />
    </div>
    {data.can_message ? (
      <div className="composer"><input className="input" placeholder="Message…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
        <button className="btn" onClick={send} disabled={!text.trim()}>Send</button></div>
    ) : <p className="muted" style={{ textAlign: 'center' }}>You can message {data.user.name} once you're friends.</p>}
  </>);
}

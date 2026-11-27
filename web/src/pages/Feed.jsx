import { useEffect, useState } from 'react';
import { get, post, del, ago, money, shortDate } from '../api.js';
import { Avatar, DealCard, Empty, Skeleton, Sheet, useAsync, useToast, useRouter , useSticky } from '../components.jsx';
import { TopBar, useApp } from '../App.jsx';

export default function Feed({ initial = 'all' }) {
  const [tab, setTab] = useSticky('esplora_feed_tab', initial);
  useEffect(() => { if (initial !== 'all') setTab(initial); }, [initial]); // a link to a specific tab wins
  return (<>
    <TopBar title="Feed" />
    <div className="seg">{[['all', 'Everything'], ['claimed', 'Grabbed'], ['tickets', 'Tickets'], ['groups', 'Groups']].map(([id, l]) =>
      <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}</div>
    {tab === 'tickets' ? <Tickets /> : <PostList filter={tab} />}
  </>);
}

export function PostList({ filter = 'all', groupId }) {
  const { live } = useApp(); const toast = useToast();
  const [text, setText] = useState('');
  const { data, loading, reload, setData } = useAsync(() => get(groupId ? `/groups/${groupId}/feed` : `/feed?filter=${filter}`), [filter, groupId, live]);
  const submit = async () => { try { const p = await post('/posts', { body: text, group_id: groupId }); setData((d) => [p, ...(d || [])]); setText(''); } catch (e) { toast(e.message); } };
  return (<>
    {filter === 'all' && (
      <div className="card" style={{ margin: '0 16px 12px', padding: 10, display: 'flex', gap: 8 }}>
        <input className="input" style={{ border: 0 }} placeholder={groupId ? 'Say something to the group…' : 'Share a tip with friends…'} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && text && submit()} />
        <button className="btn sm" disabled={!text} onClick={submit}>Post</button>
      </div>)}
    {loading && !data ? <Skeleton n={3} /> : data?.length === 0
      ? <Empty e="🫶">{filter === 'claimed' ? 'When friends grab a deal it shows up here.' : 'Add friends to fill your feed with the deals they find and grab.'}</Empty>
      : data?.map((p) => <PostCard key={p.id} p={p} onDelete={() => { del(`/posts/${p.id}`); setData((d) => d.filter((x) => x.id !== p.id)); }} />)}
    {data?.length > 0 && <div style={{ textAlign: 'center', padding: 10 }}><button className="muted" onClick={reload}>↻ Refresh</button></div>}
  </>);
}

const VERB = { claimed: 'grabbed a deal', share: 'shared a deal', ticket: 'has tickets to share', text: '' };

function PostCard({ p, onDelete }) {
  const { openDeal, me } = useApp(); const { go } = useRouter();
  const [likes, setLikes] = useState({ n: p.likes, on: p.liked });
  const [open, setOpen] = useState(false); const [comments, setComments] = useState(null); const [c, setC] = useState('');
  const toggle = async () => { const r = await post(`/posts/${p.id}/like`); setLikes({ n: r.likes, on: r.liked }); };
  const openComments = async () => { setOpen(!open); if (!comments) setComments(await get(`/posts/${p.id}/comments`)); };
  const send = async () => { const x = await post(`/posts/${p.id}/comments`, { body: c }); setComments([...(comments || []), x]); setC(''); };
  return (
    <article className="card post">
      <div className="post-h">
        <Avatar user={p.author} />
        <div className="who"><b>{p.author.name} <span className="muted" style={{ fontWeight: 500 }}>{VERB[p.type]}</span></b>
          <span className="muted">@{p.author.handle} · {ago(p.created_at)}{p.group ? ` · ${p.group.emoji} ${p.group.name}` : ''}</span></div>
        {p.author.id === me.user.id && <button className="muted" onClick={onDelete} aria-label="Delete">✕</button>}
      </div>
      {p.body && <p>{p.body}</p>}
      {p.deal && <DealCard d={p.deal} onOpen={openDeal} />}
      {p.ticket && (
        <button className="card deal" onClick={() => go('/tickets')}>
          <div className="thumb">🎟️</div>
          <div className="body"><div className="t">{p.ticket.title}</div>
            <div className="s">{[p.ticket.quantity + ' ticket' + (p.ticket.quantity > 1 ? 's' : ''), p.ticket.venue, shortDate(p.ticket.event_date)].filter(Boolean).join(' · ')}</div>
            <div className="row">{p.ticket.price === 0 ? <span className="price" style={{ color: 'var(--mint)' }}>FREE</span> : <span className="price">{money(p.ticket.price, p.ticket.currency)}</span>}
              <span className={`badge ${p.ticket.status === 'available' ? 'mint' : 'gray'}`}>{p.ticket.status}</span></div></div>
        </button>)}
      <div className="actions">
        <button className={likes.on ? 'on' : ''} onClick={toggle}>{likes.on ? '♥' : '♡'} {likes.n || ''}</button>
        <button onClick={openComments}>💬 {(comments?.length ?? p.comment_count) || ''}</button>
        {p.deal && <button onClick={() => openDeal(p.deal)}>↗ View</button>}
      </div>
      {open && <div className="comments">
        {comments?.map((x) => <div key={x.id} className="comment"><Avatar user={x} size={28} /><div className="bub"><b>{x.name}</b> {x.body}<div className="muted" style={{ fontSize: 11 }}>{ago(x.created_at)}</div></div></div>)}
        <div style={{ display: 'flex', gap: 6 }}><input className="input" style={{ padding: '9px 12px' }} placeholder="Write a comment…" value={c} onChange={(e) => setC(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && c && send()} />
          <button className="btn sm" disabled={!c} onClick={send}>Send</button></div>
      </div>}
    </article>
  );
}

// ================= Tickets =================
const REASONS = { cant_attend: "Can't make it", extra: 'Have extras', free_giveaway: 'Giving away', other: 'Other' };

function Tickets() {
  const toast = useToast(); const { go } = useRouter();
  const [scope, setScope] = useState('all'); const [adding, setAdding] = useState(false); const [reqs, setReqs] = useState(null);
  const { data, loading, reload } = useAsync(() => get(`/tickets?scope=${scope}`), [scope]);
  const ask = async (t) => { try { await post(`/tickets/${t.id}/request`); toast(`Asked ${t.seller.name} ✓`); reload(); } catch (e) { toast(e.message); } };
  const showReqs = async (t) => setReqs({ t, users: await get(`/tickets/${t.id}/requests`) });
  const give = async (uid) => { await post(`/tickets/${reqs.t.id}/give`, { user_id: uid }); toast('Marked as given 🎉'); setReqs(null); reload(); };

  return (<>
    <div className="chips">{[['all', 'Everyone'], ['friends', 'Friends'], ['mine', 'Mine']].map(([id, l]) => <button key={id} className={`chip sm ${scope === id ? 'on' : ''}`} onClick={() => setScope(id)}>{l}</button>)}
      <button className="chip sm" style={{ background: 'var(--brand)', color: '#fff', borderColor: 'var(--brand)' }} onClick={() => setAdding(true)}>＋ Share tickets</button></div>
    {loading && !data ? <Skeleton n={3} /> : data?.length === 0 ? <Empty e="🎟️">No tickets up for grabs. Can't make an event? Share yours so they don't go to waste.</Empty>
      : data?.map((t) => (
        <div key={t.id} className="card post">
          <div className="post-h"><div className="thumb" style={{ width: 46, height: 46, borderRadius: 12, background: 'var(--brand-soft)', display: 'grid', placeItems: 'center', fontSize: 22 }}>🎟️</div>
            <div className="who"><b>{t.title}</b><span className="muted">{[t.venue, t.city, shortDate(t.event_date)].filter(Boolean).join(' · ')}</span></div>
            <div style={{ textAlign: 'right' }}>{t.price === 0 ? <span className="price" style={{ color: 'var(--mint)' }}>FREE</span> : <span className="price">{money(t.price, t.currency)}</span>}<div className="muted">× {t.quantity}</div></div></div>
          {t.note && <p>{t.note}</p>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Avatar user={t.seller} size={24} /><span className="muted" style={{ flex: 1 }}>{t.mine ? 'You' : t.seller.name} · {REASONS[t.reason] || ''}</span>
            {t.mine ? (<><button className="btn soft sm" onClick={() => showReqs(t)}>Requests</button><button className="btn ghost sm" onClick={async () => { await del(`/tickets/${t.id}`); reload(); }}>Remove</button></>)
              : t.requested ? <span className="badge mint">Requested</span>
              : <><button className="btn sm" onClick={() => ask(t)}>I want it</button>{t.is_friend && <button className="btn ghost sm" onClick={() => go(`/messages/${t.seller.id}`)}>💬</button>}</>}
          </div>
        </div>))}
    <TicketForm open={adding} onClose={() => setAdding(false)} onDone={() => { setAdding(false); setScope('mine'); reload(); }} />
    <Sheet open={!!reqs} onClose={() => setReqs(null)}>
      <h2>Who gets it?</h2><p className="muted">{reqs?.t.title}</p>
      {reqs?.users.length === 0 && <Empty e="⏳">No requests yet.</Empty>}
      {reqs?.users.map((u) => <div key={u.id} className="card person" style={{ margin: '0 0 8px' }}><Avatar user={u} /><div className="who"><b>{u.name}</b><span>@{u.handle}</span></div>
        <button className="btn mint sm" onClick={() => give(u.id)}>Give</button></div>)}
      <button className="btn ghost block" onClick={() => give(null)}>Mark as gone (no one here)</button>
    </Sheet>
  </>);
}

function TicketForm({ open, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ title: '', venue: '', city: '', event_date: '', quantity: 1, price: 0, reason: 'cant_attend', note: '', visibility: 'friends' });
  const set = (k, num) => (e) => setF({ ...f, [k]: num ? Number(e.target.value) : e.target.value });
  const submit = async () => { try { await post('/tickets', { ...f, event_date: f.event_date || undefined }); toast('Tickets shared ✓ Friends were notified'); onDone(); } catch (e) { toast(e.message); } };
  return (<Sheet open={open} onClose={onClose}>
    <h2>Share tickets</h2><p className="muted" style={{ marginTop: 0 }}>Free or cheap — help someone go instead of letting them go to waste.</p>
    <div className="field"><label>Event</label><input className="input" value={f.title} onChange={set('title')} placeholder="Barrie Colts vs Oshawa" /></div>
    <div className="row2"><div className="field"><label>Venue</label><input className="input" value={f.venue} onChange={set('venue')} /></div>
      <div className="field"><label>Date</label><input className="input" type="date" value={f.event_date} onChange={set('event_date')} /></div></div>
    <div className="row2"><div className="field"><label>How many</label><input className="input" type="number" min="1" max="20" value={f.quantity} onChange={set('quantity', 1)} /></div>
      <div className="field"><label>Price each (0 = free)</label><input className="input" type="number" min="0" value={f.price} onChange={set('price', 1)} /></div></div>
    <div className="chips wrap" style={{ marginBottom: 12 }}>{Object.entries(REASONS).map(([k, l]) => <button key={k} className={`chip sm ${f.reason === k ? 'on' : ''}`} onClick={() => setF({ ...f, reason: k })}>{l}</button>)}</div>
    <div className="field"><label>Note</label><textarea className="input" value={f.note} onChange={set('note')} placeholder="Section 104, e-transfer to me after" /></div>
    <div className="chips wrap" style={{ marginBottom: 14 }}>{[['friends', '👥 Friends only'], ['public', '🌎 Everyone']].map(([k, l]) => <button key={k} className={`chip sm ${f.visibility === k ? 'on' : ''}`} onClick={() => setF({ ...f, visibility: k })}>{l}</button>)}</div>
    <button className="btn block" disabled={f.title.length < 2} onClick={submit}>Share</button>
  </Sheet>);
}

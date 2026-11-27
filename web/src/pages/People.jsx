import { useState, useEffect } from 'react';
import { get, post, patch, del, CATS } from '../api.js';
import { Avatar, Empty, Skeleton, Sheet, useAsync, useToast, useRouter , useSticky } from '../components.jsx';
import { TopBar, useApp } from '../App.jsx';

export default function People({ initial = 'friends' }) {
  const [tab, setTab] = useSticky('esplora_people_tab', initial);
  useEffect(() => { if (initial !== 'friends') setTab(initial); }, [initial]); // a link to a specific tab wins
  return (<>
    <TopBar title="People" />
    <div className="seg">{[['friends', 'Friends'], ['groups', 'Groups']].map(([id, l]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}</div>
    {tab === 'friends' ? <Friends /> : <Groups />}
  </>);
}

function Friends() {
  const toast = useToast(); const { go } = useRouter(); const { refreshCounts, live, me } = useApp();
  const [q, setQ] = useState(''); const [results, setResults] = useState([]);
  const { data, loading, reload } = useAsync(() => get('/friends'), [live]);
  useEffect(() => { const t = setTimeout(() => q.length >= 2 ? get(`/users/search?q=${encodeURIComponent(q)}`).then(setResults) : setResults([]), 250); return () => clearTimeout(t); }, [q]);
  const act = async (fn, msg) => { try { await fn(); toast(msg); reload(); refreshCounts(); if (q) get(`/users/search?q=${encodeURIComponent(q)}`).then(setResults); } catch (e) { toast(e.message); } };
  const invite = () => { const text = `Join me on Esplora for deal alerts — add me: @${me.user.handle}`; navigator.share ? navigator.share({ title: 'Esplora', text, url: location.origin }) : (navigator.clipboard.writeText(`${text} ${location.origin}`), toast('Invite copied')); };

  return (<>
    <div className="pad" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
      <input className="input" placeholder="Find people by name or @handle" value={q} onChange={(e) => setQ(e.target.value)} />
      <button className="btn ghost" onClick={invite}>Invite</button>
    </div>
    {results.map((u) => (
      <div key={u.id} className="card person"><Avatar user={u} /><div className="who"><b>{u.name}</b><span>@{u.handle}</span></div>
        {u.relation === 'none' && <button className="btn sm" onClick={() => act(() => post('/friends/request', { user_id: u.id }), 'Request sent')}>Add</button>}
        {u.relation === 'outgoing' && <span className="badge gray">Requested</span>}
        {u.relation === 'incoming' && <button className="btn mint sm" onClick={() => act(() => post(`/friends/${u.id}/accept`), 'Friends now 🎉')}>Accept</button>}
        {u.relation === 'friend' && <span className="badge mint">Friend</span>}
      </div>))}
    {loading && !data ? <Skeleton n={3} /> : (<>
      {data.incoming.length > 0 && <><div className="section-h"><h2>Requests</h2></div>
        {data.incoming.map((u) => <div key={u.id} className="card person"><Avatar user={u} /><div className="who"><b>{u.name}</b><span>@{u.handle}</span></div>
          <button className="btn mint sm" onClick={() => act(() => post(`/friends/${u.id}/accept`), 'Friends now 🎉')}>Accept</button>
          <button className="btn ghost sm" onClick={() => act(() => post(`/friends/${u.id}/decline`), 'Declined')}>✕</button></div>)}</>}
      {data.outgoing.length > 0 && <><div className="section-h"><h2>Sent</h2></div>
        {data.outgoing.map((u) => <div key={u.id} className="card person"><Avatar user={u} /><div className="who"><b>{u.name}</b><span>@{u.handle} · waiting</span></div>
          <button className="btn ghost sm" onClick={() => act(() => del(`/friends/${u.id}`), 'Cancelled')}>Cancel</button></div>)}</>}
      <div className="section-h"><h2>Friends</h2><span className="muted">{data.friends.length}</span></div>
      {data.friends.length === 0 ? <Empty e="👋">Search above or send an invite. Friends can message you, see what you grab, and join groups.</Empty>
        : data.friends.map((u) => <div key={u.id} className="card person"><Avatar user={u} /><div className="who"><b>{u.name}</b><span>@{u.handle}</span></div>
          <button className="btn soft sm" onClick={() => go(`/messages/${u.id}`)}>Message</button>
          <button className="btn ghost sm" onClick={() => confirm(`Remove ${u.name} as a friend?`) && act(() => del(`/friends/${u.id}`), 'Removed')}>⋯</button></div>)}
    </>)}
  </>);
}

function Groups() {
  const toast = useToast(); const { go } = useRouter(); const { live } = useApp();
  const [creating, setCreating] = useState(false);
  const { data, loading, reload } = useAsync(() => get('/groups'), [live]);
  const act = async (fn, msg) => { try { await fn(); toast(msg); reload(); } catch (e) { toast(e.message); } };
  const invites = data?.filter((g) => g.my_status === 'invited') || []; const mine = data?.filter((g) => g.my_status === 'member') || [];
  return (<>
    <div className="pad" style={{ marginBottom: 12 }}><button className="btn block" onClick={() => setCreating(true)}>＋ New group</button></div>
    {loading && !data ? <Skeleton n={2} /> : (<>
      {invites.length > 0 && <><div className="section-h"><h2>Invites</h2></div>
        {invites.map((g) => <div key={g.group_id || g.id} className="card person"><span style={{ fontSize: 28 }}>{g.emoji}</span>
          <div className="who"><b>{g.name}</b><span>from {g.invited_by_name} · {g.member_count} members</span></div>
          <button className="btn mint sm" onClick={() => act(() => post(`/groups/${g.id}/accept`), `Joined ${g.name}`)}>Join</button>
          <button className="btn ghost sm" onClick={() => act(() => post(`/groups/${g.id}/decline`), 'Declined')}>✕</button></div>)}</>}
      <div className="section-h"><h2>Your groups</h2></div>
      {mine.length === 0 ? <Empty e="🧳">Make a group for a trip or a crew. Everyone gets the same deal alerts and can share finds together.</Empty>
        : mine.map((g) => <button key={g.id} className="card person" style={{ width: 'calc(100% - 32px)' }} onClick={() => go(`/groups/${g.id}`)}><span style={{ fontSize: 28 }}>{g.emoji}</span>
          <div className="who" style={{ textAlign: 'left' }}><b>{g.name}</b><span>{g.member_count} members{g.watch_categories.length || g.watch_keywords.length ? ' · shared alerts on' : ''}</span></div><span>→</span></button>)}
    </>)}
    <GroupForm open={creating} onClose={() => setCreating(false)} onDone={(g) => { setCreating(false); go(`/groups/${g.id}`); }} />
  </>);
}

export function GroupForm({ open, onClose, onDone, group }) {
  const toast = useToast();
  const [friends, setFriends] = useState([]);
  const [f, setF] = useState({ name: '', emoji: '✈️', watch_categories: [], watch_keywords: '', watch_max_price: '', invite: [] });
  useEffect(() => {
    if (!open) return;
    if (!group) get('/friends').then((x) => setFriends(x.friends));
    if (group) setF({ name: group.name, emoji: group.emoji, watch_categories: group.watch_categories, watch_keywords: group.watch_keywords.join(', '), watch_max_price: group.watch_max_price || '', invite: [] });
  }, [open]); // eslint-disable-line
  const tog = (k, v) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });
  const submit = async () => {
    const body = { ...f, watch_keywords: f.watch_keywords.split(',').map((s) => s.trim()).filter(Boolean), watch_max_price: f.watch_max_price ? Number(f.watch_max_price) : null };
    try { onDone(group ? await patch(`/groups/${group.id}`, body) : await post('/groups', body)); toast(group ? 'Saved' : 'Group created — invites sent'); } catch (e) { toast(e.message); }
  };
  return (<Sheet open={open} onClose={onClose}>
    <h2>{group ? 'Group alerts' : 'New group'}</h2>
    <div style={{ display: 'flex', gap: 8, margin: '12px 0' }}>{['✈️', '🌴', '🚢', '🎸', '🏒', '🍕', '👨‍👩‍👧', '🎉'].map((e) => <button key={e} className={`chip ${f.emoji === e ? 'on' : ''}`} style={{ fontSize: 18, padding: '6px 10px' }} onClick={() => setF({ ...f, emoji: e })}>{e}</button>)}</div>
    <div className="field"><label>Name</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Spring break crew" /></div>
    <div className="field"><label>Shared alerts — everyone in the group gets pinged for</label>
      <div className="chips wrap">{CATS.filter((c) => c.id !== 'all').map((c) => <button key={c.id} className={`chip sm ${f.watch_categories.includes(c.id) ? 'on' : ''}`} onClick={() => tog('watch_categories', c.id)}>{c.icon} {c.label}</button>)}</div></div>
    <div className="row2"><div className="field"><label>Keywords</label><input className="input" value={f.watch_keywords} onChange={(e) => setF({ ...f, watch_keywords: e.target.value })} placeholder="cancun, punta cana" /></div>
      <div className="field"><label>Max price</label><input className="input" inputMode="decimal" value={f.watch_max_price} onChange={(e) => setF({ ...f, watch_max_price: e.target.value })} placeholder="900" /></div></div>
    {!group && friends.length > 0 && <div className="field"><label>Invite friends (they can accept or decline)</label>
      {friends.map((u) => <button key={u.id} className="card person" style={{ margin: '0 0 6px', width: '100%', outline: f.invite.includes(u.id) ? '2px solid var(--brand)' : 'none' }} onClick={() => tog('invite', u.id)}>
        <Avatar user={u} size={32} /><div className="who" style={{ textAlign: 'left' }}><b>{u.name}</b></div><span>{f.invite.includes(u.id) ? '✓' : '＋'}</span></button>)}</div>}
    <button className="btn block" disabled={!f.name} onClick={submit}>{group ? 'Save' : 'Create group'}</button>
  </Sheet>);
}

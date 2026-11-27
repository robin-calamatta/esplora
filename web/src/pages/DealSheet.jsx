import { useEffect, useState } from 'react';
import { get, post, del, catIcon, shortDate, money } from '../api.js';
import { Sheet, PriceTag, Sparkline, Avatar, useToast } from '../components.jsx';

export default function DealSheet({ id, onClose }) {
  const toast = useToast();
  const [d, setD] = useState(null); const [share, setShare] = useState(false);
  const [targets, setTargets] = useState(null); const [note, setNote] = useState('');

  useEffect(() => { setD(null); setShare(false); if (id) get(`/deals/${id}`).then(setD).catch((e) => { toast(e.message); onClose(); }); }, [id]); // eslint-disable-line
  useEffect(() => { if (share && !targets) Promise.all([get('/friends'), get('/groups')]).then(([f, g]) => setTargets({ friends: f.friends, groups: g.filter((x) => x.my_status === 'member') })); }, [share, targets]);

  if (!id) return null;
  const save = async () => { const r = d.saved ? await del(`/deals/${d.id}/save`) : await post(`/deals/${d.id}/save`); setD({ ...d, saved: r.saved }); toast(r.saved ? 'Saved' : 'Removed'); };
  const claim = async () => { await post(`/deals/${d.id}/claim`, { body: note }); toast('Nice! Shared with your friends 🎉'); setD({ ...d, claimed_count: d.claimed_count + 1 }); };
  const send = async (body) => { try { await post(`/deals/${d.id}/share`, { ...body, body: note }); toast('Shared ✓'); setShare(false); setNote(''); } catch (e) { toast(e.message); } };
  const nativeShare = () => navigator.share?.({ title: d.title, text: `${d.title} — ${d.is_free ? 'FREE' : money(d.price, d.currency)} on Esplora`, url: d.url || location.origin });

  return (<Sheet open onClose={onClose}>
    {!d ? <div className="skel" style={{ margin: 0, height: 220 }} /> : !share ? (<>
      {d.image && <div style={{ height: 170, borderRadius: 18, background: `center/cover url(${d.image})`, marginBottom: 14 }} />}
      <div className="muted" style={{ fontWeight: 600 }}>{catIcon(d.is_free ? 'free' : d.category)} {d.category.toUpperCase()} {d.is_sample && '· SAMPLE DATA'}</div>
      <h2>{d.title}</h2>
      <p className="muted" style={{ margin: '2px 0 12px' }}>{d.subtitle}</p>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 6 }}>
        <PriceTag d={d} big />{!d.is_free && d.discount_pct > 0 && <span className="badge">−{d.discount_pct}% vs normal</span>}
      </div>
      <div className="card" style={{ padding: 14, margin: '12px 0' }}>
        <div className="kv"><span>Usually</span><b>{d.is_free ? '—' : d.baseline ? money(d.baseline, d.currency) : 'Learning…'}</b></div>
        {d.starts_at && <div className="kv"><span>When</span><b>{shortDate(d.starts_at)}{d.ends_at ? ` → ${shortDate(d.ends_at)}` : ''}</b></div>}
        {d.city && <div className="kv"><span>Where</span><b>{d.city}</b></div>}
        <div className="kv"><span>Source</span><b>{d.source === 'community' ? `Posted by ${d.posted_by_user?.name || 'a member'}` : d.source}</b></div>
      </div>
      {!d.is_free && <div className="card" style={{ padding: 14, marginBottom: 12 }}><b style={{ fontSize: 14 }}>Price history</b><Sparkline points={d.history} currency={d.currency} /></div>}
      {d.claimers?.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <div style={{ display: 'flex' }}>{d.claimers.slice(0, 5).map((u, i) => <div key={u.id} style={{ marginLeft: i ? -10 : 0, border: '2px solid var(--bg)', borderRadius: '50%' }}><Avatar user={u} size={28} /></div>)}</div>
        <span className="muted">{d.claimers.map((u) => u.name.split(' ')[0]).slice(0, 2).join(', ')}{d.claimers.length > 2 ? ` +${d.claimers.length - 2}` : ''} grabbed this</span></div>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {d.link && <a className="btn" style={{ gridColumn: '1 / -1' }} href={d.link} target="_blank" rel="noopener">{d.link_label || 'Get this deal'} ↗</a>}
        {d.link_is_search && <div className="muted" style={{ gridColumn: '1/-1', textAlign: 'center', fontSize: 12 }}>
          {d.is_sample ? 'Sample listing: this opens a real search so you can compare.' : 'This source doesn’t give a direct link, so this opens a search with the details filled in.'}</div>}
        <button className="btn ghost" onClick={save}>{d.saved ? '★ Saved' : '☆ Save'}</button>
        <button className="btn ghost" onClick={() => setShare(true)}>↗ Share</button>
        <button className="btn mint" style={{ gridColumn: '1 / -1' }} onClick={claim}>✓ I grabbed it</button>
      </div>
    </>) : (<>
      <h2>Share “{d.title}”</h2>
      <div className="field" style={{ marginTop: 10 }}><textarea className="input" placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <button className="btn block" onClick={() => send({ to: 'feed' })}>📣 Post to my feed</button>
      {navigator.share && <button className="btn ghost block" style={{ marginTop: 8 }} onClick={nativeShare}>📤 Share outside Esplora</button>}
      {targets?.groups.length > 0 && <><div className="section-h" style={{ margin: '16px 0 8px' }}><h2 style={{ fontSize: 16 }}>Groups</h2></div>
        {targets.groups.map((g) => <button key={g.id} className="card person" style={{ margin: '0 0 8px', width: '100%' }} onClick={() => send({ to: 'group', group_id: g.id })}>
          <span style={{ fontSize: 26 }}>{g.emoji}</span><div className="who"><b>{g.name}</b><span>{g.member_count} members</span></div><span>→</span></button>)}</>}
      {targets?.friends.length > 0 && <><div className="section-h" style={{ margin: '16px 0 8px' }}><h2 style={{ fontSize: 16 }}>Send to a friend</h2></div>
        {targets.friends.map((u) => <button key={u.id} className="card person" style={{ margin: '0 0 8px', width: '100%' }} onClick={() => send({ to: 'friend', user_id: u.id })}>
          <Avatar user={u} /><div className="who"><b>{u.name}</b><span>@{u.handle}</span></div><span>→</span></button>)}</>}
      <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setShare(false)}>Back</button>
    </>)}
  </Sheet>);
}

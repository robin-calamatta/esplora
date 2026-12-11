import { useEffect, useState } from 'react';
import { get, post, del, catIcon, shortDate, money } from '../api.js';
import { Sheet, PriceTag, Sparkline, Avatar, useToast, priceNote, SaveBadge, PriceFor } from '../components.jsx';

const longDate = (s) => s ? new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString('en-CA', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' }) : '';
const timeOf = (s) => s && s.length > 10 ? new Date(s).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }) : '';
const agoText = (s) => { const m = Math.round((Date.now() - new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z')) / 60000);
  return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const KV = ({ k, v }) => (v ? <div className="kv"><span className="muted" style={{ fontSize: 14 }}>{k}</span><b style={{ textAlign: 'right', maxWidth: '65%' }}>{v}</b></div> : null);

/** Every date this same flight / hotel / event is available, with its price */
function Dates({ d, onPick }) {
  const fmt = (x) => new Date(x.length === 10 ? x + 'T12:00' : x).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
  const cheapest = Math.min(...d.dates.filter((x) => x.price != null).map((x) => x.price));
  return (<div className="card" style={{ padding: '10px 14px', margin: '12px 0' }}>
    <b style={{ fontSize: 14 }}>📅 {d.dates.length} dates available</b>
    <p className="muted" style={{ margin: '2px 0 6px', fontSize: 12.5 }}>Tap a bar or a date to see it. Yellow = cheapest.</p>
    {d.dates.filter((x) => x.price != null).length > 2 && (() => {
      const pr = d.dates.filter((x) => x.price != null); const max = Math.max(...pr.map((x) => x.price));
      return <div className="pricebars" aria-label="Price by date">{pr.map((x) => (
        <button key={x.id} title={`${fmt(x.starts_at)}: ${money(x.price, x.currency || d.currency)}`} className={`${x.price === cheapest ? 'low' : ''} ${x.id === d.id ? 'on' : ''}`}
          style={{ height: `${Math.max(12, (x.price / max) * 100)}%` }} onClick={() => onPick(x.id)} />))}</div>;
    })()}
    <div style={{ maxHeight: 220, overflowY: 'auto' }}>
      {d.dates.map((x) => {
        const nights = x.ends_at && d.category !== 'event' ? Math.round((new Date(x.ends_at) - new Date(x.starts_at)) / 864e5) : null;
        const on = x.id === d.id;
        return (<button key={x.id} className="kv" onClick={() => onPick(x.id)} style={{ width: '100%', gap: 12, fontWeight: on ? 700 : 400, background: on ? 'var(--brand-soft)' : undefined, borderRadius: 8, padding: '9px 8px', alignItems: 'center' }}>
          <span style={{ textAlign: 'left' }}>{fmt(x.starts_at)}{x.ends_at && d.category !== 'event' ? ` → ${fmt(x.ends_at)}` : ''}{nights ? <span className="muted"> · {nights} nights</span> : ''}</span>
          <span style={{ whiteSpace: 'nowrap', flex: 'none' }}>{x.is_free ? 'FREE' : x.price != null ? money(x.price, x.currency || d.currency) : <span className="muted" style={{ fontWeight: 400, fontSize: 12.5 }}>{priceNote({ meta: x.meta || {} })}</span>}{x.price != null && x.price === cheapest && d.dates.length > 2 ? ' 🏷️' : ''}{on ? ' ✓' : ''}</span>
        </button>);
      })}
    </div>
  </div>);
}

/** Plain-language trip details for each kind of deal */
function Details({ d }) {
  const m = d.meta || {};
  const cur = d.currency || 'CAD';
  const basis = { route: 'other dates on this route', 'city-stars': 'similar hotels in this city', city: 'hotels in this city', tickets: 'the average ticket for this event', history: 'what Esplora has seen' }[d.save_basis] || 'usual';
  const normal = d.is_free ? null : d.typical_price && d.price
    ? (d.save_pct >= 3 ? `${money(d.typical_price, cur)} (you save ${money(d.typical_price - d.price, cur)}, based on ${basis})`
      : d.save_pct <= -3 ? `${money(d.typical_price, cur)} (this is ${-d.save_pct}% more than ${basis})` : `About ${money(d.typical_price, cur)}, so this is a normal price`)
    : 'Not enough prices to compare yet';
  let rows = [];
  if (d.category === 'flight' && d.origin) {
    const nights = m.nights ?? (d.starts_at && d.ends_at ? Math.round((new Date(d.ends_at) - new Date(d.starts_at)) / 864e5) : null);
    rows = [
      ['From', d.origin_label], ['To', d.destination_label],
      ['Leave', `${longDate(d.starts_at)}${timeOf(d.starts_at) ? ` · ${timeOf(d.starts_at)}` : ''}`],
      ['Return', m.one_way ? 'One-way ticket' : d.ends_at ? `${longDate(d.ends_at)}${nights ? ` (${nights} nights)` : ''}` : ''],
      ['Airline', m.airline_name || ''], ['Stops', m.stops === 0 ? 'Nonstop' : m.stops != null ? `${m.stops} stop${m.stops > 1 ? 's' : ''}` : ''],
      ['Flight time', m.duration_min ? `${Math.floor(m.duration_min / 60)}h ${m.duration_min % 60}m` : ''],
      ['Price shown', `Per person, ${m.one_way ? 'one way' : 'round trip'}, in ${cur}, taxes included`],
      ['Your group', d.group_total ? `About ${money(d.group_total, cur)} for ${d.party.adults} adult${d.party.adults > 1 ? 's' : ''}${d.party.children.length ? ` + ${d.party.children.length} child${d.party.children.length > 1 ? 'ren' : ''}` : ''} (estimate)` : ''],
      ['Normally', normal], ['Price checked', agoText(d.last_seen)],
    ];
  } else if (d.category === 'hotel') {
    const nights = m.nights || (d.starts_at && d.ends_at ? Math.round((new Date(d.ends_at) - new Date(d.starts_at)) / 864e5) : null);
    rows = [
      ['Hotel', d.title], ['Rating', m.stars ? `${'★'.repeat(Math.round(m.stars))} ${m.stars}-star` : ''], ['Where', [m.address, d.city].filter(Boolean).join(', ')],
      ['Check in', longDate(d.starts_at)], ['Check out', longDate(d.ends_at)],
      ['Price is for', `${nights || '?'} night${nights === 1 ? '' : 's'}, ${m.guests || 2} adult${(m.guests || 2) > 1 ? 's' : ''}${m.children ? ` + ${m.children} child${m.children > 1 ? 'ren' : ''}` : ''}, total in ${cur}`],
      ['Your group', d.party_match === false ? `This price is for a different group. Esplora is re-checking for ${d.party.adults} adult${d.party.adults > 1 ? 's' : ''}${d.party.children.length ? ` + ${d.party.children.length} child${d.party.children.length > 1 ? 'ren' : ''}` : ''}; “Check price” opens Booking.com with your group filled in.` : ''],
      ['Per night', nights && d.price ? money(d.price / nights, cur) : ''], ['Meals', m.board || ''],
      ['Cancellation', m.refundable === true ? 'Free cancellation' : m.refundable === false ? 'Non-refundable' : ''],
      ['Normally', normal], ['Price checked', agoText(d.last_seen)],
    ];
  } else if (d.category === 'event' || d.is_free) {
    const when = m.local_time || d.starts_at;
    rows = [
      ['What', m.kind ? m.kind.replace(/^\w/, (c) => c.toUpperCase()) : ''], ['When', when ? `${longDate(when)}${timeOf(when) ? ` · ${timeOf(when)}` : ''}` : ''],
      ['Venue', m.venue || ''], ['Where', [m.address, d.city].filter(Boolean).join(', ') || d.city],
      ['Tickets', d.is_free ? 'Free' : d.price != null ? `From ${money(d.price, cur)} each${m.price_max ? ` (up to ${money(m.price_max, cur)})` : ''}` : `${priceNote(d)}. Check the ticket site for the latest.`],
      ['Your group', d.group_total ? `About ${money(d.group_total, cur)} for ${d.party.adults + d.party.children.length} tickets` : ''],
      ['On sale', m.onsale_at && new Date(m.onsale_at) > new Date() ? `${longDate(m.onsale_at)}${timeOf(m.onsale_at) ? ` · ${timeOf(m.onsale_at)}` : ''}` : ''],
      ['Presale', m.presale_at && new Date(m.presale_at) > new Date() ? longDate(m.presale_at) : ''],
      ['Tickets left', m.listings != null ? `${m.listings} listings` : ''], ['Normally', d.price != null ? normal : ''], ['Checked', agoText(d.last_seen)],
    ];
  } else {
    rows = [['When', d.starts_at ? `${longDate(d.starts_at)}${d.ends_at ? ` → ${longDate(d.ends_at)}` : ''}` : ''], ['Where', d.city],
      ['Normally', d.price != null ? normal : ''], ['Found', agoText(d.first_seen)]];
  }
  return (<div className="card" style={{ padding: '4px 14px', margin: '12px 0' }}>
    {rows.map(([k, v]) => <KV key={k} k={k} v={v} />)}
    <KV k="Source" v={d.source === 'community' ? `Posted by ${d.posted_by_user?.name || 'a member'}` : { travelpayouts: 'Aviasales', liteapi: 'Hotel rates (Nuitée)', seatgeek: 'SeatGeek', ticketmaster: 'Ticketmaster', rss: 'Deal blog', demo: 'Sample data' }[d.source] || d.source} />
  </div>);
}

export default function DealSheet({ id, onClose }) {
  const toast = useToast();
  const [d, setD] = useState(null); const [share, setShare] = useState(false);
  const [targets, setTargets] = useState(null); const [note, setNote] = useState('');

  const [cur, setCur] = useState(id);
  useEffect(() => { setCur(id); }, [id]);
  useEffect(() => { setShare(false); if (cur) get(`/deals/${cur}`).then(setD).catch((e) => { toast(e.message); onClose(); }); else setD(null); }, [cur]); // eslint-disable-line
  useEffect(() => { if (share && !targets) Promise.all([get('/friends'), get('/groups')]).then(([f, g]) => setTargets({ friends: f.friends, groups: g.filter((x) => x.my_status === 'member') })); }, [share, targets]);

  const [watch, setWatch] = useState(null);
  useEffect(() => { setWatch(null); if (cur) get(`/watches/deal/${cur}`).then(setWatch).catch(() => {}); }, [cur]);
  if (!id) return null;
  const toggleWatch = async () => {
    try {
      if (watch) { await del(`/watches/${watch.id}`); setWatch(null); toast('Alert removed'); }
      else { setWatch(await post(`/watches/deal/${d.id}`)); toast('🔔 We’ll ping you if the price drops'); }
    } catch (e) { toast(e.message); }
  };
  const save = async () => { const r = d.saved ? await del(`/deals/${d.id}/save`) : await post(`/deals/${d.id}/save`); setD({ ...d, saved: r.saved }); toast(r.saved ? 'Saved' : 'Removed'); };
  const claim = async () => { await post(`/deals/${d.id}/claim`, { body: note }); toast('Nice! Shared with your friends 🎉'); setD({ ...d, claimed_count: d.claimed_count + 1 }); };
  const send = async (body) => { try { await post(`/deals/${d.id}/share`, { ...body, body: note }); toast('Shared ✓'); setShare(false); setNote(''); } catch (e) { toast(e.message); } };
  const nativeShare = () => navigator.share?.({ title: d.title, text: `${d.title} — ${d.is_free ? 'FREE' : money(d.price, d.currency)} on Esplora`, url: d.url || location.origin });

  return (<Sheet open onClose={onClose}>
    {!d ? <div className="skel" style={{ margin: 0, height: 220 }} /> : !share ? (<>
      {d.image && <div style={{ height: 170, borderRadius: 18, background: `center/cover url(${d.image})`, marginBottom: 14 }} />}
      <div className="muted" style={{ fontWeight: 600 }}>{catIcon(d.is_free ? 'free' : d.category)} {d.category.toUpperCase()} {d.is_sample && '· SAMPLE DATA'}</div>
      <h2>{d.title}</h2>
      <p className="muted" style={{ margin: '2px 0 12px' }}>{d.category === 'flight' && d.origin ? `${d.origin_city} (${d.origin}) to ${d.destination_city} (${d.destination}) · ${d.subtitle}` : d.subtitle}</p>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 6 }}>
        <PriceTag d={d} big /><SaveBadge d={d} long />
      </div>
      <div style={{ marginBottom: 8 }}><PriceFor d={d} /></div>
      {d.dates?.length > 1 && <Dates d={d} onPick={setCur} />}
      <Details d={d} />
      {!d.is_free && d.price != null && <div className="card" style={{ padding: 14, marginBottom: 12 }}><b style={{ fontSize: 14 }}>Price history</b><Sparkline points={d.history} currency={d.currency} /></div>}
      {d.claimers?.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <div style={{ display: 'flex' }}>{d.claimers.slice(0, 5).map((u, i) => <div key={u.id} style={{ marginLeft: i ? -10 : 0, border: '2px solid var(--bg)', borderRadius: '50%' }}><Avatar user={u} size={28} /></div>)}</div>
        <span className="muted">{d.claimers.map((u) => u.name.split(' ')[0]).slice(0, 2).join(', ')}{d.claimers.length > 2 ? ` +${d.claimers.length - 2}` : ''} grabbed this</span></div>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {d.link && <a className="btn" style={{ gridColumn: '1 / -1' }} href={d.link} target="_blank" rel="noopener">{d.link_label || 'Get this deal'} ↗</a>}
        {d.link_is_search && <div className="muted" style={{ gridColumn: '1/-1', textAlign: 'center', fontSize: 12 }}>
          {d.is_sample ? 'Sample listing: this opens a real search so you can compare.' : 'This source doesn’t give a direct booking link, so this opens a search with the details filled in. Prices may differ slightly.'}</div>}
        <button className="btn ghost" onClick={save}>{d.saved ? '★ Saved' : '☆ Save'}</button>
        <button className="btn ghost" onClick={() => setShare(true)}>↗ Share</button>
        {!d.is_free && d.price != null && <button className={`btn ${watch ? 'ghost' : 'volt'}`} style={{ gridColumn: '1 / -1' }} onClick={toggleWatch}>
          {watch ? '🔔 Alert on: we’ll tell you if it drops (tap to stop)' : `🔔 Alert me if it drops below ${money(d.price, d.currency)}`}</button>}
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

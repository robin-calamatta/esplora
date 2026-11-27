import { useState, useEffect } from 'react';
import { get, post, ago } from '../api.js';
import { Avatar, Empty, Skeleton, useAsync, useRouter } from '../components.jsx';
import { TopBar, useApp } from '../App.jsx';

const ICON = { deal: '🔥', deal_drop: '⬇️', deal_group: '👥', friend_request: '👋', friend_accepted: '🤝', group_invite: '✉️', group_join: '👥', group_share: '📣',
  message: '💬', comment: '💬', like: '♥', ticket: '🎟️', ticket_request: '🙋', ticket_given: '🎉', friend_claimed: '✅', test: '🔔' };

export default function Inbox({ initial }) {
  const [tab, setTab] = useState(initial); const { counts } = useApp();
  return (<>
    <TopBar title="Inbox" />
    <div className="seg">
      <button className={tab === 'alerts' ? 'on' : ''} onClick={() => setTab('alerts')}>Alerts {counts.alerts > 0 && `(${counts.alerts})`}</button>
      <button className={tab === 'messages' ? 'on' : ''} onClick={() => setTab('messages')}>Messages {counts.messages > 0 && `(${counts.messages})`}</button>
    </div>
    {tab === 'alerts' ? <Alerts /> : <Threads />}
  </>);
}

function Alerts() {
  const { live, openDeal, refreshCounts } = useApp(); const { go } = useRouter();
  const { data, loading } = useAsync(() => get('/notifications'), [live]);
  useEffect(() => { if (data?.unread) post('/notifications/read').then(refreshCounts); }, [data]); // eslint-disable-line
  if (loading && !data) return <Skeleton />;
  if (!data.items.length) return <Empty e="🔕">No alerts yet. When prices drop on things you care about, they land here and on your phone.</Empty>;
  return data.items.map((n) => (
    <button key={n.id} className="card person" style={{ width: 'calc(100% - 32px)', textAlign: 'left', borderLeft: n.read_at ? '' : '3px solid var(--brand)' }}
      onClick={() => (n.data?.deal_id ? openDeal(n.data.deal_id) : go(n.url || '/'))}>
      <span style={{ fontSize: 24 }}>{ICON[n.type] || '🔔'}</span>
      <div className="who"><b style={{ fontSize: 14 }}>{n.title}</b><span>{n.body}</span></div>
      <span className="muted">{ago(n.created_at)}</span>
    </button>));
}

function Threads() {
  const { live } = useApp(); const { go } = useRouter();
  const { data, loading } = useAsync(() => get('/messages'), [live]);
  if (loading && !data) return <Skeleton />;
  if (!data.length) return <Empty e="💬">Message friends about deals once they accept your request. Start from the People tab.</Empty>;
  return data.map((t) => (
    <button key={t.user.id} className="card person" style={{ width: 'calc(100% - 32px)', textAlign: 'left' }} onClick={() => go(`/messages/${t.user.id}`)}>
      <Avatar user={t.user} size={44} />
      <div className="who"><b>{t.user.name}</b><span style={{ fontWeight: t.unread ? 700 : 400, color: t.unread ? 'var(--ink)' : undefined }}>{t.last.deal_id ? '🏷️ ' : ''}{t.last.body}</span></div>
      <div style={{ textAlign: 'right' }}><div className="muted">{ago(t.last.created_at)}</div>{t.unread > 0 && <span className="badge">{t.unread}</span>}</div>
    </button>));
}

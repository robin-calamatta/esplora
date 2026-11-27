import { useState } from 'react';
import { get, post, del } from '../api.js';
import { Avatar, Sheet, Skeleton, useAsync, useToast, useRouter, Empty } from '../components.jsx';
import { TopBar, useApp } from '../App.jsx';
import { PostList } from './Feed.jsx';
import { GroupForm } from './People.jsx';

export default function GroupPage({ id }) {
  const { me } = useApp(); const toast = useToast(); const { go } = useRouter();
  const { data: g, loading, reload } = useAsync(() => get(`/groups/${id}`), [id]);
  const [inviting, setInviting] = useState(null); const [editing, setEditing] = useState(false);
  if (loading && !g) return <><TopBar title="Group" back="/groups" /><Skeleton /></>;
  if (!g) return <><TopBar title="Group" back="/groups" /><Empty>Group not found.</Empty></>;
  const owner = g.owner_id === me.user.id;
  const openInvite = async () => { const f = await get('/friends'); setInviting(f.friends.filter((u) => !g.members.some((m) => m.id === u.id))); };
  const invite = async (uid) => { await post(`/groups/${id}/invite`, { user_ids: [uid] }); toast('Invite sent'); setInviting(inviting.filter((u) => u.id !== uid)); reload(); };
  const leave = async () => { if (!confirm(owner ? 'Delete this group for everyone?' : 'Leave this group?')) return; await post(`/groups/${id}/leave`); go('/groups'); };

  return (<>
    <TopBar title={`${g.emoji} ${g.name}`} back="/groups" />
    <div className="card" style={{ margin: '0 16px 12px', padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
        <div style={{ display: 'flex', flex: 1 }}>{g.members.slice(0, 7).map((m, i) => <div key={m.id} style={{ marginLeft: i ? -8 : 0, opacity: m.status === 'invited' ? 0.4 : 1, border: '2px solid var(--card)', borderRadius: '50%' }}><Avatar user={m} size={32} /></div>)}</div>
        <span className="muted">{g.members.filter((m) => m.status === 'member').length} in · {g.members.filter((m) => m.status === 'invited').length} invited</span>
      </div>
      <div className="muted" style={{ marginBottom: 10 }}>
        {g.watch_categories.length || g.watch_keywords.length
          ? <>🔔 Shared alerts: {[...g.watch_categories, ...g.watch_keywords.map((k) => `“${k}”`)].join(', ')}{g.watch_max_price ? ` under $${g.watch_max_price}` : ''}</>
          : 'No shared alerts yet.'}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn sm" onClick={openInvite}>＋ Invite</button>
        {owner && <button className="btn ghost sm" onClick={() => setEditing(true)}>🔔 Alerts</button>}
        <button className="btn ghost sm" onClick={leave}>{owner ? 'Delete' : 'Leave'}</button>
      </div>
    </div>
    <PostList filter="all" groupId={id} />
    <Sheet open={!!inviting} onClose={() => setInviting(null)}>
      <h2>Invite friends</h2>
      {inviting?.length === 0 && <Empty e="🙌">All your friends are already here.</Empty>}
      {inviting?.map((u) => <div key={u.id} className="card person" style={{ margin: '0 0 8px' }}><Avatar user={u} /><div className="who"><b>{u.name}</b><span>@{u.handle}</span></div><button className="btn sm" onClick={() => invite(u.id)}>Invite</button></div>)}
      {owner && g.members.filter((m) => m.id !== me.user.id).length > 0 && <><div className="section-h" style={{ margin: '16px 0 8px' }}><h2 style={{ fontSize: 16 }}>Members</h2></div>
        {g.members.filter((m) => m.id !== me.user.id).map((m) => <div key={m.id} className="card person" style={{ margin: '0 0 8px' }}><Avatar user={m} /><div className="who"><b>{m.name}</b><span>{m.status}</span></div>
          <button className="btn ghost sm" onClick={async () => { await del(`/groups/${id}/members/${m.id}`); reload(); setInviting(null); }}>Remove</button></div>)}</>}
    </Sheet>
    <GroupForm open={editing} group={g} onClose={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />
  </>);
}

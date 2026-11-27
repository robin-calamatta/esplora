import { Router } from 'express';
import { z } from 'zod';
import { db, J } from '../db.js';
import { requireAuth, publicUser } from '../auth.js';
import { notify, emit } from '../notify.js';
import { wrap, parse, bad, areFriends, isMember, friendIds, dealOut } from './helpers.js';

const r = Router();
r.use(requireAuth);
const U = 'u.id, u.handle, u.name, u.avatar_color, u.bio';

// ================= Friends =================
r.get('/users/search', (req, res) => {
  const q = String(req.query.q || '').trim(); if (q.length < 2) return res.json([]);
  const rows = db.prepare(`SELECT ${U} FROM users u WHERE (handle LIKE ? OR name LIKE ? OR email = ?) AND id != ? LIMIT 20`)
    .all(`%${q}%`, `%${q}%`, q, req.user.id);
  const rel = (id) => db.prepare(`SELECT * FROM friendships WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)`).get(req.user.id, id, id, req.user.id);
  res.json(rows.map((u) => { const f = rel(u.id); return { ...u, relation: !f ? 'none' : f.status === 'accepted' ? 'friend' : f.requester_id === req.user.id ? 'outgoing' : 'incoming' }; }));
});

r.get('/friends', (req, res) => {
  const me = req.user.id;
  const friends = db.prepare(`SELECT ${U} FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id=? THEN f.addressee_id ELSE f.requester_id END
    WHERE f.status='accepted' AND (f.requester_id=? OR f.addressee_id=?) ORDER BY u.name`).all(me, me, me);
  const incoming = db.prepare(`SELECT ${U}, f.created_at FROM friendships f JOIN users u ON u.id=f.requester_id WHERE f.addressee_id=? AND f.status='pending'`).all(me);
  const outgoing = db.prepare(`SELECT ${U}, f.created_at FROM friendships f JOIN users u ON u.id=f.addressee_id WHERE f.requester_id=? AND f.status='pending'`).all(me);
  res.json({ friends, incoming, outgoing });
});

r.post('/friends/request', wrap(async (req, res) => {
  const { handle, user_id } = req.body || {};
  const target = user_id ? db.prepare('SELECT * FROM users WHERE id=?').get(user_id) : db.prepare('SELECT * FROM users WHERE handle=? OR email=?').get(handle, handle);
  if (!target) return bad(res, 'No one with that handle', 404);
  if (target.id === req.user.id) return bad(res, "That's you");
  const existing = db.prepare(`SELECT * FROM friendships WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)`).get(req.user.id, target.id, target.id, req.user.id);
  if (existing?.status === 'accepted') return res.json({ status: 'friend' });
  if (existing && existing.requester_id === target.id) { // they already asked you → accept
    db.prepare(`UPDATE friendships SET status='accepted' WHERE id=?`).run(existing.id);
    await notify(target.id, { type: 'friend_accepted', title: `${req.user.name} accepted your friend request`, url: `/friends` });
    return res.json({ status: 'friend' });
  }
  if (!existing) db.prepare('INSERT INTO friendships(requester_id, addressee_id) VALUES(?,?)').run(req.user.id, target.id);
  await notify(target.id, { type: 'friend_request', title: `${req.user.name} (@${req.user.handle}) wants to be friends`, body: 'Accept to share deals and message each other.', url: '/friends' });
  res.json({ status: 'outgoing' });
}));

r.post('/friends/:id/accept', wrap(async (req, res) => {
  const info = db.prepare(`UPDATE friendships SET status='accepted' WHERE requester_id=? AND addressee_id=? AND status='pending'`).run(req.params.id, req.user.id);
  if (!info.changes) return bad(res, 'No pending request', 404);
  await notify(+req.params.id, { type: 'friend_accepted', title: `${req.user.name} accepted your friend request`, body: 'You can message each other now.', url: `/messages/${req.user.id}` });
  res.json({ ok: true });
}));
r.post('/friends/:id/decline', (req, res) => {
  db.prepare(`DELETE FROM friendships WHERE requester_id=? AND addressee_id=? AND status='pending'`).run(req.params.id, req.user.id); res.json({ ok: true });
});
r.delete('/friends/:id', (req, res) => { // remove friend or cancel outgoing request
  db.prepare(`DELETE FROM friendships WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)`).run(req.user.id, req.params.id, req.params.id, req.user.id);
  res.json({ ok: true });
});

r.get('/users/:handle', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE handle=?').get(req.params.handle); if (!u) return bad(res, 'Not found', 404);
  const friend = areFriends(req.user.id, u.id);
  const claims = friend || u.id === req.user.id ? db.prepare(`SELECT d.* FROM posts p JOIN deals d ON d.id=p.deal_id WHERE p.user_id=? AND p.type='claimed' ORDER BY p.id DESC LIMIT 20`).all(u.id) : [];
  res.json({ user: publicUser(u), friend, friend_count: friendIds(u.id).length, claims: claims.map((d) => dealOut(d, req.user.id)) });
});

// ================= Groups =================
r.get('/groups', (req, res) => {
  const rows = db.prepare(`SELECT g.*, m.status my_status, (SELECT COUNT(*) FROM group_members x WHERE x.group_id=g.id AND x.status='member') member_count,
    iu.name invited_by_name FROM group_members m JOIN groups_ g ON g.id=m.group_id LEFT JOIN users iu ON iu.id=m.invited_by WHERE m.user_id=? ORDER BY g.created_at DESC`).all(req.user.id);
  res.json(rows.map(groupOut));
});

const groupOut = (g) => ({ ...g, watch_categories: J.parse(g.watch_categories, []), watch_keywords: J.parse(g.watch_keywords, []) });

r.post('/groups', (req, res) => {
  const b = parse(z.object({ name: z.string().min(1).max(50), emoji: z.string().max(8).optional(),
    watch_categories: z.array(z.string()).optional(), watch_keywords: z.array(z.string()).optional(), watch_max_price: z.number().positive().nullable().optional(),
    invite: z.array(z.number()).optional() }), req.body, res); if (!b) return;
  const info = db.prepare('INSERT INTO groups_(name,emoji,owner_id,watch_categories,watch_keywords,watch_max_price) VALUES(?,?,?,?,?,?)')
    .run(b.name, b.emoji || '✈️', req.user.id, J.str(b.watch_categories || []), J.str(b.watch_keywords || []), b.watch_max_price ?? null);
  const gid = info.lastInsertRowid;
  db.prepare(`INSERT INTO group_members(group_id,user_id,status) VALUES(?,?,'member')`).run(gid, req.user.id);
  invite(gid, b.invite || [], req.user);
  res.json(groupOut(db.prepare('SELECT * FROM groups_ WHERE id=?').get(gid)));
});

function invite(gid, ids, me) {
  const g = db.prepare('SELECT * FROM groups_ WHERE id=?').get(gid);
  let n = 0;
  for (const id of ids) {
    if (!areFriends(me.id, id)) continue;
    const r = db.prepare(`INSERT OR IGNORE INTO group_members(group_id,user_id,status,invited_by) VALUES(?,?,'invited',?)`).run(gid, id, me.id);
    if (r.changes) { n++; notify(id, { type: 'group_invite', title: `${me.name} invited you to ${g.emoji} ${g.name}`, body: 'Join to get shared deal alerts with the group.', url: '/groups', data: { group_id: gid } }); }
  }
  return n;
}

r.get('/groups/:id', (req, res) => {
  const g = db.prepare('SELECT * FROM groups_ WHERE id=?').get(req.params.id);
  const mine = db.prepare('SELECT status FROM group_members WHERE group_id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!g || !mine) return bad(res, 'Group not found', 404);
  const members = db.prepare(`SELECT ${U}, m.status FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY m.status DESC, u.name`).all(g.id);
  res.json({ ...groupOut(g), my_status: mine.status, members });
});

r.patch('/groups/:id', (req, res) => {
  const g = db.prepare('SELECT * FROM groups_ WHERE id=? AND owner_id=?').get(req.params.id, req.user.id); if (!g) return bad(res, 'Only the owner can edit', 403);
  const b = req.body || {};
  db.prepare('UPDATE groups_ SET name=?, emoji=?, watch_categories=?, watch_keywords=?, watch_max_price=? WHERE id=?').run(
    b.name ?? g.name, b.emoji ?? g.emoji, b.watch_categories ? J.str(b.watch_categories) : g.watch_categories,
    b.watch_keywords ? J.str(b.watch_keywords) : g.watch_keywords, b.watch_max_price === undefined ? g.watch_max_price : b.watch_max_price, g.id);
  res.json(groupOut(db.prepare('SELECT * FROM groups_ WHERE id=?').get(g.id)));
});

r.post('/groups/:id/invite', (req, res) => {
  if (!isMember(req.params.id, req.user.id)) return bad(res, 'Not a member', 403);
  res.json({ invited: invite(+req.params.id, req.body?.user_ids || [], req.user) });
});
r.post('/groups/:id/accept', wrap(async (req, res) => {
  const info = db.prepare(`UPDATE group_members SET status='member' WHERE group_id=? AND user_id=? AND status='invited'`).run(req.params.id, req.user.id);
  if (!info.changes) return bad(res, 'No invite', 404);
  const g = db.prepare('SELECT * FROM groups_ WHERE id=?').get(req.params.id);
  for (const m of db.prepare(`SELECT user_id FROM group_members WHERE group_id=? AND status='member' AND user_id!=?`).all(g.id, req.user.id))
    await notify(m.user_id, { type: 'group_join', title: `${req.user.name} joined ${g.emoji} ${g.name}`, url: `/groups/${g.id}` }, { push: false });
  res.json({ ok: true });
}));
r.post('/groups/:id/decline', (req, res) => { db.prepare(`DELETE FROM group_members WHERE group_id=? AND user_id=? AND status='invited'`).run(req.params.id, req.user.id); res.json({ ok: true }); });
r.post('/groups/:id/leave', (req, res) => {
  const g = db.prepare('SELECT * FROM groups_ WHERE id=?').get(req.params.id);
  if (g?.owner_id === req.user.id) db.prepare('DELETE FROM groups_ WHERE id=?').run(g.id); // owner leaving deletes the group
  else db.prepare('DELETE FROM group_members WHERE group_id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});
r.delete('/groups/:id/members/:uid', (req, res) => {
  const g = db.prepare('SELECT * FROM groups_ WHERE id=? AND owner_id=?').get(req.params.id, req.user.id); if (!g) return bad(res, 'Only the owner can remove people', 403);
  db.prepare('DELETE FROM group_members WHERE group_id=? AND user_id=? AND user_id!=?').run(g.id, req.params.uid, req.user.id); res.json({ ok: true });
});

// ================= Direct messages (friends only) =================
r.get('/messages', (req, res) => {
  const me = req.user.id;
  const rows = db.prepare(`SELECT other, MAX(id) last_id FROM (SELECT CASE WHEN from_id=? THEN to_id ELSE from_id END other, id FROM messages WHERE from_id=? OR to_id=?) GROUP BY other ORDER BY last_id DESC`).all(me, me, me);
  res.json(rows.map((t) => {
    const m = db.prepare('SELECT * FROM messages WHERE id=?').get(t.last_id);
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(t.other)), last: m,
      unread: db.prepare('SELECT COUNT(*) c FROM messages WHERE from_id=? AND to_id=? AND read_at IS NULL').get(t.other, me).c,
      can_message: areFriends(me, t.other) };
  }));
});

r.get('/messages/:uid', (req, res) => {
  const me = req.user.id, them = +req.params.uid;
  const other = db.prepare('SELECT * FROM users WHERE id=?').get(them); if (!other) return bad(res, 'Not found', 404);
  db.prepare(`UPDATE messages SET read_at=datetime('now') WHERE from_id=? AND to_id=? AND read_at IS NULL`).run(them, me);
  const msgs = db.prepare(`SELECT * FROM messages WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?) ORDER BY id DESC LIMIT 200`).all(me, them, them, me).reverse();
  res.json({ user: publicUser(other), can_message: areFriends(me, them),
    messages: msgs.map((m) => ({ ...m, deal: m.deal_id ? dealOut(db.prepare('SELECT * FROM deals WHERE id=?').get(m.deal_id), me) : null })) });
});

r.post('/messages/:uid', wrap(async (req, res) => {
  const them = +req.params.uid; const body = String(req.body?.body || '').trim().slice(0, 2000);
  if (!body) return bad(res, 'Empty message');
  if (!areFriends(req.user.id, them)) return bad(res, 'You can message people after they accept your friend request', 403);
  const info = db.prepare('INSERT INTO messages(from_id,to_id,body) VALUES(?,?,?)').run(req.user.id, them, body);
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(info.lastInsertRowid);
  emit(them, 'message', m); emit(req.user.id, 'message', m);
  // push for DMs, but collapse a burst into one notification per thread via tag
  await notify(them, { type: 'message', title: req.user.name, body: body.slice(0, 140), url: `/messages/${req.user.id}`, data: { tag: `dm-${req.user.id}` } });
  res.json(m);
}));

export default r;

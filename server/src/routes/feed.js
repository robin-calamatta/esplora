import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth, publicUser } from '../auth.js';
import { notify, emit } from '../notify.js';
import { wrap, parse, bad, areFriends, friendIds, dealOut } from './helpers.js';

const r = Router();
r.use(requireAuth);

function postOut(p, me) {
  const author = db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
  const deal = p.deal_id ? db.prepare('SELECT * FROM deals WHERE id=?').get(p.deal_id) : null;
  const ticket = p.ticket_id ? ticketOut(db.prepare('SELECT * FROM tickets WHERE id=?').get(p.ticket_id), me) : null;
  const group = p.group_id ? db.prepare('SELECT id,name,emoji FROM groups_ WHERE id=?').get(p.group_id) : null;
  return {
    ...p, author: publicUser(author), deal: dealOut(deal, me), ticket, group,
    likes: db.prepare('SELECT COUNT(*) c FROM likes WHERE post_id=?').get(p.id).c,
    liked: !!db.prepare('SELECT 1 FROM likes WHERE post_id=? AND user_id=?').get(p.id, me),
    comment_count: db.prepare('SELECT COUNT(*) c FROM comments WHERE post_id=?').get(p.id).c,
  };
}

function ticketOut(t, me) {
  if (!t) return null;
  return { ...t, seller: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(t.seller_id)), mine: t.seller_id === me,
    is_friend: areFriends(me, t.seller_id),
    requested: !!db.prepare(`SELECT 1 FROM notifications WHERE user_id=? AND type='ticket_request' AND json_extract(data,'$.ticket_id')=? AND json_extract(data,'$.from')=?`).get(t.seller_id, t.id, me) };
}

// Feed: my posts + friends' posts + public community posts + groups I'm in. filter=all|claimed|tickets|groups
r.get('/feed', (req, res) => {
  const me = req.user.id; const { filter = 'all', before } = req.query;
  const fr = [me, ...friendIds(me)];
  const groups = db.prepare(`SELECT group_id FROM group_members WHERE user_id=? AND status='member'`).all(me).map((g) => g.group_id);
  const ph = (a) => (a.length ? a.map(() => '?').join(',') : 'NULL');
  const where = [`(p.visibility='public' OR (p.visibility='friends' AND p.user_id IN (${ph(fr)})) OR (p.visibility='group' AND p.group_id IN (${ph(groups)})))`];
  const args = [...fr, ...groups];
  if (filter === 'claimed') where.push(`p.type='claimed'`);
  if (filter === 'tickets') where.push(`p.type='ticket'`);
  if (filter === 'groups') where.push(`p.group_id IS NOT NULL`);
  if (before) { where.push('p.id < ?'); args.push(+before); }
  const rows = db.prepare(`SELECT p.* FROM posts p WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT 30`).all(...args);
  res.json(rows.map((p) => postOut(p, me)));
});

r.get('/groups/:id/feed', (req, res) => {
  if (!db.prepare(`SELECT 1 FROM group_members WHERE group_id=? AND user_id=? AND status='member'`).get(req.params.id, req.user.id)) return bad(res, 'Not a member', 403);
  res.json(db.prepare('SELECT * FROM posts WHERE group_id=? ORDER BY id DESC LIMIT 50').all(req.params.id).map((p) => postOut(p, req.user.id)));
});

r.post('/posts', (req, res) => {
  const b = parse(z.object({ body: z.string().min(1).max(1000), visibility: z.enum(['public', 'friends']).optional(), group_id: z.number().optional() }), req.body, res); if (!b) return;
  const info = db.prepare('INSERT INTO posts(user_id,type,body,visibility,group_id) VALUES(?,?,?,?,?)')
    .run(req.user.id, 'text', b.body, b.group_id ? 'group' : b.visibility || 'friends', b.group_id ?? null);
  res.json(postOut(db.prepare('SELECT * FROM posts WHERE id=?').get(info.lastInsertRowid), req.user.id));
});
r.delete('/posts/:id', (req, res) => { db.prepare('DELETE FROM posts WHERE id=? AND user_id=?').run(req.params.id, req.user.id); res.json({ ok: true }); });

r.post('/posts/:id/like', wrap(async (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id); if (!p) return bad(res, 'Not found', 404);
  const had = db.prepare('SELECT 1 FROM likes WHERE post_id=? AND user_id=?').get(p.id, req.user.id);
  if (had) db.prepare('DELETE FROM likes WHERE post_id=? AND user_id=?').run(p.id, req.user.id);
  else {
    db.prepare('INSERT INTO likes(post_id,user_id) VALUES(?,?)').run(p.id, req.user.id);
    if (p.user_id !== req.user.id) await notify(p.user_id, { type: 'like', title: `${req.user.name} liked your post`, url: `/post/${p.id}` }, { push: false });
  }
  res.json({ liked: !had, likes: db.prepare('SELECT COUNT(*) c FROM likes WHERE post_id=?').get(p.id).c });
}));

r.get('/posts/:id/comments', (req, res) => {
  res.json(db.prepare(`SELECT c.*, u.handle, u.name, u.avatar_color FROM comments c JOIN users u ON u.id=c.user_id WHERE post_id=? ORDER BY c.id`).all(req.params.id));
});
r.post('/posts/:id/comments', wrap(async (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id); if (!p) return bad(res, 'Not found', 404);
  const body = String(req.body?.body || '').trim().slice(0, 1000); if (!body) return bad(res, 'Empty comment');
  const info = db.prepare('INSERT INTO comments(post_id,user_id,body) VALUES(?,?,?)').run(p.id, req.user.id, body);
  const c = db.prepare(`SELECT c.*, u.handle, u.name, u.avatar_color FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=?`).get(info.lastInsertRowid);
  const others = new Set(db.prepare('SELECT DISTINCT user_id FROM comments WHERE post_id=?').all(p.id).map((x) => x.user_id)); others.add(p.user_id); others.delete(req.user.id);
  for (const uid of others) await notify(uid, { type: 'comment', title: `${req.user.name} commented`, body: body.slice(0, 120), url: `/post/${p.id}`, data: { tag: `post-${p.id}` } });
  res.json(c);
}));
r.delete('/comments/:id', (req, res) => { db.prepare('DELETE FROM comments WHERE id=? AND user_id=?').run(req.params.id, req.user.id); res.json({ ok: true }); });

// ================= Ticket sharing =================
r.get('/tickets', (req, res) => {
  const { scope = 'all', free } = req.query; const me = req.user.id;
  const where = [`t.status!='claimed'`, `(t.event_date IS NULL OR t.event_date >= date('now'))`]; const args = [];
  if (scope === 'friends') { const f = friendIds(me); where.push(`t.seller_id IN (${f.length ? f.map(() => '?').join(',') : 'NULL'})`); args.push(...f); }
  if (scope === 'mine') { where.splice(0, 1); where.push('t.seller_id=?'); args.push(me); }
  if (free === '1') where.push('t.price=0');
  res.json(db.prepare(`SELECT t.* FROM tickets t WHERE ${where.join(' AND ')} ORDER BY t.event_date IS NULL, t.event_date LIMIT 100`).all(...args).map((t) => ticketOut(t, me)));
});

r.post('/tickets', wrap(async (req, res) => {
  const b = parse(z.object({
    title: z.string().min(2).max(120), venue: z.string().max(100).optional(), city: z.string().max(80).optional(), event_date: z.string().optional(),
    quantity: z.number().int().min(1).max(20).default(1), price: z.number().min(0).default(0), currency: z.string().length(3).optional(),
    reason: z.enum(['cant_attend', 'extra', 'free_giveaway', 'other']).optional(), note: z.string().max(400).optional(),
    visibility: z.enum(['public', 'friends']).optional(),
  }), req.body, res); if (!b) return;
  const p = db.prepare('SELECT city, currency FROM prefs WHERE user_id=?').get(req.user.id);
  const info = db.prepare(`INSERT INTO tickets(seller_id,title,venue,city,event_date,quantity,price,currency,reason,note) VALUES(?,?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, b.title, b.venue || '', b.city || p.city || '', b.event_date || null, b.quantity, b.price, b.currency || p.currency, b.reason || 'cant_attend', b.note || '');
  db.prepare(`INSERT INTO posts(user_id,type,ticket_id,visibility,body) VALUES(?,?,?,?,?)`).run(req.user.id, 'ticket', info.lastInsertRowid, b.visibility || 'friends', b.note || '');
  const label = b.price === 0 ? 'free' : `$${b.price}`;
  for (const f of friendIds(req.user.id))
    await notify(f, { type: 'ticket', title: `🎟️ ${req.user.name} has ${b.quantity} ticket${b.quantity > 1 ? 's' : ''} (${label})`, body: b.title, url: '/tickets' }, { deal: true });
  res.json(ticketOut(db.prepare('SELECT * FROM tickets WHERE id=?').get(info.lastInsertRowid), req.user.id));
}));

// Ask for a ticket → seller gets a notification + DM (if friends); seller chooses who gets it
r.post('/tickets/:id/request', wrap(async (req, res) => {
  const t = db.prepare('SELECT * FROM tickets WHERE id=?').get(req.params.id);
  if (!t || t.status === 'claimed') return bad(res, 'No longer available', 404);
  if (t.seller_id === req.user.id) return bad(res, "That's your listing");
  await notify(t.seller_id, { type: 'ticket_request', title: `${req.user.name} wants your ticket`, body: t.title, url: '/tickets', data: { ticket_id: t.id, from: req.user.id } });
  if (areFriends(req.user.id, t.seller_id)) {
    const m = db.prepare('INSERT INTO messages(from_id,to_id,body) VALUES(?,?,?)').run(req.user.id, t.seller_id, `Hi! I'd love your ticket for “${t.title}”. ${String(req.body?.message || '')}`.trim());
    emit(t.seller_id, 'message', db.prepare('SELECT * FROM messages WHERE id=?').get(m.lastInsertRowid));
  }
  db.prepare(`UPDATE tickets SET status='pending' WHERE id=? AND status='available'`).run(t.id);
  res.json({ ok: true });
}));

r.get('/tickets/:id/requests', (req, res) => {
  const t = db.prepare('SELECT * FROM tickets WHERE id=? AND seller_id=?').get(req.params.id, req.user.id); if (!t) return bad(res, 'Not yours', 403);
  res.json(db.prepare(`SELECT DISTINCT u.id,u.handle,u.name,u.avatar_color FROM notifications n JOIN users u ON u.id=json_extract(n.data,'$.from')
    WHERE n.user_id=? AND n.type='ticket_request' AND json_extract(n.data,'$.ticket_id')=?`).all(req.user.id, t.id));
});

r.post('/tickets/:id/give', wrap(async (req, res) => {
  const t = db.prepare('SELECT * FROM tickets WHERE id=? AND seller_id=?').get(req.params.id, req.user.id); if (!t) return bad(res, 'Not yours', 403);
  db.prepare(`UPDATE tickets SET status='claimed', claimed_by=? WHERE id=?`).run(req.body?.user_id || null, t.id);
  if (req.body?.user_id) await notify(req.body.user_id, { type: 'ticket_given', title: `🎉 ${req.user.name} picked you for the ticket`, body: t.title, url: `/messages/${req.user.id}` });
  res.json({ ok: true });
}));
r.delete('/tickets/:id', (req, res) => { db.prepare('DELETE FROM tickets WHERE id=? AND seller_id=?').run(req.params.id, req.user.id); res.json({ ok: true }); });

export default r;

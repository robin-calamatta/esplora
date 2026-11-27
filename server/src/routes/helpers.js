import { db, J } from '../db.js';

export const areFriends = (a, b) => !!db.prepare(`SELECT 1 FROM friendships WHERE status='accepted' AND
  ((requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?))`).get(a, b, b, a);

export const friendIds = (uid) => db.prepare(`SELECT CASE WHEN requester_id=? THEN addressee_id ELSE requester_id END id
  FROM friendships WHERE status='accepted' AND (requester_id=? OR addressee_id=?)`).all(uid, uid, uid).map((r) => r.id);

export const isMember = (gid, uid) => !!db.prepare(`SELECT 1 FROM group_members WHERE group_id=? AND user_id=? AND status='member'`).get(gid, uid);

export function dealOut(d, uid) {
  if (!d) return null;
  return {
    ...d, audience: J.parse(d.audience, []), genres: J.parse(d.genres, []), tags: J.parse(d.tags, []),
    is_free: !!d.is_free, is_sample: !!d.is_sample,
    claimed_count: db.prepare(`SELECT COUNT(*) c FROM posts WHERE deal_id=? AND type='claimed'`).get(d.id).c,
    saved: uid ? !!db.prepare('SELECT 1 FROM saved_deals WHERE user_id=? AND deal_id=?').get(uid, d.id) : false,
  };
}

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function bad(res, msg, code = 400) { res.status(code).json({ error: msg }); }

export function parse(schema, body, res) {
  const r = schema.safeParse(body ?? {});
  if (!r.success) { bad(res, r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')); return null; }
  return r.data;
}

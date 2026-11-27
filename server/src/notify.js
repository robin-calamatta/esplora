import webpush from 'web-push';
import { config } from './config.js';
import { db, getSetting, setSetting, J } from './db.js';

// ---------- VAPID (auto-generated and persisted if not supplied) ----------
let pub = config.vapidPublic || getSetting('vapid_public');
let priv = config.vapidPrivate || getSetting('vapid_private');
if (!pub || !priv) {
  const k = webpush.generateVAPIDKeys();
  pub = k.publicKey; priv = k.privateKey;
  setSetting('vapid_public', pub); setSetting('vapid_private', priv);
  console.log('[push] Generated VAPID keys and stored them in the database.');
}
webpush.setVapidDetails(config.vapidSubject, pub, priv);
export const vapidPublicKey = pub;

// ---------- Live stream (SSE) for in-app updates ----------
const streams = new Map(); // userId -> Set(res)
export function attachStream(userId, res) {
  if (!streams.has(userId)) streams.set(userId, new Set());
  streams.get(userId).add(res);
  res.on('close', () => streams.get(userId)?.delete(res));
}
export function emit(userId, event, payload) {
  const set = streams.get(userId);
  if (!set) return;
  const line = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) res.write(line);
}
setInterval(() => { for (const set of streams.values()) for (const r of set) r.write(': ping\n\n'); }, 25000).unref();

// ---------- Push ----------
async function sendPush(userId, payload) {
  const subs = db.prepare('SELECT * FROM push_subs WHERE user_id=?').all(userId);
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60 * 12, urgency: payload.urgency || 'normal' },
      );
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM push_subs WHERE id=?').run(s.id);
      else console.warn('[push] failed', e.statusCode, e.body || e.message);
    }
  }));
  return sent;
}

function inQuietHours(userId) {
  const p = db.prepare('SELECT quiet_start, quiet_end FROM prefs WHERE user_id=?').get(userId);
  if (p?.quiet_start == null || p?.quiet_end == null) return false;
  const h = new Date().getHours();
  return p.quiet_start <= p.quiet_end ? h >= p.quiet_start && h < p.quiet_end : h >= p.quiet_start || h < p.quiet_end;
}

/**
 * Create an in-app notification, stream it live, and push it to the phone.
 * opts.push=false keeps it in-app only. opts.deal=true applies the user's hourly deal-push budget.
 */
export async function notify(userId, { type, title, body = '', url = '/', data = {} }, opts = {}) {
  const info = db.prepare('INSERT INTO notifications(user_id,type,title,body,url,data) VALUES(?,?,?,?,?,?)')
    .run(userId, type, title, body, url, J.str(data));
  const row = db.prepare('SELECT * FROM notifications WHERE id=?').get(info.lastInsertRowid);
  emit(userId, 'notification', row);

  if (opts.push === false) return row;
  if (opts.deal) {
    if (inQuietHours(userId)) return row;
    const budget = db.prepare('SELECT push_per_hour FROM prefs WHERE user_id=?').get(userId)?.push_per_hour ?? 4;
    const used = db.prepare(`SELECT COUNT(*) c FROM notifications WHERE user_id=? AND pushed=1 AND type LIKE 'deal%'
      AND created_at > datetime('now','-1 hour')`).get(userId).c;
    if (used >= budget) return row; // still in the in-app inbox, just no buzz
  }
  const n = await sendPush(userId, { title, body, url, tag: data.tag || `${type}-${row.id}`, icon: '/icons/icon-192.png', badge: '/icons/badge-72.png' });
  if (n) db.prepare('UPDATE notifications SET pushed=1 WHERE id=?').run(row.id);
  return row;
}

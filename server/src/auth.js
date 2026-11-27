import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { config } from './config.js';
import { getSetting, setSetting, db } from './db.js';

// Use JWT_SECRET from env; otherwise generate one once and persist it so restarts don't log everyone out.
let secret = config.jwtSecret || getSetting('jwt_secret');
if (!secret) { secret = crypto.randomBytes(48).toString('hex'); setSetting('jwt_secret', secret); }

export const sign = (user) => jwt.sign({ uid: user.id }, secret, { expiresIn: '60d' });

export function verifyToken(token) {
  try { return jwt.verify(token, secret).uid; } catch { return null; }
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
  const uid = token && verifyToken(token);
  if (!uid) return res.status(401).json({ error: 'Not signed in' });
  const user = db.prepare('SELECT id, email, handle, name, avatar_color, bio, has_password, (google_sub IS NOT NULL) AS google FROM users WHERE id=?').get(uid);
  if (!user) return res.status(401).json({ error: 'Account not found' });
  req.user = user;
  next();
}

export const publicUser = (u) => u && ({ id: u.id, handle: u.handle, name: u.name, avatar_color: u.avatar_color, bio: u.bio });

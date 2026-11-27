import { OAuth2Client } from 'google-auth-library';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { config } from './config.js';
import { db } from './db.js';

const client = new OAuth2Client();
const COLORS = ['#ff6b4a', '#2fb5a3', '#6c63ff', '#f5a524', '#e8508f', '#2d9cdb', '#7bc96f'];

/** Verify a Google ID token (signature, audience, expiry, issuer) and return its payload. */
export async function verifyGoogleCredential(credential) {
  if (!config.googleClientId) throw Object.assign(new Error('Google sign-in is not configured'), { status: 400 });
  try {
    const ticket = await client.verifyIdToken({ idToken: credential, audience: config.googleClientId });
    return ticket.getPayload();
  } catch {
    throw Object.assign(new Error('Google sign-in failed, please try again'), { status: 401 });
  }
}

function uniqueHandle(base) {
  let h = (base || 'user').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 14) || 'user';
  if (h.length < 3) h = h.padEnd(3, '0');
  let candidate = h;
  while (db.prepare('SELECT 1 FROM users WHERE handle=?').get(candidate)) candidate = `${h}${Math.floor(Math.random() * 9000 + 1000)}`;
  return candidate;
}

/**
 * Find or create the Esplora account for a verified Google identity.
 * 1) Same Google account seen before → that user.
 * 2) Email already registered (and Google says it's verified) → link Google to that account.
 * 3) Otherwise → new account (no password; they can set one later).
 */
export async function userFromGoogle(p) {
  if (!p?.sub || !p.email) throw Object.assign(new Error('Google did not share an email address'), { status: 400 });
  let user = db.prepare('SELECT * FROM users WHERE google_sub=?').get(p.sub);
  if (user) return { user, created: false };

  const byEmail = db.prepare('SELECT * FROM users WHERE email=?').get(p.email);
  if (byEmail) {
    if (!p.email_verified) throw Object.assign(new Error('Verify your Google email first, or sign in with your password'), { status: 409 });
    db.prepare('UPDATE users SET google_sub=? WHERE id=?').run(p.sub, byEmail.id);
    return { user: { ...byEmail, google_sub: p.sub }, created: false };
  }

  const randomHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 11);
  const info = db.prepare(`INSERT INTO users(email, handle, name, password_hash, avatar_color, google_sub, has_password)
    VALUES(?,?,?,?,?,?,0)`).run(p.email, uniqueHandle(p.email.split('@')[0]), (p.name || p.given_name || p.email.split('@')[0]).slice(0, 60),
    randomHash, COLORS[Math.floor(Math.random() * COLORS.length)], p.sub);
  db.prepare('INSERT INTO prefs(user_id, radius_km, min_discount) VALUES(?, 100, 20)').run(info.lastInsertRowid);
  return { user: db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid), created: true };
}

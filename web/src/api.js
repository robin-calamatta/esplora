const BASE = import.meta.env.VITE_API_URL || '';

export const auth = {
  get token() { return localStorage.getItem('esplora_token'); },
  set(token) { token ? localStorage.setItem('esplora_token', token) : localStorage.removeItem('esplora_token'); },
};

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && auth.token && !path.startsWith('/auth')) { auth.set(null); location.href = '/'; }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const get = (p) => api(p);
export const post = (p, body = {}) => api(p, { method: 'POST', body });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });

/** Live updates (new messages, notifications). Returns a close() fn. */
export function openStream(handlers) {
  if (!auth.token) return () => {};
  const es = new EventSource(`${BASE}/api/stream?token=${encodeURIComponent(auth.token)}`);
  for (const [ev, fn] of Object.entries(handlers)) es.addEventListener(ev, (e) => fn(JSON.parse(e.data)));
  return () => es.close();
}

// ---------- Push ----------
const b64ToBytes = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

export const pushSupport = () => {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return { ok: false, reason: ios && !standalone ? 'ios-install' : 'unsupported' };
  return { ok: true, ios, standalone };
};

export async function enablePush() {
  const reg = await navigator.serviceWorker.ready;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked. Turn them on for this site in your phone settings.');
  const { key } = await get('/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  await post('/push/subscribe', { subscription: sub.toJSON() });
  return true;
}

export async function pushEnabled() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription()) && Notification.permission === 'granted';
}

// ---------- formatting ----------
export const money = (n, cur = 'CAD') => n == null ? '' : new Intl.NumberFormat('en-CA', { style: 'currency', currency: cur, maximumFractionDigits: n < 100 ? 2 : 0 }).format(n).replace(/\.00$/, '');
export const ago = (s) => {
  const d = (Date.now() - new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z')) / 1000;
  if (d < 60) return 'now'; if (d < 3600) return `${Math.floor(d / 60)}m`; if (d < 86400) return `${Math.floor(d / 3600)}h`;
  return `${Math.floor(d / 86400)}d`;
};
export const shortDate = (s) => s ? new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) : '';

export const CATS = [
  { id: 'all', label: 'All', icon: '✨' }, { id: 'flight', label: 'Flights', icon: '✈️' }, { id: 'hotel', label: 'Hotels', icon: '🏨' },
  { id: 'package', label: 'Packages', icon: '🌴' }, { id: 'cruise', label: 'Cruises', icon: '🚢' }, { id: 'event', label: 'Events', icon: '🎟️' },
  { id: 'restaurant', label: 'Food', icon: '🍝' }, { id: 'free', label: 'Free', icon: '🎁' },
];
export const catIcon = (c) => CATS.find((x) => x.id === c)?.icon || '🏷️';
export const GENRES = ['rock', 'pop', 'hip-hop', 'country', 'jazz', 'classical', 'electronic', 'indie', 'metal', 'r&b', 'latin', 'folk', 'comedy', 'theatre', 'hockey', 'basketball', 'soccer', 'family'];

/** One-tap setup: phone location → city/country → server fills airport, currency, radius. */
export function autoLocate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location isn’t available on this device. Search your city instead.'));
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      let city = '', country = '';
      try {
        const j = await (await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${coords.latitude}&longitude=${coords.longitude}&localityLanguage=en`)).json();
        city = j.city || j.locality || ''; country = j.countryCode || '';
      } catch { /* still works without the city name */ }
      try { resolve(await post('/prefs/auto', { lat: coords.latitude, lon: coords.longitude, city, country })); } catch (e) { reject(e); }
    }, () => reject(new Error('Location permission was denied. You can search your city instead.')), { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  });
}

// ---------- places ----------
const regionNames = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
export const countryName = (code) => { try { return regionNames?.of(code) || code; } catch { return code; } };
export const flag = (code) => (code && code.length === 2 ? String.fromCodePoint(...[...code.toUpperCase()].map((c) => 127397 + c.charCodeAt(0))) : '🌍');
/** Turn a location filter into query params. */
export const locParams = (f) => {
  if (!f || f.type === 'anywhere') return '';
  if (f.type === 'near') return '&near=1';
  if (f.type === 'country') return `&country=${encodeURIComponent(f.code)}`;
  if (f.type === 'city') return `&city=${encodeURIComponent(f.city)}${f.country ? `&country=${encodeURIComponent(f.country)}` : ''}`;
  if (f.type === 'place') return `&at=${f.lat},${f.lon},${f.radius_km || 50}`;
  return '';
};
export const locLabel = (f) => !f || f.type === 'anywhere' ? '🌍 Anywhere' : f.type === 'near' ? '📍 Near me'
  : f.type === 'country' ? `${flag(f.code)} ${countryName(f.code)}` : f.type === 'city' ? `${flag(f.country)} ${f.city}` : `📌 ${f.city}`;

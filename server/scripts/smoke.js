#!/usr/bin/env node
// End-to-end check against a running Esplora (local or deployed).
//   node scripts/smoke.js https://esplora.yourdomain.com
// Creates two throwaway accounts, exercises every social feature, then deletes them.
const BASE = (process.argv[2] || process.env.SMOKE_URL || 'http://localhost:8080').replace(/\/$/, '');
const tag = Math.random().toString(36).slice(2, 8);
const results = []; let failed = 0;

async function call(path, { method = 'GET', body, token, expect = 200 } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status !== expect) throw new Error(`${method} ${path} → ${res.status} ${data.error || ''}`);
  return data;
}
async function step(name, fn) {
  try { const note = await fn(); results.push(`✅ ${name}${note ? ` — ${note}` : ''}`); }
  catch (e) { failed++; results.push(`❌ ${name} — ${e.message}`); }
}
const assert = (c, msg) => { if (!c) throw new Error(msg); };

// Wait for one live (SSE) event on a user's stream
function waitForEvent(token, event, timeoutMs = 8000) {
  const ctl = new AbortController();
  return new Promise(async (resolve, reject) => {
    const t = setTimeout(() => { ctl.abort(); reject(new Error(`no "${event}" event within ${timeoutMs / 1000}s (check proxy buffering)`)); }, timeoutMs);
    try {
      const res = await fetch(`${BASE}/api/stream?token=${encodeURIComponent(token)}`, { signal: ctl.signal });
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        if (buf.includes(`event: ${event}`)) { clearTimeout(t); ctl.abort(); return resolve(true); }
      }
    } catch (e) { if (e.name !== 'AbortError') { clearTimeout(t); reject(e); } }
  });
}

const A = { name: 'Smoke Alpha', handle: `smk_a_${tag}`, email: `smk_a_${tag}@example.com`, password: `Smoke-${tag}-pass` };
const B = { name: 'Smoke Bravo', handle: `smk_b_${tag}`, email: `smk_b_${tag}@example.com`, password: `Smoke-${tag}-pass` };
let ta, tb, ua, ub, deal, groupId, postId, ticketId;

console.log(`\nEsplora smoke test → ${BASE}\n`);
await step('Server healthy (DB reachable)', async () => { const h = await call('/healthz'); assert(h.ok, 'not ok'); });
await step('App shell, manifest & service worker served', async () => {
  for (const p of ['/', '/manifest.webmanifest', '/sw.js']) { const r = await fetch(BASE + p); assert(r.ok, `${p} → ${r.status}`); }
  const r = await fetch(BASE + '/'); assert(r.url.startsWith('https://') || BASE.includes('localhost'), 'not served over HTTPS (push + install need HTTPS)');
});
await step('Sign up two accounts', async () => {
  ({ token: ta, user: ua } = await call('/api/auth/register', { method: 'POST', body: A }));
  ({ token: tb, user: ub } = await call('/api/auth/register', { method: 'POST', body: B }));
});
await step('Sign in (email and handle)', async () => {
  await call('/api/auth/login', { method: 'POST', body: { email: A.email, password: A.password } });
  await call('/api/auth/login', { method: 'POST', body: { email: B.handle, password: B.password } });
  await call('/api/auth/login', { method: 'POST', body: { email: A.email, password: 'wrong-password' }, expect: 401 });
});
await step('Save preferences (location, genres, alerts)', async () => {
  const r = await call('/api/prefs', { method: 'PUT', token: ta, body: { city: 'Barrie', country: 'CA', lat: 44.39, lon: -79.69, home_airport: 'YYZ', genres: ['rock'], min_discount: 20 } });
  assert(r.prefs.city === 'Barrie', 'prefs not saved');
});
await step('Find people by handle', async () => { const r = await call(`/api/users/search?q=${B.handle}`, { token: ta }); assert(r.some((u) => u.id === ub.id), 'not found'); });
await step('DMs blocked before friendship', async () => { await call(`/api/messages/${ub.id}`, { method: 'POST', token: ta, body: { body: 'hi' }, expect: 403 }); });
await step('Friend request → accept', async () => {
  await call('/api/friends/request', { method: 'POST', token: ta, body: { handle: B.handle } });
  const f = await call('/api/friends', { token: tb }); assert(f.incoming.some((u) => u.id === ua.id), 'request not received');
  await call(`/api/friends/${ua.id}/accept`, { method: 'POST', token: tb });
  const g = await call('/api/friends', { token: ta }); assert(g.friends.some((u) => u.id === ub.id), 'not friends after accept');
});
await step('Direct message delivered live (SSE)', async () => {
  const live = waitForEvent(tb, 'message');
  await new Promise((r) => setTimeout(r, 600));
  await call(`/api/messages/${ub.id}`, { method: 'POST', token: ta, body: { body: `smoke ${tag}` } });
  await live;
  const t = await call(`/api/messages/${ua.id}`, { token: tb }); assert(t.messages.some((m) => m.body === `smoke ${tag}`), 'message missing');
});
await step('Deals available', async () => {
  const d = await call('/api/deals?limit=5', { token: ta }); deal = d[0];
  return d.length ? `${d.length}+ live listings` : 'none yet (engine may still be on its first run)';
});
await step('Group: create, invite, accept', async () => {
  groupId = (await call('/api/groups', { method: 'POST', token: ta, body: { name: `Smoke ${tag}`, watch_categories: ['flight'], invite: [ub.id] } })).id;
  const gs = await call('/api/groups', { token: tb }); assert(gs.some((g) => g.id === groupId && g.my_status === 'invited'), 'invite missing');
  await call(`/api/groups/${groupId}/accept`, { method: 'POST', token: tb });
  const g = await call(`/api/groups/${groupId}`, { token: ta }); assert(g.members.filter((m) => m.status === 'member').length === 2, 'member count wrong');
});
await step('Share deal to group / save / claim', async () => {
  if (!deal) return 'skipped (no deals yet)';
  await call(`/api/deals/${deal.id}/share`, { method: 'POST', token: ta, body: { to: 'group', group_id: groupId, body: 'smoke' } });
  await call(`/api/deals/${deal.id}/save`, { method: 'POST', token: tb });
  await call(`/api/deals/${deal.id}/claim`, { method: 'POST', token: tb, body: { body: 'smoke claim' } });
  const f = await call(`/api/groups/${groupId}/feed`, { token: tb }); assert(f.length > 0, 'group feed empty');
});
await step('Feed post, like, comment', async () => {
  postId = (await call('/api/posts', { method: 'POST', token: ta, body: { body: `smoke post ${tag}` } })).id;
  const feed = await call('/api/feed', { token: tb }); assert(feed.some((p) => p.id === postId), 'friend cannot see post');
  await call(`/api/posts/${postId}/like`, { method: 'POST', token: tb });
  await call(`/api/posts/${postId}/comments`, { method: 'POST', token: tb, body: { body: 'nice' } });
  const c = await call(`/api/posts/${postId}/comments`, { token: ta }); assert(c.length === 1, 'comment missing');
});
await step('Community deal post', async () => {
  const d = await call('/api/deals', { method: 'POST', token: ta, body: { title: `Smoke free thing ${tag}`, category: 'free', city: 'Barrie' } });
  assert(d.is_free, 'not free');
});
await step('Tickets: share → request → give', async () => {
  ticketId = (await call('/api/tickets', { method: 'POST', token: ta, body: { title: `Smoke show ${tag}`, price: 0, quantity: 2 } })).id;
  await call(`/api/tickets/${ticketId}/request`, { method: 'POST', token: tb });
  const reqs = await call(`/api/tickets/${ticketId}/requests`, { token: ta }); assert(reqs.some((u) => u.id === ub.id), 'request missing');
  await call(`/api/tickets/${ticketId}/give`, { method: 'POST', token: ta, body: { user_id: ub.id } });
});
await step('Notifications created', async () => { const n = await call('/api/notifications', { token: tb }); assert(n.items.length >= 3, `only ${n.items.length}`); return `${n.items.length} for user B`; });
await step('Push ready (VAPID key served)', async () => { const k = await call('/api/push/key', { token: ta }); assert(k.key?.length > 60, 'no key'); });
await step('Background engine running', async () => {
  const s = await call('/api/status', { token: ta });
  const on = s.providers.filter((p) => p.enabled); const bad = on.filter((p) => p.last_error);
  assert(on.length, 'no deal sources enabled');
  if (bad.length) throw new Error(`errors: ${bad.map((p) => `${p.name}: ${p.last_error}`).join('; ')}`);
  return on.map((p) => `${p.name}${p.last_ok ? '' : ' (pending)'}`).join(', ');
});
await step('Remove friend', async () => { await call(`/api/friends/${ub.id}`, { method: 'DELETE', token: ta }); const f = await call('/api/friends', { token: ta }); assert(!f.friends.length, 'still friends'); });
await step('Delete test accounts', async () => {
  await call('/api/me', { method: 'DELETE', token: ta, body: { password: A.password } });
  await call('/api/me', { method: 'DELETE', token: tb, body: { password: B.password } });
  await call('/api/auth/login', { method: 'POST', body: { email: A.email, password: A.password }, expect: 401 });
});

console.log(results.join('\n'));
console.log(failed ? `\n${failed} check(s) failed.\n` : '\nAll checks passed.\n');
process.exit(failed ? 1 : 0);

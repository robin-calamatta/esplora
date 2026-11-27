import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { RouterProvider, ToastProvider } from './components.jsx';
import './styles.css';
import { auth } from './api.js';

// Returning from Google's redirect sign-in: token arrives in the URL fragment (never sent to servers or logs)
const m = location.hash.match(/auth=([^&]+)/);
if (m) { auth.set(decodeURIComponent(m[1])); history.replaceState({}, '', location.pathname + location.search); }

// ---- Automatic updates ----
// The app checks for a new version when opened, when it comes back online or to the foreground, and every 30 minutes.
// A new version installs in the background and the app reloads itself once it's ready.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
      window.addEventListener('online', check);
      setInterval(check, 30 * 60 * 1000);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) w.postMessage('skipWaiting'); });
      });
    } catch (e) { console.warn('SW failed', e); }
  });
  let reloading = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return; // first install: nothing to refresh
    reloading = true;
    try { sessionStorage.setItem('esplora_updated', '1'); } catch {}
    location.reload();
  });
}
window.__ESPLORA_BUILD__ = __APP_BUILD__;

createRoot(document.getElementById('root')).render(
  <RouterProvider><ToastProvider><App /></ToastProvider></RouterProvider>,
);

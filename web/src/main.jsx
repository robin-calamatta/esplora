import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { RouterProvider, ToastProvider } from './components.jsx';
import './styles.css';
import { auth } from './api.js';

// Returning from Google's redirect sign-in: token arrives in the URL fragment (never sent to servers or logs)
const m = location.hash.match(/auth=([^&]+)/);
if (m) { auth.set(decodeURIComponent(m[1])); history.replaceState({}, '', location.pathname + location.search); }

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW failed', e)));
}

createRoot(document.getElementById('root')).render(
  <RouterProvider><ToastProvider><App /></ToastProvider></RouterProvider>,
);

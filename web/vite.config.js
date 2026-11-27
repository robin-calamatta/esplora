import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

// Stamp every build with a unique version so installed apps notice updates
const BUILD = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const stampServiceWorker = () => ({
  name: 'stamp-sw',
  closeBundle() {
    const f = path.resolve('dist/sw.js');
    if (fs.existsSync(f)) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/__BUILD__/g, BUILD));
  },
});

export default defineConfig({
  plugins: [react(), stampServiceWorker()],
  define: { __APP_BUILD__: JSON.stringify(BUILD) },
  server: { proxy: { '/api': { target: 'http://localhost:8080', changeOrigin: true } } },
});

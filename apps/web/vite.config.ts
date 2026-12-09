import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH lets the same build run at the root of a domain or under /repo-name/ on GitHub Pages.
const base = process.env.BASE_PATH ?? '/';

// Never let a SECRET Supabase key be published inside the website (only the publishable one belongs there).
for (const mode of ['production', 'development']) {
  const key = (loadEnv(mode, __dirname, 'VITE_').VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  let role = '';
  try {
    if (key.startsWith('eyJ')) role = (JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString()) as { role?: string }).role ?? '';
  } catch {
    /* not a readable token */
  }
  if (key.startsWith('sb_secret_') || role === 'service_role') {
    throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY holds a SECRET key. Use the publishable (sb_publishable_…) key instead; the secret one must never be in the website.');
  }
}

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(`${process.env.npm_package_version ?? '0.1.0'} · ${(process.env.GITHUB_SHA ?? 'local').slice(0, 7)}`),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/icon.svg'],
      manifest: {
        id: 'stone-table-desk',
        name: 'Stone Table Desk',
        short_name: 'ST Desk',
        description: 'Call-outs, clients, invoices and passwords for Stone Table Tech Solutions',
        theme_color: '#14202a',
        background_color: '#0e161d',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        scope: '.',
        categories: ['business', 'productivity'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
        shortcuts: [
          { name: 'New call-out', short_name: 'Call-out', url: './#/calendar/new' },
          { name: 'Start off-site timer', short_name: 'Timer', url: './#/work/start?kind=offsite' },
          { name: 'Search', short_name: 'Search', url: './#/search' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            // map tiles you have looked at stay available offline
            urlPattern: /^https:\/\/(?:[abc]\.)?tile\.openstreetmap\.org\/.*/,
            handler: 'CacheFirst',
            options: { cacheName: 'map-tiles', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 60 * 24 * 90 } },
          },
          {
            urlPattern: /^https:\/\/server\.arcgisonline\.com\/.*/,
            handler: 'CacheFirst',
            options: { cacheName: 'sat-tiles', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 60 * 24 * 90 } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173, host: true },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2000 },
});

import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/icon-48.webp',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/apple-touch-icon.png',
        'images/your-stats-logo.webp',
      ],
      manifest: {
        name: 'Your Stats — Basketball Stats Manager',
        short_name: 'Your Stats',
        description: 'Basketball Statistics Manager — Offline PWA for team stats tracking',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2}'],
        globIgnores: ['**/images/ys-mark.png', '**/images/your-stats-logo.png'],
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  build: {
    outDir: 'dist',
    target: 'es2020',
  },
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', 'onnxruntime-web'],
  },

  server: {
    proxy: {
      '/api/fibalivestats': {
        target: 'https://fibalivestats.dcd.shared.geniussports.com',
        changeOrigin: true,
        rewrite: (path) => {
          const u = new URL(path, 'http://localhost');
          return u.searchParams.get('path') || '/';
        },
      },
    },
  },
});

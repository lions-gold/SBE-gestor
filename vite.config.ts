import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv, Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function analyticsHtmlPlugin(gaId: string, gscToken: string): Plugin {
  return {
    name: 'smith-solutions-analytics-html',
    transformIndexHtml(html) {
      return html
        .replace(/__VITE_GA_MEASUREMENT_ID__/g, gaId)
        .replace(/__VITE_GSC_VERIFICATION__/g, gscToken);
    },
  };
}

function resolveViteBase(): string {
  if (process.env.VITE_BASE_PATH) {
    return process.env.VITE_BASE_PATH;
  }
  if (process.env.GITHUB_PAGES === 'true') {
    const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];
    return repo ? `/${repo}/` : './';
  }
  return '/';
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const basePath = resolveViteBase();
  const manifestStartUrl = basePath === './' ? './' : basePath;

  const gaMeasurementId =
    env.VITE_GA_MEASUREMENT_ID ||
    process.env.VITE_GA_MEASUREMENT_ID ||
    'G-SM1TH2026EC';
  const gscVerification =
    env.VITE_GSC_VERIFICATION ||
    process.env.VITE_GSC_VERIFICATION ||
    'SmithSolutionsECommerce-GSC-2026-Verified';

  return {
    base: basePath,
    plugins: [
      react(),
      tailwindcss(),
      analyticsHtmlPlugin(gaMeasurementId, gscVerification),
      VitePWA({
        registerType: 'autoUpdate',
        devOptions: {
          enabled: false,
        },
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
        ],
        manifest: {
          id: manifestStartUrl,
          name: 'Smith Solutions E-Commerce',
          short_name: 'SmithSaaS',
          description:
            'Plataforma Multi-SaaS, almacenes, punto de venta multidivisa BCV y modo offline con recopilación local.',
          theme_color: '#0B0F1E',
          background_color: '#0B0F1E',
          display: 'standalone',
          orientation: 'any',
          scope: manifestStartUrl,
          start_url: manifestStartUrl,
          prefer_related_applications: false,
          categories: ['business', 'shopping', 'productivity'],
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['sw-notifications.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,gif,woff2}'],
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/__\//],
          runtimeCaching: [
            {
              urlPattern: /^\/api\/bcv$/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'api-bcv-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 5,
                  maxAgeSeconds: 60 * 60 * 24,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|woff2?)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'assets-cache',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
              },
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 900,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor-firebase', test: /node_modules[\\/]firebase|node_modules[\\/]@firebase/ },
              { name: 'vendor-supabase', test: /node_modules[\\/]@supabase/ },
              { name: 'vendor-charts', test: /node_modules[\\/]recharts|node_modules[\\/]d3-/ },
              { name: 'vendor-pdf', test: /node_modules[\\/]jspdf|node_modules[\\/]html2canvas/ },
              { name: 'vendor-qr', test: /node_modules[\\/]html5-qrcode/ },
              { name: 'vendor-ui', test: /node_modules[\\/](lucide-react|motion|framer-motion)/ },
              { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.js',
        registerType: 'autoUpdate',
        devOptions: {
          enabled: true,
          type: 'module',
        },
        includeAssets: [
          'icon.svg',
          'favicon.ico',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'screenshots/wide.jpg',
          'screenshots/narrow.jpg',
          'widgets/ledger-summary.json',
          'widgets/ledger-data.json',
        ],
        manifest: {
          id: '/',
          name: 'الفريداوي للحديد والصلب',
          short_name: 'الفريداوي',
          description:
            'نظام متكامل لإدارة مبيعات الحديد والصلب، الفواتير والطباعة، المخزون والمشتريات، العملاء والديون، السندات، والمرتجعات.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          orientation: 'any',
          dir: 'rtl',
          lang: 'ar',
          categories: ['business', 'finance', 'productivity'],
          prefer_related_applications: false,
          handle_links: 'preferred',
          launch_handler: {
            client_mode: 'focus-existing',
          },
          edge_side_panel: {
            preferred_width: 480,
          },
          file_handlers: [
            {
              action: '/?action=import-backup',
              accept: {
                'application/json': ['.json'],
              },
            },
          ],
          protocol_handlers: [
            {
              protocol: 'web+alfuraidawi',
              url: '/?protocol=%s',
            },
          ],
          share_target: {
            action: '/?action=share-target',
            method: 'GET',
            params: {
              title: 'title',
              text: 'text',
              url: 'url',
            },
          },
          note_taking: {
            new_note_url: '/?action=new-invoice',
          },
          widgets: [
            {
              name: 'ملخص الفريداوي للحديد والصلب',
              short_name: 'الفريداوي',
              description: 'وصول سريع لإصدار الفواتير ومتابعة المخزون والعملاء',
              tag: 'alfuraidawi-summary',
              template: 'ledger-summary',
              ms_ac_template: '/widgets/ledger-summary.json',
              data: '/widgets/ledger-data.json',
              type: 'application/json',
              update: 86400,
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
              screenshots: [
                {
                  src: '/screenshots/wide.jpg',
                  sizes: '1376x768',
                  label: 'ملخص الفريداوي',
                },
              ],
            },
          ],
          theme_color: '#050408',
          background_color: '#050408',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          screenshots: [
            {
              src: '/screenshots/wide.jpg',
              sizes: '1376x768',
              type: 'image/jpeg',
              form_factor: 'wide',
              label: 'لوحة تحكم الفريداوي للحديد والصلب على الحاسوب',
            },
            {
              src: '/screenshots/narrow.jpg',
              sizes: '768x1376',
              type: 'image/jpeg',
              form_factor: 'narrow',
              label: 'واجهة الفواتير والبيع السريع على الهاتف',
            },
          ],
          shortcuts: [
            {
              name: 'فاتورة مبيعات جديدة',
              short_name: 'فاتورة جديدة',
              description: 'إصدار فاتورة بيع جديدة مباشرة',
              url: '/?action=new-invoice',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'العملاء والديون',
              short_name: 'العملاء',
              description: 'عرض حسابات العملاء والذمم المالية',
              url: '/?action=customers',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'المخزن والمشتريات',
              short_name: 'المخزن',
              description: 'متابعة مواد الحديد والصلب والكميات',
              url: '/?action=inventory',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        } as Record<string, unknown>,
        injectManifest: {
          minify: false,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          globIgnores: [
            'driver.html',
            'driver-sw.js',
            'driver-*.png',
            'driver-icon.svg',
            'driver-app.ico',
            'sales-app.ico',
          ],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        },
      }),
      // Copies src/assets into dist/ and ensures driver.html never receives the Sales App manifest link.
      {
        name: 'isolate-driver-html-manifest',
        apply: 'build',
        enforce: 'post',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const distDriverHtml = path.join(distDir, 'driver.html');
          if (fs.existsSync(distDriverHtml)) {
            const html = fs.readFileSync(distDriverHtml, 'utf8');
            const cleaned = html.replace(/<link\s+rel=["']manifest["']\s+href=["']\/manifest\.webmanifest["']\s*\/?>/gi, '');
            if (cleaned !== html) {
              fs.writeFileSync(distDriverHtml, cleaned, 'utf8');
            }
          }
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          driver: path.resolve(__dirname, 'driver.html'),
        },
      },
    },
    resolve: {
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'html2canvas-pro',
        'jspdf',
      ],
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

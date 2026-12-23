import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const loopbackHostnames = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function hostnameFromHostHeader(hostHeader: string | undefined): string {
  if (!hostHeader) {
    return '';
  }
  if (hostHeader.startsWith('[')) {
    const end = hostHeader.indexOf(']');
    return end === -1 ? hostHeader : hostHeader.slice(0, end + 1);
  }
  return hostHeader.split(':')[0] ?? '';
}

function loopbackOnly(): Plugin {
  const rejectUnknownHost: Plugin['configureServer'] = (server) => {
    server.middlewares.use((req, res, next) => {
      const hostname = hostnameFromHostHeader(req.headers.host);
      if (!loopbackHostnames.has(hostname)) {
        res.statusCode = 403;
        res.end('Loopback only');
        return;
      }
      next();
    });
  };

  return {
    name: 'monvra-loopback-only',
    configureServer: rejectUnknownHost,
    configurePreviewServer: rejectUnknownHost,
  };
}

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// Vite React Refresh injects an inline preamble in development.
// Preview and production keep script-src 'self'.
const developmentContentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' ws://127.0.0.1:5173 ws://localhost:5173",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = {
  'Content-Security-Policy': contentSecurityPolicy,
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const developmentSecurityHeaders = {
  ...securityHeaders,
  'Content-Security-Policy': developmentContentSecurityPolicy,
};

export default defineConfig({
  plugins: [
    loopbackOnly(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'brand/monvra-logo-light.svg',
        'brand/monvra-logo-dark.svg',
      ],
      manifest: {
        name: 'Monvra',
        short_name: 'Monvra',
        description:
          'Personal financial intelligence for deliberate money decisions.',
        theme_color: '#101A18',
        background_color: '#FAF9F4',
        display: 'standalone',
        start_url: '/',
        lang: 'en',
        icons: [
          {
            src: '/brand/monvra-logo-light.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  server: {
    host: true,
    port: 5173,
    headers: developmentSecurityHeaders,
    proxy: {
      '/health': 'http://127.0.0.1:8787',
      '/api': 'http://127.0.0.1:8787',
    },
  },
  preview: {
    host: true,
    port: 4173,
    headers: securityHeaders,
    proxy: {
      '/health': 'http://127.0.0.1:8787',
      '/api': 'http://127.0.0.1:8787',
    },
  },
});

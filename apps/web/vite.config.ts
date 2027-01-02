import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readProductionPackages } from './build/production-packages.ts';
import { resolveSourceInfo } from './src/lib/source-info.ts';
import {
  renderThirdPartyNotices,
  thirdPartyNoticesFile,
} from './src/lib/third-party-notices.ts';

// Covers what the Docker image and the Worker ship: the API, the web app,
// and the workspace packages they depend on.
function thirdPartyNotices(workspace: string): Plugin {
  return {
    name: 'monvra-third-party-notices',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: thirdPartyNoticesFile,
        source: renderThirdPartyNotices(
          readProductionPackages([
            join(workspace, 'apps/api'),
            join(workspace, 'apps/web'),
          ]),
        ),
      });
    },
  };
}

// Returns null when the build has no Git checkout, as in the Docker image.
function readCheckout(
  directory: string,
): { commit: string; modified: boolean } | null {
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: directory,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  try {
    return {
      commit: git('rev-parse', 'HEAD'),
      modified: git('status', '--porcelain') !== '',
    };
  } catch {
    return null;
  }
}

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

function contentSecurityPolicy(
  turnstileEnabled: boolean,
  development: boolean,
) {
  // Source: https://developers.cloudflare.com/turnstile/reference/content-security-policy/
  const turnstileOrigin = 'https://challenges.cloudflare.com';
  const scriptSrc = [
    "'self'",
    ...(development ? ["'unsafe-inline'"] : []),
    ...(turnstileEnabled ? [turnstileOrigin] : []),
  ].join(' ');
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    development
      ? "connect-src 'self' ws://127.0.0.1:5173 ws://localhost:5173"
      : "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(turnstileEnabled ? [`frame-src ${turnstileOrigin}`] : []),
  ].join('; ');
}

export default defineConfig(({ mode }) => {
  const root = new URL('../..', import.meta.url).pathname;
  const env = loadEnv(mode, root, '');
  const turnstileEnabled = Boolean(env.TURNSTILE_SITE_KEY);
  const securityHeaders = {
    'Content-Security-Policy': contentSecurityPolicy(turnstileEnabled, false),
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
  const developmentSecurityHeaders = {
    ...securityHeaders,
    'Content-Security-Policy': contentSecurityPolicy(turnstileEnabled, true),
  };

  return {
    // Lets the gallery tests run beside a development server. Two servers must
    // not share one cache.
    cacheDir: process.env.MONVRA_VITE_CACHE_DIR,
    define: {
      __MONVRA_SOURCE__: JSON.stringify(
        resolveSourceInfo(env, readCheckout(root)),
      ),
    },
    plugins: [
      loopbackOnly(),
      thirdPartyNotices(root),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'brand/monvra-logo-light.svg',
          'brand/monvra-logo-dark.svg',
        ],
        workbox: {
          // Source: https://vite-pwa-org.netlify.app/workbox/generate-sw
          navigateFallbackDenylist: [
            /^\/api(?:\/|$)/,
            /^\/health(?:\/|$)/,
            /^\/third-party-notices\.txt$/,
          ],
          runtimeCaching: [
            {
              urlPattern: /\/api(?:\/|$)/,
              handler: 'NetworkOnly',
              method: 'GET',
            },
            {
              urlPattern: /\/api(?:\/|$)/,
              handler: 'NetworkOnly',
              method: 'POST',
            },
            {
              urlPattern: /\/health(?:\/|$)/,
              handler: 'NetworkOnly',
              method: 'GET',
            },
          ],
        },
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
  };
});

import { existsSync } from 'node:fs';
import { chromium, defineConfig, devices } from '@playwright/test';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const executablePath =
  !existsSync(chromium.executablePath()) && existsSync(chrome)
    ? chrome
    : undefined;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    serviceWorkers: 'block',
    // Colour transitions would let axe measure a button between two states.
    contextOptions: { reducedMotion: 'reduce' },
    headless: true,
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    command:
      'pnpm --filter @monvra/domain build && pnpm --filter @monvra/infra-db build && pnpm --filter @monvra/web exec vite build && cd ../api && exec node --import tsx e2e-server.ts',
    url: 'http://127.0.0.1:4173/health',
    reuseExistingServer: false,
    timeout: 120000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10000 },
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
    },
  ],
});

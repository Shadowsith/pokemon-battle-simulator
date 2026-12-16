import { defineConfig } from '@playwright/test';

/**
 * E2E suite (docs/multiplayer-concept.md, verification section). Serves the
 * dev build with `ng serve`, so the multiplayer page is available
 * (SessionService.available() is true in dev mode), plus the dedicated online
 * server (`server/`, plan online-server.md W4-D) the online specs talk to.
 * Uses the system Chromium instead of a downloaded browser binary.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4200',
    headless: true,
    launchOptions: { executablePath: '/usr/bin/chromium' }
  },
  webServer: [
    {
      command: 'node node_modules/@angular/cli/bin/ng.js serve --configuration development --port 4200',
      url: 'http://localhost:4200',
      reuseExistingServer: true,
      timeout: 240_000
    },
    {
      // The online server (server/package.json `dev`, port per its PORT
      // default 8787); ALLOWED_ORIGINS admits the ng serve origin.
      command: 'ALLOWED_ORIGINS=http://localhost:4200 npm --prefix server run dev',
      url: 'http://localhost:8787/healthz',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000
    }
  ]
});

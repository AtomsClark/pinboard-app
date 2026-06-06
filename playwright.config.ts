import { defineConfig, devices } from '@playwright/test';

/**
 * E2E + visual tests across the device classes pinboard's audience uses.
 *
 * Project list mirrors the real diversity of devices we expect: a modern
 * iPhone (WebKit), an older iPhone SE (small viewport, WebKit), a modern
 * Android (Chromium), an old Android (Chromium at a smaller viewport),
 * and desktop Chrome + Firefox.
 *
 * The dev server is auto-started via `webServer`. Tests assume sample-posts
 * dev fallback (no D1) — that path renders the home feed without auth so
 * we can exercise the public surface without bootstrapping a real user.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false, // shared dev server; avoid stepping on each other
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['html', { open: 'never' }], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:4321',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:4321',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'desktop-firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'iphone-15',
      use: { ...devices['iPhone 15'] },
    },
    {
      name: 'iphone-se',          // small viewport, older device class
      use: { ...devices['iPhone SE'] },
    },
    {
      name: 'pixel-7',
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'galaxy-s9',          // older Android, smaller width
      use: { ...devices['Galaxy S9+'] },
    },
  ],
});

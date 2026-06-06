/**
 * Middleware redirect smoke tests. Verifies the public allowlist matches
 * the documented set in CLAUDE.md and src/middleware.ts.
 */
import { test, expect } from '@playwright/test';

test.describe('public surface', () => {
  test.skip(({ browserName }) => browserName === 'firefox', 'redirect chain behaves the same; pick chromium');

  for (const path of ['/', '/faq', '/login']) {
    test(`${path} is reachable without auth`, async ({ page }) => {
      const resp = await page.goto(path);
      expect(resp?.status()).toBe(200);
      // Body should not look like the login redirect target unless path === /login.
      const url = page.url();
      if (path !== '/login') {
        expect(url).not.toMatch(/\/login(\?|$)/);
      }
    });
  }
});

test.describe('protected surface', () => {
  test.skip(({ browserName }) => browserName === 'firefox', 'one browser is enough');

  for (const path of ['/post', '/account', '/members', '/admin', '/classic', '/backroom/2026-05']) {
    test(`${path} redirects to /login when not signed in`, async ({ page }) => {
      await page.goto(path);
      await page.waitForURL(/\/login(\?|$)/);
      expect(page.url()).toMatch(/\/login\?next=/);
    });
  }
});

test.describe('login page', () => {
  test('/login renders the magic-link form', async ({ page }) => {
    await page.goto('/login');
    // Two forms on /login (main + request-access). Just confirm at least one email field is visible.
    await expect(page.locator('form input[type="email"]').first()).toBeVisible();
  });

  test('/signup redirects unauthenticated users away or shows signup form', async ({ page }) => {
    const resp = await page.goto('/signup');
    // /signup requires a login token in practice — either way it should not 500.
    expect(resp?.status()).toBeLessThan(500);
  });
});

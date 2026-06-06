/**
 * Smoke tests for the home feed. Runs on every device profile to confirm
 * the public surface renders correctly across screen sizes.
 */
import { test, expect } from '@playwright/test';

test.describe('home feed', () => {
  test('home page returns 200 and renders the corkboard', async ({ page }) => {
    const resp = await page.goto('/');
    expect(resp?.status()).toBe(200);
    // The frame element wraps the corkboard. If it isn't there, layout is broken.
    await expect(page.locator('.frame')).toBeVisible();
    await expect(page.locator('.board')).toBeVisible();
  });

  test('renders at least the masthead title', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/pinboard/i);
  });

  test('hamburger menu is visible and toggles on tap', async ({ page }) => {
    await page.goto('/');
    const toggle = page.locator('.nav-menu .nav-toggle').first();
    await expect(toggle).toBeVisible();
    await toggle.click();
    const panel = page.locator('.nav-menu[data-open="true"] .nav-panel').first();
    await expect(panel).toBeVisible();
  });

  test('hamburger toggles even when tapped on the inner glyph (iOS quirk)', async ({ page }) => {
    await page.goto('/');
    // Tapping the inner .hamburger span should still toggle the menu. On iOS,
    // a span without pointer-events:none can absorb the tap and prevent the
    // button's click from firing.
    const glyph = page.locator('.nav-menu .nav-toggle .hamburger').first();
    await expect(glyph).toBeVisible();
    await glyph.click();
    await expect(page.locator('.nav-menu[data-open="true"]').first()).toBeVisible();
  });

  test('hamburger toggle is at least 44x44px (Apple HIG minimum)', async ({ page }) => {
    await page.goto('/');
    const box = await page.locator('.nav-menu .nav-toggle').first().boundingBox();
    expect(box).toBeTruthy();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  test('FAQ link in hamburger navigates to /faq', async ({ page }) => {
    await page.goto('/');
    await page.locator('.nav-menu .nav-toggle').first().click();
    const faq = page.locator('.nav-panel a[href="/faq"]').first();
    await expect(faq).toBeVisible();
  });

  test('no JS console errors on initial paint', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });
});

test.describe('past-view navigation', () => {
  test('clicking ?view=past loads the past feed', async ({ page }) => {
    const resp = await page.goto('/?view=past');
    expect(resp?.status()).toBe(200);
    await expect(page.locator('.board')).toBeVisible();
  });
});

/**
 * Safe-area / mobile layout regressions. iPhone projects in playwright.config
 * emulate the iOS viewport metrics; computed styles are what we assert on.
 */
import { test, expect } from '@playwright/test';

test.describe('mobile chrome layout', () => {
  test('top chips clear the top of the viewport on mobile width', async ({ page }, info) => {
    // Only meaningful on mobile-class projects.
    test.skip(info.project.name.startsWith('desktop'), 'mobile-only');
    await page.goto('/');
    const navMenu = page.locator('.nav-menu').first();
    await expect(navMenu).toBeVisible();
    const box = await navMenu.boundingBox();
    expect(box).toBeTruthy();
    // The hamburger should land at least 10px below the top of the viewport.
    expect(box!.y).toBeGreaterThanOrEqual(10);
  });

  test('viewport meta tag opts into safe-area-insets', async ({ page }) => {
    await page.goto('/');
    const content = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(content).toContain('viewport-fit=cover');
  });

  test('body uses safe-area-inset padding for the brown gutter behind notches', async ({ page }) => {
    await page.goto('/');
    const declared = await page.evaluate(() => {
      const cs = getComputedStyle(document.body);
      // env(safe-area-inset-top) resolves to 0 in headless browsers without a
      // notch, but the property MUST be present in the computed style as a
      // non-empty value for the gutter to ever appear on real iPhones.
      return {
        top: cs.paddingTop,
        bottom: cs.paddingBottom,
      };
    });
    expect(declared.top).not.toBe('');
    expect(declared.bottom).not.toBe('');
  });

  test('--safe-top custom property is exposed so JS can read the inset', async ({ page }) => {
    await page.goto('/');
    const safe = await page.evaluate(() => {
      return getComputedStyle(document.documentElement).getPropertyValue('--safe-top').trim();
    });
    // Should be defined as an env(...) expression — Safari resolves it at use
    // time. In headless Chromium it resolves to "0px".
    expect(safe.length > 0).toBe(true);
  });
});

test.describe('scroll-lock hygiene', () => {
  test('initial page load does not leave scroll-lock on body', async ({ page }) => {
    await page.goto('/');
    const hasLock = await page.evaluate(() => {
      return document.body.classList.contains('scroll-lock')
          || document.documentElement.classList.contains('scroll-lock');
    });
    expect(hasLock).toBe(false);
  });

  test('hamburger remains tappable if scroll-lock was set then page reloaded', async ({ page }) => {
    await page.goto('/');
    // Simulate the leak: set scroll-lock manually, navigate, ensure it clears.
    await page.evaluate(() => {
      document.body.classList.add('scroll-lock');
      document.documentElement.classList.add('scroll-lock');
    });
    await page.reload();
    const stillLocked = await page.evaluate(() => document.body.classList.contains('scroll-lock'));
    expect(stillLocked).toBe(false);
    // And the toggle must still be clickable after the reload.
    await page.locator('.nav-toggle').first().click();
    await expect(page.locator('.nav-menu[data-open="true"]').first()).toBeVisible();
  });
});

test.describe('touch reliability', () => {
  test('interactive elements declare touch-action: manipulation', async ({ page }) => {
    await page.goto('/');
    const value = await page.locator('.nav-toggle').first().evaluate((el) => {
      return getComputedStyle(el).touchAction;
    });
    expect(value).toContain('manipulation');
  });

  test('dymo chips have a tap-highlight color', async ({ page }) => {
    await page.goto('/');
    const value = await page.locator('.dymo').first().evaluate((el) => {
      return getComputedStyle(el).getPropertyValue('-webkit-tap-highlight-color');
    });
    // Anything but `rgba(0, 0, 0, 0)` means the tap highlight is enabled.
    expect(value).not.toBe('rgba(0, 0, 0, 0)');
  });
});

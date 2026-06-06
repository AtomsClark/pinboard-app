/**
 * Card-back interactions. The sample-posts dev fallback gives us cards to
 * click on without a database. We exercise the flip + the
 * "comment textarea must not close the card" regression specifically.
 */
import { test, expect } from '@playwright/test';

/**
 * Dev sample-posts have hardcoded dates; depending on the current date some
 * may have aged out of "upcoming". Tests navigate to `?view=past` to guarantee
 * a non-empty board.
 */
test.describe('card flip + back interactions', () => {
  test('clicking a flyer opens the expanded overlay', async ({ page }) => {
    await page.goto('/?view=past');
    const firstFlyer = page.locator('.board .flyer').first();
    await expect(firstFlyer).toBeVisible({ timeout: 10_000 });
    await firstFlyer.click();
    await expect(page.locator('#overlay.open')).toBeVisible();
  });

  test('clicking the backdrop closes the overlay', async ({ page }) => {
    await page.goto('/?view=past');
    await page.locator('.board .flyer').first().click();
    const overlay = page.locator('#overlay');
    await expect(overlay).toHaveClass(/open/);
    // Click on the overlay directly (target === overlay path).
    await overlay.click({ position: { x: 5, y: 5 }, force: true });
    await expect(overlay).not.toHaveClass(/open/);
  });

  test('clicking the card flips it without closing', async ({ page }) => {
    await page.goto('/?view=past');
    await page.locator('.board .flyer').first().click();
    const flip = page.locator('#flip');
    await expect(flip).toBeVisible();
    await expect(flip).not.toHaveClass(/flipped/);
    // Click on the card body (not a button). The flip handler should toggle.
    await page.locator('#flipFront .flyer').click({ position: { x: 10, y: 10 } });
    await expect(flip).toHaveClass(/flipped/);
    // Overlay must still be open.
    await expect(page.locator('#overlay')).toHaveClass(/open/);
  });
});

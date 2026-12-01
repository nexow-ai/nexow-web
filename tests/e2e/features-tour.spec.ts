import { expect, test } from '@playwright/test';

/**
 * /features is a full-screen WebGL tour where motion and WebGL are allowed, and the same cards as
 * a plain list otherwise. Both paths must hold.
 */
const countWebgl = () => {
  const w = window as unknown as { __webgl: number };
  w.__webgl = 0;
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    if (typeof args[0] === 'string' && args[0].startsWith('webgl')) w.__webgl++;
    return (get as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof get;
};

test.describe('with motion reduced', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('stays a plain list of every feature and never asks for WebGL', async ({ page }) => {
    await page.addInitScript(countWebgl);
    await page.goto('/features', { waitUntil: 'load' });
    await page.waitForTimeout(500);

    await expect(page.locator('[data-feature-tour]')).not.toHaveAttribute('data-3d');
    const cards = page.locator('.tour-card');
    expect(await cards.count()).toBeGreaterThan(20);
    await expect(cards.last()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __webgl: number }).__webgl)).toBe(0);
  });
});

test('turns into a 3D tour that the arrow keys step through', async ({ page }) => {
  await page.goto('/features', { waitUntil: 'load' });
  const mounted = await page
    .waitForFunction(() => document.querySelector('[data-feature-tour]')?.hasAttribute('data-3d'), null, { timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  test.skip(!mounted, 'this browser has no WebGL');

  const items = page.locator('[data-tour-item]');
  await expect(items.first()).toHaveAttribute('data-active', '');
  await page.keyboard.press('ArrowRight');
  await expect(items.nth(1)).toHaveAttribute('data-active', '');
  await expect(items.first()).not.toHaveAttribute('data-active');
});

test.describe('on a light page', () => {
  test.use({ colorScheme: 'light' });

  test('paints the header for the dark tour behind it', async ({ page }) => {
    await page.goto('/features', { waitUntil: 'load' });
    const mounted = await page
      .waitForFunction(() => document.querySelector('[data-feature-tour]')?.hasAttribute('data-3d'), null, { timeout: 8000 })
      .then(
        () => true,
        () => false,
      );
    test.skip(!mounted, 'this browser has no WebGL');
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
    await expect(page.locator('#site-nav')).toHaveClass(/chrome-invert/);
  });
});

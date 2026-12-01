import { expect, test } from '@playwright/test';

/** The home page and the feature tour never scroll sideways, from a small phone to a tablet. */
const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 667, height: 375 },
  { width: 768, height: 1024 },
];

for (const path of ['/', '/features']) {
  for (const viewport of VIEWPORTS) {
    test(`${path} fits ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(path, { waitUntil: 'load' });
      await page.waitForTimeout(500);
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll).toBeLessThanOrEqual(client);
    });
  }
}

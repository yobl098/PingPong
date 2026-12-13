const { test, expect } = require('@playwright/test');
const { openApp } = require('./helpers');

test('shows title and version pill', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('h1')).toContainText('PingPong');
  await expect(page.locator('.version-pill')).toHaveText(/^v1\.0 · \d{2}\/\d{2}\/\d{4}$/);
  await expect(page.locator('.credit')).toHaveText('Développé par Younes Bouchta');
});

test('Firebase SDK loads from the local CDN mapping and connects to emulators', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openApp(page);
  await page.waitForFunction(() => window.PP && window.PP.data && window.PP.data.db);
  expect(await page.evaluate(() => window.PP.data.auth.config.emulator.url)).toBe('http://127.0.0.1:9099/');
  expect(errors).toEqual([]);
});

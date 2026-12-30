import { readFile } from 'node:fs/promises';
import { test as base, expect } from '@playwright/test';

export { expect };
export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-12-28T12:00:00Z'));
    await page.addInitScript(() => {
      let seed = 41;
      Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== baseURL) {
        errors.push('Неожиданный внешний запрос ' + url.origin);
        return route.abort();
      }
      if (!url.search && /^\/src\/demo\/covers\/\d+\.svg$/.test(url.pathname)) {
        return route.fulfill({ path: url.pathname.slice(1) });
      }
      return route.continue();
    });
    await use(page);
    expect(errors).toEqual([]);
  },
});

export async function restore(page, name) {
  await page.goto('/');
  await page.locator('#collection-backup').setInputFiles('e2e/fixtures/' + name + '.json');
  await page.locator('[data-action="import-backup-copy"]').click();
}

export async function download(page, button) {
  const pending = page.waitForEvent('download');
  await button.click();
  const file = await pending;
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

export async function demo(page) {
  await page.locator('[data-action="load-demo"]').click();
  await expect(page.locator('[data-anime]')).toHaveCount(9);
  await page.locator('[data-action="start-comparison"]').click();
  await expect(page.locator('[data-comparison-left]')).toBeVisible();
}

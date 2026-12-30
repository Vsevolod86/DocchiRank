import { test, expect } from './app.mjs';

test.use({ baseURL: 'http://127.0.0.1:5187' });

test('карта компонентов открывает отдельную коллекцию при каждом запуске', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('docchirank.theme', 'dark'));
  await page.goto('/dev/components.html');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const host = page.locator('.catalog-app');
  for (let n = 0; n < 2; n++) {
    await page.locator('#open-application-sample').click();
    await expect(host.locator('[data-action=resume-selection]')).toBeDisabled();
    await host.locator('[data-action=load-demo]').click();
    await expect(host.locator('[data-anime]')).toHaveCount(9);
    await host.locator('[data-action=start-comparison]').first().click();
    const left = host.locator('[data-action=answer][data-answer=left]');
    await expect(left).toBeVisible();
    for (let i = 0; i < 80 && (await left.count()); i++) await page.keyboard.press('ArrowLeft');
    await host.locator('nav [data-screen=share]').click();
    await expect(host.locator('.collage-preview canvas')).toBeVisible();
    await expect(page.locator('style[data-share-styles]')).toHaveCount(1);
    await page.locator('.catalog-app-toolbar button').click();
    await expect(host).toHaveCount(0);
  }
  expect(await page.evaluate(() => indexedDB.databases())).toHaveLength(0);
  await page.getByRole('link', { name: 'Вернуться в приложение' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('#profile-input')).toBeVisible();
});

test('страницы ручной проверки запускаются на обезличенной копии', async ({ page }) => {
  await page.goto('/dev/checks/collage-local.html');
  await expect(page.getByText('Hidden:', { exact: true })).toBeVisible();
  await page.goto('/dev/checks/ranking-layout.html');
  await expect(page.locator('iframe')).toHaveCount(0, { timeout: 25000 });
  const rows = JSON.parse(await page.locator('body').innerText()).map(JSON.parse);
  expect(rows.map((row) => row[0]).sort((a, b) => a - b)).toEqual([320, 375, 900, 1024, 1440]);
  for (const row of rows) {
    expect(row[6]).toBe('Fullmetal Alchemist: Brotherhood');
    expect(row.slice(7, 10)).toEqual([0, 9, 9]);
  }
});

test('предпросмотр без параметров включает файл коллажа в отчёт', async ({ page }) => {
  await page.goto('/dev/checks/ranking-preview.html');
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const report = document.body.innerText;
          if (!report.startsWith('REPORT') || !report.endsWith('ENDREPORT')) return null;
          const [[, , image]] = JSON.parse(report.slice('REPORT'.length, -'ENDREPORT'.length));
          return image.slice(0, 32);
        }),
      { timeout: 15000 },
    )
    .toMatch(/^data:image\/(jpeg|png);base64,/);
});

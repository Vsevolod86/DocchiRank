import { test, expect, demo, restore, download } from './app.mjs';

test('демо без сети до результата, запасной PNG и повторное открытие редактора', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('#profile-input')).toBeVisible();
  await context.setOffline(true);
  await demo(page);
  const left = page.locator('[data-action="answer"][data-answer="left"]');
  for (let n = 0; n < 80 && (await left.count()); n++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.result-table')).toBeVisible();
  await page.locator('nav [data-screen=share]').click();
  await expect(page.locator('.demo-collage canvas')).toBeVisible();
  const { bytes } = await download(page, page.locator('#demo-preview button:enabled'));
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  await context.setOffline(false);
  await page.locator('.demo-collage [data-screen=share]').click();
  await expect(page.locator('.collage-preview canvas')).toBeVisible();
});

test('продолжение сравнения, история и отмена ответа', async ({ page }) => {
  await restore(page, 'comparison');
  const left = page.locator('[data-comparison-left]');
  await expect(left).toHaveAttribute('data-comparison-left', '20583');
  await expect(page.locator('[data-comparison-right]')).toHaveAttribute('data-comparison-right', '2001');
  await page.locator('[data-panel-group="history"]').click();
  await expect(page.locator('.history-row')).toHaveCount(4);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.history-row')).toHaveCount(5);
  await page.keyboard.press('Control+z');
  await expect(left).toHaveAttribute('data-comparison-left', '20583');
  await expect(page.locator('.history-row')).toHaveCount(4);
});

test('перенос оценки с клавиатуры сохраняется после перезагрузки', async ({ page }) => {
  await restore(page, 'result');
  await expect(page.locator('[data-ordered-id]')).toHaveCount(9);
  const grip = page.locator('[data-rating-divider="9"]');
  const start = Number(await grip.getAttribute('data-rating-position'));
  const next = start === 0 ? 1 : start - 1;
  await grip.press(start === 0 ? 'ArrowDown' : 'ArrowUp');
  await expect(grip).toHaveAttribute('data-rating-position', String(next));
  await page.reload();
  await page.locator('[data-action="resume-selection"]').click();
  await expect(grip).toHaveAttribute('data-rating-position', String(next));
});

test('конфликт оценок можно отложить и разрешить позже', async ({ page }) => {
  await restore(page, 'conflict');
  const dialog = page.locator('.rating-reevaluation-dialog[open]');
  await expect(dialog.locator('li')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.locator('[data-action="open-rating-reevaluation"]').click();
  await dialog.locator('[data-action="reevaluate-ratings"]').click();
  await expect(page.locator('[data-rating-divider="9"]')).toBeEnabled();
});

test.describe('Сенсорный экран', () => {
  test.use({ hasTouch: true });
  for (const width of [320, 360, 900]) {
    test('мобильные окна и смена ширины ' + width, async ({ page }) => {
      await page.setViewportSize({ width, height: 960 });
      await restore(page, 'manga');
      await page.locator('#first-selection-notice[open] button').click();
      await expect(page.locator('.cover-placeholder').first()).toBeVisible();
      await page.locator('[data-action="open-settings"]').tap();
      await page.locator('[data-panel-group="kind"]').click();
      await expect(page.locator('#panel-kind-options')).toBeVisible();
      await page.keyboard.press('Escape');
      await restore(page, 'result');
      await page.locator('[data-action="open-rating-distribution"]').tap();
      const dialog = page.locator('#mobile-distribution-dialog[open]');
      await expect(dialog).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await page.locator('[data-action="open-rating-distribution"]').tap();
      await expect(dialog).toBeVisible();
      await page.setViewportSize({ width: 901, height: 960 });
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('[data-action="open-rating-distribution"]')).toBeHidden();
      await expect(page.locator('.result-table')).toBeVisible();
    });
  }
});
test('JSON Shikimori с местами и без них сохраняет исходный отзыв', async ({ page }) => {
  const entry = {
    target_id: 5114,
    target_type: 'Anime',
    target_title: 'Test',
    score: 4,
    status: 'completed',
    rewatches: 1,
    episodes: 12,
    text: 'Мой отзыв',
  };
  await page.route('https://shikimori.io/**', (route) => {
    expect(route.request().method()).toBe('GET');
    const json = route.request().url().includes('list_export')
      ? [entry]
      : { id: 1, nickname: 'RankSample', url: 'https://shikimori.io/RankSample' };
    return route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await restore(page, 'result');
  await page.locator('[data-action="export-shikimori-json"]').first().click();
  const submit = page.locator('button[form="shikimori-export-file-form"]');
  const read = async () => JSON.parse((await download(page, submit)).bytes.toString());
  const ranked = await read();
  expect(ranked).toHaveLength(9);
  expect(ranked[0].text).toContain('DocchiRank: ');
  await page.locator('#export-ranks-label').click();
  const plain = await read();
  expect(plain).toHaveLength(9);
  expect(plain[0].text).toBe(entry.text);
});

test('скачивание PNG и JPG, размеры соответствуют выбору', async ({ page }) => {
  await restore(page, 'result');
  await page.locator('nav [data-screen=share]').click();
  await expect(page.locator('.collage-preview canvas')).toBeVisible();
  if (!(await page.locator('.collage-download').evaluate((node) => node.open)))
    await page.locator('.collage-download summary').click();
  await page.locator('[name=export-scale]').selectOption('1');
  for (const ext of ['png', 'jpg']) {
    await page.locator('[name=export-format][value=' + ext + ']').check();
    const { name, bytes } = await download(page, page.locator('.collage-actions .primary'));
    expect(name).toBe('DocchiRank-top.' + ext);
    expect(bytes.subarray(0, 2).toString('hex')).toBe(ext === 'png' ? '8950' : 'ffd8');
    const dimensions = await page.evaluate(
      async (data) => {
        const image = await createImageBitmap(await (await fetch(data)).blob());
        return image.width + ' × ' + image.height + ' px';
      },
      'data:image/' + (ext === 'png' ? 'png' : 'jpeg') + ';base64,' + bytes.toString('base64'),
    );
    await expect(page.locator('[name=export-scale] option:checked')).toHaveText(dimensions);
  }
});

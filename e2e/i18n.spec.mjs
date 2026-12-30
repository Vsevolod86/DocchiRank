import { test, expect, demo, download, restore } from './app.mjs';

test('после попытки импорта без сети повторно проверяет профиль без перезагрузки', async ({ page, context }) => {
  await page.route('https://shikimori.io/**', (route) =>
    route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' } }),
  );
  await page.goto('/');
  await page.locator('#profile-input').fill('missing');
  const submit = page.locator('#profile-form button[type=submit]');
  await context.setOffline(true);
  await submit.click();
  await expect(page.locator('#profile-form [role=alert]')).toBeVisible();
  await page.locator('[data-locale]').selectOption('en');
  await expect(page.locator('#profile-form [role=alert]')).toContainText('Could not connect to Shikimori');
  await context.setOffline(false);
  await submit.click();
  await expect(page.locator('.profile-not-found-dialog')).toContainText('Profile not found');
});

test('после восстановления сети открывает экспорт и убирает предупреждение', async ({ page, context }) => {
  await page.route('https://shikimori.io/**', (route) => route.abort());
  await restore(page, 'result');
  const open = page.locator('[data-action="export-shikimori-json"]').first();
  await context.setOffline(true);
  await open.click();
  const warning = page.locator('.screen-content [role=alert]');
  await expect(warning).toHaveText('Нет подключения к сети');
  await context.setOffline(false);
  await open.click();
  await expect(page.locator('.shikimori-export-dialog')).toBeVisible();
  await expect(warning).toHaveCount(0);
});

for (const language of ['ru', 'en']) {
  test('демо, смена языка и скачивание коллажа ' + language, async ({ page }) => {
    await page.goto('/');
    const picker = page.locator('[data-locale]');
    await expect(picker).toHaveValue('ru');
    await page.locator('#profile-input').fill('A&B "<test>"');
    await picker.selectOption('en');
    await expect(page.locator('#profile-input')).toHaveValue('A&B "<test>"');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.reload();
    await expect(picker).toHaveValue('en');
    await picker.selectOption(language);
    await demo(page);
    const other = language === 'ru' ? 'en' : 'ru';
    const pair = () =>
      page
        .locator('[data-comparison-left], [data-comparison-right]')
        .evaluateAll((nodes) => nodes.map((n) => n.dataset.comparisonLeft ?? n.dataset.comparisonRight));
    const first = await pair();
    await page.keyboard.press('ArrowLeft');
    const second = await pair();
    await picker.focus();
    await picker.selectOption(other);
    expect(await pair()).toEqual(second);
    await page.keyboard.press('ArrowRight');
    expect(await pair()).not.toEqual(second);
    await page.keyboard.press('Control+z');
    expect(await pair()).toEqual(second);
    await page.locator('[data-action="undo-comparison"]').click();
    expect(await pair()).toEqual(first);
    await picker.selectOption(language);
    const left = page.locator('[data-action="answer"][data-answer="left"]');
    for (let n = 0; n < 80 && (await left.count()); n++) await left.click();
    await expect(page.locator('.result-table')).toBeVisible();
    const ranks = page.locator('[data-ordered-id]');
    const ids = () => ranks.evaluateAll((nodes) => nodes.map((n) => n.dataset.orderedId));
    const original = await ids();
    await picker.selectOption(other);
    expect(await ids()).toEqual(original);
    await page.locator('nav [data-screen=share]').click();
    const canvas = page.locator('.collage-preview canvas');
    await expect(canvas).toBeVisible();
    await picker.selectOption(language);
    const heading = page.locator('#collage-heading');
    await expect(heading).toHaveValue(language === 'ru' ? 'Мой топ аниме' : 'My top anime');
    await page.locator('.collage-download summary').click();
    await page.locator('[name=export-format][value=png]').check();
    const { bytes } = await download(page, page.locator('.collage-actions .primary'));
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    await test.info().attach('collage-' + language, { body: bytes, contentType: 'image/png' });
    await page.locator('[name=collage-layout]').selectOption('genres');
    const cells = page.locator('.collage-work button');
    await cells.first().click();
    const choice = page.locator('.collage-picker-options button[aria-pressed=false]').first();
    await choice.click();
    const chosen = await cells.evaluateAll((nodes) => nodes.map((node) => node.value));
    const categories = page.locator('[data-share-group=categories-genre]');
    await categories.locator('summary').click();
    const pending = categories.locator('button[data-cell]').first();
    const category = await pending.getAttribute('value');
    await pending.click();
    await picker.selectOption(other);
    await expect(categories.locator('[aria-pressed=true]')).toHaveAttribute('value', category);
    expect(await cells.evaluateAll((nodes) => nodes.map((node) => node.value))).toEqual(chosen);
    await picker.selectOption(language);
    await heading.fill('A & B "<test>"');
    await picker.selectOption(other);
    await expect(heading).toHaveValue('A & B "<test>"');
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(picker).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });
}

test('сохраняет открытое окно, границы оценок и язык после перезапуска', async ({ page }) => {
  await restore(page, 'result');
  const divider = page.locator('[data-rating-divider="9"]');
  const start = Number(await divider.getAttribute('data-rating-position'));
  await divider.press(start === 0 ? 'ArrowDown' : 'ArrowUp');
  const position = await divider.getAttribute('data-rating-position');
  expect(position).not.toBe(String(start));
  await page.setViewportSize({ width: 320, height: 900 });
  await page.locator('[data-action="open-rating-distribution"]').click();
  const dialog = page.locator('#mobile-distribution-dialog[open]');
  await page.locator('[data-locale]').selectOption('en', { force: true });
  await expect(dialog.locator('h2')).toHaveText('Score distribution');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(divider).toHaveAttribute('data-rating-position', position);
  await page.reload();
  await expect(page.locator('[data-locale]')).toHaveValue('en');
  await page.locator('[data-action="resume-selection"]').click();
  await expect(divider).toHaveAttribute('data-rating-position', position);
});

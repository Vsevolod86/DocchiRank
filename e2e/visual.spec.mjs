import { readFileSync } from 'node:fs';
import { test, expect, demo, restore } from './app.mjs';

test.describe('Снимки интерфейса', { tag: '@visual' }, () => {
  // Только для снимков. Файлы шрифта не попадают в сборку приложения.
  const faces = ['latin', 'cyrillic']
    .flatMap((subset) =>
      [400, 500, 600, 700, 800].map((weight) => {
        const data = readFileSync(
          'node_modules/@fontsource/inter/files/inter-' + subset + '-' + weight + '-normal.woff2',
          'base64',
        );
        return (
          '@font-face{font-family:Reference;src:url(data:font/woff2;base64,' +
          data +
          ') format("woff2");font-weight:' +
          weight +
          ';unicode-range:' +
          (subset === 'latin' ? 'U+0000-03FF,U+2000-206F' : 'U+0400-052F') +
          '}'
        );
      }),
    )
    .join('');

  async function fixTypography(page) {
    await page.addStyleTag({ content: faces + ' *{font-family:Reference,sans-serif!important;}' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].filter((image) => image.clientWidth).map((image) => image.decode()));
    });
  }

  test('первая карточка группы равных', async ({ page }) => {
    await page.goto('/');
    await demo(page);
    await page.locator('[data-action="answer"][data-answer=tie]').click();
    const group = page.locator('[data-comparison-carousel]');
    await fixTypography(page);
    await group.locator('[data-carousel-pause]').click();
    await group.hover({ position: { x: 12, y: 12 } });
    await page.mouse.move(0, 0);
    await expect(group.locator('[data-carousel-position]')).toHaveText('1');
    await expect(group.locator('[data-carousel-pause]')).toHaveAttribute('aria-pressed', 'true');
    await expect(group).toHaveScreenshot('carousel.png');
  });

  test('распределение оценок на узком экране', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await restore(page, 'result');
    await page.locator('[data-action="open-rating-distribution"]').click();
    await fixTypography(page);
    await expect(page.locator('#mobile-distribution-dialog')).toHaveScreenshot('distribution.png');
  });
});

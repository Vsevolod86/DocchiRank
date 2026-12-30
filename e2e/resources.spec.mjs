import { appendFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { test, expect, restore } from './app.mjs';

// База этапа 3 в байтах. Сжимаем каждый ответ отдельно, как при передаче по сети.
const baseline = { js: 323471, total: 401765, gzip: 125581 };
function measure(files) {
  let js = 0,
    total = 0,
    gzip = 0;
  for (const [path, bytes] of files) {
    if (path.endsWith('.js')) js += bytes.length;
    total += bytes.length;
    gzip += gzipSync(bytes).length;
  }
  return { js, total, gzip };
}

test('бюджет начальной загрузки и отложенные ресурсы редактора', async ({ page }) => {
  const assets = new Map();
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (/\.(js|css)$/.test(path) && !assets.has(path)) assets.set(path, response);
  });
  async function collect() {
    const responses = [...assets.entries()];
    assets.clear();
    return Promise.all(responses.map(async ([path, response]) => [path, await response.body()]));
  }

  await restore(page, 'result');
  await expect(page.locator('.result-table')).toBeVisible();
  const first = await collect();
  const open = async () => {
    const start = performance.now();
    await page.locator('nav [data-screen=share]').click();
    await expect(page.locator('.collage-preview canvas')).toBeVisible();
    return Math.round(performance.now() - start);
  };
  const time = await open();
  const deferred = await collect();
  await page.locator('nav [data-screen=result]').click();
  await expect(page.locator('.result-table')).toBeVisible();
  const repeat = await open();
  const initial = measure(first);
  const late = measure(deferred);
  const report = [
    '### Ресурсы браузера (байты)',
    '| Загрузка | JS | JS + CSS | gzip |',
    '|---|---:|---:|---:|',
    '| Начальная | ' + initial.js + ' | ' + initial.total + ' | ' + initial.gzip + ' |',
    '| Дополнительно при переходе | ' + late.js + ' | ' + late.total + ' | ' + late.gzip + ' |',
    '',
    'Открытие редактора до появления Canvas — ' + time + ' мс, повторное — ' + repeat + ' мс.',
    '',
  ].join('\n');
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
  expect(initial.js).toBeGreaterThan(0);
  expect(initial.total).toBeGreaterThan(initial.js);
  for (const [key, value] of Object.entries(baseline)) {
    expect(initial[key], key + ' до открытия редактора').toBeLessThanOrEqual(Math.floor(value * 1.1));
  }
  expect(late.js).toBeGreaterThan(0);
  expect([...assets.keys()]).toEqual([]);
});

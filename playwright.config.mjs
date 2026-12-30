import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173';
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.mjs',
  workers: 1,
  forbidOnly: true,
  outputDir: 'tmp/playwright/test-results',
  reporter: [['list'], ['html', { outputFolder: 'tmp/playwright/report', open: 'never' }]],
  updateSnapshots: 'none',
  snapshotPathTemplate: '{testDir}/snapshots/{arg}{ext}',
  expect: { toHaveScreenshot: { animations: 'disabled', maxDiffPixelRatio: 0.005 } },
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { args: ['--font-render-hinting=none'] },
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 1,
    locale: 'ru-RU',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'pnpm preview --port 4173 --strictPort',
      url: baseURL,
      reuseExistingServer: false,
    },
    {
      command: 'pnpm dev --port 5187 --strictPort',
      url: 'http://127.0.0.1:5187/dev/components.html',
      reuseExistingServer: false,
    },
  ],
});

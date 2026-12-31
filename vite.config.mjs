import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  define: {
    'import.meta.env.BUILD_YEAR': Math.max(2027, new Date().getUTCFullYear()),
  },
  // Оба языка остаются доступны без сети, даже если язык ещё не переключали.
  plugins: [
    {
      name: 'compact-locales',
      apply: 'build',
      async load(id) {
        if (!id.endsWith('/src/shared/i18n/dictionaries.ts')) return;
        // Общие ключи и параметры обоих словарей сжимаются вместе.
        const dictionaries = {};
        for (const locale of ['ru', 'en']) {
          const path = new URL(`./src/shared/i18n/locales/${locale}.json`, import.meta.url);
          const file = fileURLToPath(path);
          this.addWatchFile(file);
          dictionaries[locale] = JSON.parse(await readFile(file, 'utf8'));
        }
        const compressed = gzipSync(JSON.stringify(dictionaries), { level: 9 });
        return `export const dictionaries = await new Response(
          new Blob([Uint8Array.from(atob('${compressed.toString('base64')}'), c => c.charCodeAt(0))])
            .stream().pipeThrough(new DecompressionStream('gzip'))
        ).json();`;
      },
    },
  ],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id, { getModuleInfo }) {
          const seen = new Set();
          function initial(file) {
            if (seen.has(file)) return false;
            seen.add(file);
            const info = getModuleInfo(file);
            return info?.isEntry || info?.importers.some(initial);
          }
          if (initial(id)) return 'application';
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});

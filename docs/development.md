# Разработка DocchiRank

## Локальный запуск

Нужны Node.js 24 и pnpm 11.25.0. Выполни команды из корня проекта.

```powershell
pnpm install --frozen-lockfile
pnpm dev --port 4173 --strictPort
```

Открой [DocchiRank](http://127.0.0.1:4173/). Карта компонентов доступна по пути `/components.html` через `pnpm dev`. В ней есть примеры UI-кита и демонстрация приложения с отдельным хранилищем в памяти.

## Настройки

Начальные значения, интервалы и ограничения описаны в комментариях к [файлам настроек](../src/config/).

## Проверка

- **Тесты.** `pnpm test` запускает тесты, `pnpm test:watch` повторяет их при изменениях.
- **Сборка.** `pnpm build` проверяет TypeScript и создаёт `dist/`. `pnpm preview` показывает результат локально.
- **Замеры.** `pnpm benchmark:sorting` заново измеряет текущий движок и обновляет файлы результатов. [Результаты замеров](../tools/sorting-benchmark/results.md) · [Проверенные гипотезы](sorting-hypotheses.md)
- **Прогноз.** Коэффициенты подобраны по 90-му процентилю на синтетических наборах и двух сохранённых рейтингах. Формула учитывает логарифм среднего размера упорядоченной части и число оставшихся вставок. Для малых наборов запас калибруется отдельно. Каждые 25 ответов прогноз уточняется по завершённым вставкам и измеренному темпу.

## Публикация

Сценарий **Check** запускает тесты и сборку в pull request. Для выпуска запусти **Publish to GitHub Pages** вручную из ветки `main`. Он повторит проверки и опубликует `dist/`. При первой публикации выбери **GitHub Actions** в **Settings → Pages → Source**. [Настройка GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-with-a-custom-github-actions-workflow)

## Устройство проекта

- **Интерфейс.** `src/main.ts` подключает адаптеры. Зависимости идут от `app` через `pages` и `widgets` к `features`, `entities` и `shared`. `shared/ui` задаёт базовые компоненты и токены, события обрабатывает приложение.
- **Данные.** `integrations` загружает внешние данные, `storage` хранит коллекции и проверяет резервные копии. [Форматы JSON](json-formats.md)

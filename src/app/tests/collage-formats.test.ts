// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIST_FIXTURE } from './list-fixture';
import { createCollection } from '../../entities/collection/collection';
import { fixedRatingCutoffs, scaleFromCutoffs } from '../../entities/rating/ratings';
import type { ListMetadataSource } from '../../integrations/list-source';
import { ImportError } from '../../integrations/shikimori/api-data';
import { observePosterText } from './canvas';
import { RatingApp } from './rating-app';
let app: RatingApp;
beforeEach(async ({ onTestFinished }) => {
  app = new RatingApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('границы оценок результата', () => {
  it('снимает подсветку формата при первом нажатии даже без смены коллажа', async () => {
    await app.openShare();
    expect(app.root.querySelector('.collage-format-unseen .collage-format')).not.toBeNull();
    app.root
      .querySelector('[name="collage-layout"]')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(app.root.querySelector('.collage-format-unseen')).toBeNull();

    await app.startApp();
    expect(app.root.querySelector('.collage-format-unseen')).toBeNull();
    expect(app.root.querySelector('.rating-center-unseen')).not.toBeNull();
  });

  it('открывает сетку 5 × 2 и переключается на список без оценок из заголовка страницы', async () => {
    const fillText = observePosterText();
    app.rateAll(10);
    await app.openShare('#result-shikimori-export [data-screen="share"]');
    expect(
      app.root.querySelector<HTMLSelectElement>('.collage-page .section-heading [name="collage-layout"]')!.value,
    ).toBe('wide');
    expect(app.root.querySelector('[name="collage-category"], [name="collage-layout"] optgroup')).toBeNull();
    expect(app.root.querySelector('.collage-popularity p')!.textContent).toContain('охвате');
    expect(fillText.mock.calls.filter(([text]) => text === '—')).toHaveLength(4);
    fillText.mockClear();
    app.selectShareLayout('list');
    app.button('[data-action="open-settings"]').click();
    expect(app.root.querySelector('#mobile-settings-dialog[open] [name="collage-layout"]')).toBeNull();
    expect(app.root.querySelector('.collage-list-options [name="collage-title"]')).not.toBeNull();
    expect(app.root.querySelector('[name="collage-score"]')).toBeNull();
    const labels = fillText.mock.calls.map(([text]) => text);
    expect(labels.filter((text) => /^0\d$/.test(text))).toEqual(['01', '02', '03', '04']);
    expect(labels).not.toContain('10');
  });

  it('пересекает популярность и эпоху во всех классических форматах без пересчёта оценок', async () => {
    const collection = app.store.get('ratings')!;
    app.ids.forEach((id, i) => {
      const work = collection.works.find((item) => item.id === id)!;
      work.russian = 'Тайтл ' + i;
      work.genres = [{ id: '1', name: 'Драма' }];
      work.communityScore = i < 2 ? 9 : 6;
      work.completedCount = i === 1 || i === 2 ? 1000 : 200000;
      work.releaseDate = i < 2 ? '2021' : '2022';
    });
    collection.ratings = scaleFromCutoffs(app.groups, fixedRatingCutoffs(app.groups, 8));
    await app.store.set(collection);
    await app.startApp();
    const text = observePosterText();
    await app.openShare();
    const count = () => app.root.querySelector('.collage-filters summary span')!.textContent;
    for (const layout of ['wide', 'list', 'genres', 'tiers']) {
      app.selectShareLayout(layout);
      expect(count()).toBe('4 из 4');
      app.toggleFilter('era', 'old');
      expect(count()).toBe('2 из 4');
      expect(app.root.querySelector('[name="collage-popularity"][value="niche"] + span')!.textContent).toBe('1');
      text.mockClear();
      app.toggleFilter('popularity', 'niche');
      expect(text.mock.calls.map(([label]) => label).filter((label) => /^Тайтл /.test(label))).toEqual(['Тайтл 1']);
      app.toggleFilter('era', 'old');
      app.toggleFilter('era', 'ancient');
      expect(app.root.querySelector('#collage-top button')).toBeNull();
      expect(count()).toBe('0 из 4');
      app.toggleFilter('era', 'ancient');
      app.toggleFilter('era', 'old');
    }
    app.selectShareLayout('wide');
    expect(count()).toBe('1 из 4');
    app.toggleFilter('popularity', 'popular');
    expect(count()).toBe('2 из 4');
    app.selectShareLayout('list');
    app.selectShareLayout('wide');
    expect(count()).toBe('2 из 4');
    app.toggleFilter('popularity', 'niche');
    expect(count()).toBe('1 из 4');
  });

  it('пересекает тип, жанры и темы до отбора обложек и сбрасывает только фильтры формата', async () => {
    const collection = app.store.get('ratings')!;
    collection.works.forEach((work, i) => {
      work.kind = i === 3 ? 'movie' : 'tv';
      work.genres = [
        i >= 4 ? { id: '9', name: 'Вне рейтинга' } : i === 1 ? { id: '2', name: 'Экшен' } : { id: '1', name: 'Драма' },
      ];
      work.themes = i === 0 ? [] : [{ id: '1', name: 'Школа' }];
    });
    await app.store.set(collection);
    await app.startApp();
    observePosterText();
    await app.openShare();
    app.selectShareLayout('tiers');
    const covers = () =>
      [...app.root.querySelectorAll<HTMLButtonElement>('.collage-work button')].map((cell) => cell.value);
    expect(app.root.querySelector('.collage-genre')!.textContent).not.toContain('Вне рейтинга');
    app.toggleFilter('kind', 'tv');
    app.toggleFilter('genre', '1');
    app.toggleFilter('theme', '1');
    expect(covers()).toEqual([app.ids[2]]);
    app.toggleFilter('genre', '2');
    expect(covers()).toEqual(app.ids.slice(1, 3));
    app.button('.collage-genre button').click();
    expect(app.root.querySelectorAll('[name="collage-genre"]:checked')).toHaveLength(0);
    app.button('.collage-genre button').click();
    expect(app.root.querySelectorAll('[name="collage-genre"]:checked')).toHaveLength(2);
    app.selectShareLayout('wide');
    expect(app.root.querySelector('.collage-filters summary span')!.textContent).toBe('4 из 4');
    app.selectShareLayout('tiers');
    expect(covers()).toEqual(app.ids.slice(1, 3));
    app.button('[name="palette"][value="3"]').click();
    app.button('[data-reset-collage-filters]').click();
    expect(covers()).toEqual(app.ids);
    expect(app.root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value).toBe('3');
  });

  it('при раскрытии тем подгружает теги и сохраняет текущие параметры коллажа', async () => {
    const enrich = vi.fn<ListMetadataSource['enrich']>(async (snapshot) => ({
      snapshot: {
        ...snapshot,
        works: snapshot.works.map((work, i) => ({
          ...work,
          genres: [],
          themes: i === 1 ? [{ id: '23', name: 'Школа' }] : [],
        })),
      },
      matched: snapshot.works.length,
      error: null,
    }));
    await app.startApp(enrich);
    observePosterText();
    await app.openShare();
    app.selectShareLayout('tiers');
    app.toggleFilter('kind', 'tv');
    app.root.querySelector<HTMLElement>('.collage-theme > summary')!.click();
    await vi.waitFor(() => expect(app.root.querySelector('[name="collage-theme"][value="23"]')).not.toBeNull());
    expect(enrich).toHaveBeenCalledTimes(1);
    expect(enrich.mock.calls[0]![0].works.map((work) => work.id)).toEqual(app.ids);
    expect(enrich.mock.calls[0]![0].entries.map((entry) => entry.workId)).toEqual(app.ids);
    expect(app.store.get('ratings')!.works).toHaveLength(LIST_FIXTURE.works.length);
    expect(app.root.querySelector('[name="collage-kind"][value="tv"]:checked')).not.toBeNull();
    app.toggleFilter('theme', '23');
    expect(app.button('.collage-work button').value).toBe(app.ids[1]);
    expect(app.root.querySelectorAll('.collage-work')).toHaveLength(1);
  });

  it('позволяет отменить загрузку жанров и показывает ошибку при неудачном повторе', async () => {
    const enrich = vi
      .fn<ListMetadataSource['enrich']>()
      .mockImplementationOnce(
        (snapshot, options) =>
          new Promise((resolve) => {
            options!.signal!.addEventListener('abort', () =>
              resolve({
                snapshot,
                matched: 0,
                error: new ImportError('cancelled', { key: 'cancelled' }),
              }),
            );
          }),
      )
      .mockRejectedValueOnce(new Error('Нет сети'));
    await app.startApp(enrich);
    observePosterText();
    await app.openShare();
    const open = () => app.root.querySelector<HTMLElement>('.collage-genre > summary')!.click();
    open();
    expect(app.button('[data-screen="result"]').disabled).toBe(true);
    app.button('.collage-filters [data-action="cancel-import"]').click();
    await vi.waitFor(() => expect(app.button('[data-screen="result"]').disabled).toBe(false));
    expect(app.root.querySelector('.collage-tag-status')!.textContent).toContain('отменена');
    open();
    open();
    await vi.waitFor(() => expect(app.root.querySelector('.collage-tag-status')!.textContent).toContain('Не удалось'));
    expect(enrich).toHaveBeenCalledTimes(2);
    expect(app.button('[data-screen="result"]').disabled).toBe(false);
  });

  it('учитывает место в жанре вместе с личной σ, сохраняет поиск и независимо показывает крайние группы', async () => {
    const works = LIST_FIXTURE.works.map((work, i) => ({
      ...work,
      communityScore: [null, 9, 5, 9, 5, 5][i]!,
      completedCount: [70000, 200000, 1000, 70000, 0, 0][i]!,
      genres: [{ id: '1', name: 'Драма' }],
      themes: i === 2 || i === 3 ? [{ id: '2', name: 'Школа' }] : [],
    }));
    const order = works.map((work) => work.id);
    const collection = createCollection(
      { ...LIST_FIXTURE, works, profile: app.store.get('ratings')!.profile },
      order,
      'ratings',
    );
    const tied = [order.slice(0, 3), order.slice(3)];
    app.setOrder(collection, tied);
    collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 3), 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 });
    await app.store.set(collection);
    await app.startApp();
    observePosterText();
    await app.openShare();
    app.selectShareLayout('genres');
    app.button('.collage-work button[aria-label*="Драма"]').click();
    const cards = () => [
      ...app.root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button:not([hidden])'),
    ];
    // Более высокое место «Врат Штейна» перевешивает небольшое преимущество «Ковбоя Бибопа» по σ.
    expect(
      cards()
        .slice(0, 2)
        .map((card) => card.value),
    ).toEqual([order[1], order[2]]);
    const badges = (card: HTMLElement) =>
      [...card.querySelectorAll<HTMLElement>('[data-badge]')].map((item) => item.dataset.badge);
    expect(badges(cards()[0]!)).toEqual(['popular', 'high']);
    expect(badges(cards()[1]!)).toEqual(['niche', 'low']);
    app.button('.collage-picker-more').click();
    expect(cards()[0]!.value).toBe(order[1]);
    expect(cards().at(-1)!.value).toBe(order[0]);
    expect(cards().at(-1)!.querySelector('.collage-picker-badges')).toBeNull();
    const search = app.root.querySelector<HTMLInputElement>('.collage-picker input')!;
    search.value = 'Ковбой';
    search.dispatchEvent(new Event('input'));
    expect(cards().map((card) => card.value)).toEqual([order[2]]);
    cards()[0]!.click();
    expect(app.button('.collage-work button[aria-label*="Драма"]').value).toBe(order[2]);
  });

  it('скрывает оценки в обоих тематических коллажах и сохраняет их фильтры отдельно', async () => {
    const works = LIST_FIXTURE.works.map((work, i) => ({
      ...work,
      communityScore: [9, 9, 5, 9, 5, 5][i]!,
      completedCount: i === 1 || i === 2 ? 1000 : 200000,
      releaseDate: i === 0 ? '2022' : '2021',
    }));
    const order = works.map((work) => work.id);
    const collection = createCollection(
      { ...LIST_FIXTURE, works, profile: app.store.get('ratings')!.profile },
      order,
      'ratings',
    );
    const tied = [order.slice(0, 3), order.slice(3)];
    app.setOrder(collection, tied);
    collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 3), 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 });
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    const text = observePosterText();
    await app.openShare();
    const covers = () =>
      [...app.root.querySelectorAll<HTMLButtonElement>('.collage-work button')].map((button) => button.value);
    const labels = () => text.mock.calls.map(([label]) => label);
    app.selectShareLayout('opinion');
    expect(covers()).toEqual([order[2], order[3]]);
    expect(labels()).toEqual(expect.arrayContaining(['Люблю вопреки', 'Не разделяю восторга']));
    expect(labels().some((label) => /^(Я|Shiki)\s+\d/.test(label))).toBe(false);
    expect(app.root.querySelector('[name="collage-scores"]')).toBeNull();
    app.toggleFilter('popularity', 'niche');
    expect(covers()).toEqual([order[2]]);
    text.mockClear();
    app.selectShareLayout('taste');
    expect(covers()).toEqual(order.slice(0, 3));
    expect(labels()).toEqual(expect.arrayContaining(['Люблю вместе со всеми', 'Скрытые жемчужины', 'Люблю вопреки']));
    expect(labels()).not.toContain('Shiki  5,00');
    expect(app.root.querySelector('.collage-preset-options')!.hasAttribute('hidden')).toBe(true);
    app.toggleFilter('era', 'recent');
    expect(covers()).toEqual([order[0]]);
    app.selectShareLayout('opinion');
    expect(covers()).toEqual([order[2]]);
    app.selectShareLayout('taste');
    expect(covers()).toEqual([order[0]]);
    app.selectShareLayout('wide');
    expect(app.root.querySelector('.collage-popularity[hidden]')).toBeNull();
  });

  it('показывает взвешенный порядок смены тайтла в обоих тематических коллажах', async () => {
    const works = LIST_FIXTURE.works.map((work, i) => ({
      ...work,
      communityScore: [7.8, 8.15, 8.5, 9.1, 8.3, 9.1][i]!,
      completedCount: 200000,
    }));
    const order = works.map((work) => work.id);
    const collection = createCollection(
      { ...LIST_FIXTURE, works, profile: app.store.get('ratings')!.profile },
      order,
      'ratings',
    );
    const tied = [order.slice(0, 4), order.slice(4)];
    app.setOrder(collection, tied);
    collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 3), 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 4 });
    await app.store.set(collection);
    await app.startApp();
    observePosterText();
    await app.openShare();
    const covers = () =>
      Array.from(app.root.querySelectorAll<HTMLButtonElement>('.collage-work button'), (item) => item.value);
    const options = () =>
      Array.from(app.root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button'), (item) => item.value);
    app.selectShareLayout('taste');
    expect(covers()).toEqual([order[1], order[2], order[3]]);
    // Заменяем лидера по баллу, иначе его возврат при повторном открытии останется незаметным.
    app.button(`.collage-work button[value="${order[3]}"]`).click();
    expect(options()).toEqual([order[3], order[2], order[1]]);
    app.button('.collage-picker-more').click();
    expect(options()).toEqual([order[3], order[2], order[1], order[0]]);
    app.button(`.collage-picker-options button[value="${order[0]}"]`).click();
    app.selectShareLayout('opinion');
    app.button('.collage-work button').click();
    expect(options()).toEqual([order[5], order[4]]);
    app.button('.collage-picker-options button').click();
    app.selectShareLayout('taste');
    expect(covers()).toEqual([order[1], order[2], order[0]]);
  });

  it('восстанавливает оба ряда «Вопреки обществу» без повторного штрафа за франшизу', async () => {
    const scores = [6.8, 6.9, 7, 7.1, 9.1, 8.9, 8.7, 8.6, 8.5, 8.15];
    const order = scores.map((_, i) => String(i + 1));
    const collection = createCollection(
      {
        ...LIST_FIXTURE,
        profile: app.store.get('ratings')!.profile,
        works: order.map((id, i) => ({
          ...LIST_FIXTURE.works[0]!,
          id,
          communityScore: scores[i]!,
          releaseDate: '2005',
          franchise: i === 0 || i === 9 ? 'series' : null,
        })),
        entries: order.map((id) => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
      },
      order,
      'ratings',
    );
    const tied = [order.slice(0, 4), order.slice(4)];
    app.setOrder(collection, tied);
    collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 8), 9: 4 });
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    observePosterText();
    await app.openShare();
    app.selectShareLayout('opinion');
    const covers = () =>
      Array.from(app.root.querySelectorAll<HTMLButtonElement>('.collage-work button'), (item) => item.value);
    const before = covers();
    expect(before[0]).toBe('1');
    app.button(`.collage-work button[value="${before[3]}"]`).click();
    app.button('.collage-picker-more').click();
    app.button('.collage-picker-options button[value="10"]').click();
    const edited = [...before];
    edited[3] = '10';
    app.toggleFilter('era', 'old');
    expect(covers()).toEqual(before);
    app.toggleFilter('era', 'old');
    expect(covers()).toEqual(edited);

    const count = app.root.querySelector<HTMLSelectElement>('[name="opinion-count"]')!;
    count.value = '5';
    count.dispatchEvent(new Event('input', { bubbles: true }));
    const expanded = covers();
    expect(new Set(expanded).size).toBe(9);
    expect([...expanded.slice(0, 3), ...expanded.slice(4, 7)]).toEqual(edited);
    count.value = '3';
    count.dispatchEvent(new Event('input', { bubbles: true }));
    app.button('[data-screen="result"]').click();
    await app.openShare();
    expect(covers()).toEqual(edited);
  });

  it('распределяет по местам независимо от выставленных оценок', async () => {
    const text = observePosterText();
    app.rateAll(10);
    await app.openShare();
    text.mockClear();
    app.selectShareLayout('tiers');
    const levels = () => text.mock.calls.map(([label]) => label).filter((label) => /^[SABCDF]$/.test(label));
    expect(levels()).toEqual(['A', 'C', 'D', 'F']);
    app.button('[data-screen="result"]').click();
    app.rateAll(5);
    text.mockClear();
    await app.openShare();
    expect(levels()).toEqual(['A', 'C', 'D', 'F']);
  });

  it('подгоняет ширину тир-листа под самый длинный видимый ряд и сохраняет размер обложек', async () => {
    await app.openTierList();
    const canvas = app.root.querySelector<HTMLCanvasElement>('.collage-preview canvas')!;
    const resolution = app.root.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
    resolution.value = '3';
    const width = canvas.width;
    const height = canvas.height;
    app.button('[data-tier="C"] button:first-child').click();
    expect(canvas.width).toBeGreaterThan(width);
    expect(resolution.selectedOptions[0]!.textContent).toBe(`${canvas.width * 1.5} × ${height * 1.5} px`);
    expect(canvas.height).toBe(height);
    const cells = app.root.querySelectorAll<HTMLElement>('.collage-work');
    expect(new Set(Array.from(cells, (cell) => cell.style.width)).size).toBe(1);
    app.button('[data-tier="C"] button:last-child').click();
    expect(canvas.width).toBe(width);
    app.button('[data-tier="D"] button:last-child').click();
    expect(canvas.width).toBe(width);
    app.button('[data-tier="C"] button:last-child').click();
    expect(canvas.width).toBeLessThan(width);
  });

  it('фильтрует топ по эпохам и возвращает неизвестные даты только для всех эпох', async () => {
    const collection = app.store.get('ratings')!;
    const fillText = observePosterText();
    collection.works.find((work) => work.id === app.ids[0])!.releaseDate = '1999';
    collection.works.find((work) => work.id === app.ids[1])!.releaseDate = '2000-01-01';
    collection.works.find((work) => work.id === app.ids[2])!.releaseDate = '2021';
    await app.store.set(collection);
    await app.startApp();
    await app.openShare();
    app.selectShareLayout('list');
    const heading = app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    const selectEra = (value: string) => {
      fillText.mockClear();
      app.toggleFilter('era', value);
      return fillText.mock.calls.map(([text]) => text).filter((text) => /^0\d$/.test(text));
    };
    expect(selectEra('recent')).toEqual([]);
    expect(app.root.querySelector('#collage-top button')).toBeNull();
    app.toggleFilter('era', 'recent');
    expect(selectEra('old')).toEqual(['01', '02']);
    expect(heading.value).toBe('Мой топ аниме');
    heading.value = 'Личные фавориты';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    expect(selectEra('old')).toEqual(['01', '02', '03', '04']);
    expect(fillText.mock.calls.map(([text]) => text)).toContain('Личные фавориты');
    const canvas = app.root.querySelector('.collage-preview canvas');
    const reset = app.button('.collage-heading-reset');
    reset.click();
    expect(heading.value).toBe('Мой топ аниме');
    expect(app.root.querySelector('.collage-preview canvas')).toBe(canvas);
    expect(reset.disabled).toBe(true);
    selectEra('old');
    expect(app.root.querySelector('.collage-preview canvas')).toBe(canvas);
    expect(heading.value).toBe('Мой топ аниме');
  });

  it('выбирает лидеров самых частых жанров, меняет жанры местами и учитывает период', async () => {
    const collection = app.store.get('ratings')!;
    const genres = Array.from({ length: 10 }, (_, i) => ({
      id: String(i + 1),
      name: `Genre ${10 - i}`,
      russian: `Жанр ${i + 1}`,
    }));
    app.ids.forEach((id, i) => {
      const work = collection.works.find((item) => item.id === id)!;
      work.genres = [genres.slice(8), genres.slice(0, 9), genres.slice(8, 9), genres.slice(8)][i]!;
      if (i === 3) work.completedCount = 1000;
      if (i === 2) work.coverUrl = 'https://shikimori.io/uploads/poster/animes/123/main.webp';
      work.russian = `Тайтл ${i}`;
      work.releaseDate = i === 3 ? String(new Date().getFullYear()) : '2000';
    });
    await app.store.set(collection);
    await app.startApp();
    const text = observePosterText();
    await app.openShare();
    text.mockClear();
    app.selectShareLayout('genres');
    const cells = () =>
      [...app.root.querySelectorAll<HTMLButtonElement>('.collage-tags button[data-cell]')].sort(
        (a, b) => Number(a.dataset.cell) - Number(b.dataset.cell),
      );
    const language = app.root.querySelector<HTMLSelectElement>('[data-locale]')!;
    language.value = 'en';
    language.dispatchEvent(new Event('change', { bubbles: true }));
    expect(cells().map((cell) => cell.value)).toEqual(['genre:9', 'genre:10', 'genre:1']);
    expect(cells()[2]!.textContent).toBe('Genre 10');
    text.mockClear();
    language.value = 'ru';
    language.dispatchEvent(new Event('change', { bubbles: true }));
    const canvas = app.root.querySelector('.collage-preview canvas')!;
    expect(cells().map((cell) => cell.value)).toEqual(['genre:9', 'genre:10', 'genre:1']);
    const labels = () => text.mock.calls.map(([label]) => label).filter((label) => /^(Тайтл|Жанр) /.test(label));
    expect(labels()).toEqual(['Тайтл 0', 'Жанр 9', 'Тайтл 3', 'Жанр 10', 'Тайтл 1', 'Жанр 1']);
    app.button('.collage-work button').click();
    app.root.querySelector('.collage-picker[open]')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(app.root.querySelector('.collage-picker[open]')).toBeNull();
    expect(cells()[0]!.value).toBe('genre:9');
    app.button('.collage-work button').click();
    const options = [...app.root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button')];
    expect(options.map((option) => option.value)).toEqual(app.ids.slice(0, 3));
    expect(options[2]!.textContent).toContain('Тайтл 2');
    expect(options[2]!.querySelector('img')?.src).toBe('https://shikimori.io/uploads/poster/animes/123/main.webp');
    text.mockClear();
    options[2]!.click();
    expect(app.root.querySelector('.collage-picker[open]')).toBeNull();
    expect(app.root.querySelector('.collage-preview canvas')).toBe(canvas);
    expect(labels()).toEqual(['Тайтл 2', 'Жанр 9']);
    const changeFirst = (value: string) => {
      cells()[0]!.click();
      text.mockClear();
      app.button(`.collage-tags button[value="genre:${value}"]`).click();
    };
    changeFirst('1');
    expect(labels()).toEqual(['Тайтл 2', 'Жанр 9', 'Тайтл 1', 'Жанр 1']);
    expect(cells()[2]!.value).toBe('genre:9');
    changeFirst('8');
    expect(labels().slice(0, 2)).toEqual(['Тайтл 1', 'Жанр 8']);
    app.toggleFilter('popularity', 'niche');
    app.button('.collage-work button').click();
    expect(
      [...app.root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button')].map((item) => item.value),
    ).toEqual([app.ids[3]]);
    app.button('.collage-picker-options button').click();
    app.toggleFilter('popularity', 'niche');
    app.button('[data-screen="result"]').click();
    text.mockClear();
    await app.openShare();
    expect(labels()).toEqual(['Тайтл 1', 'Жанр 8', 'Тайтл 3', 'Жанр 10', 'Тайтл 2', 'Жанр 9']);
    text.mockClear();
    app.toggleFilter('era', 'recent');
    expect(labels()).toEqual(['Тайтл 3', 'Жанр 9']);
    app.selectShareLayout('list');
    app.selectShareLayout('genres');
    expect(cells()).toHaveLength(1);
  });

  it('учитывает франшизу из другой категории только при автоматическом выборе обложек', async () => {
    const works = LIST_FIXTURE.works.map((work, i) => ({
      ...work,
      communityScore: 8,
      franchise: i < 2 ? 'series' : null,
      genres: [{ id: '1', name: 'Драма' }],
      themes: i === 0 ? [{ id: '2', name: 'Школа' }] : [],
    }));
    const order = works.map((work) => work.id);
    const collection = createCollection(
      { ...LIST_FIXTURE, works, profile: app.store.get('ratings')!.profile },
      order,
      'ratings',
    );
    const tied = [order.slice(0, 3), order.slice(3)];
    app.setOrder(collection, tied);
    collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 3), 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 });
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    observePosterText();
    await app.openShare();
    app.selectShareLayout('genres');

    // «Школа» занимает первый тайтл. Второй из той же франшизы уступает третьему с такой же σ.
    const covers = () =>
      Array.from(app.root.querySelectorAll<HTMLButtonElement>('.collage-work button'), (cell) => cell.value);
    expect(covers()).toEqual([order[0], order[2]]);
    app.button('.collage-work button[aria-label*="Драма"]').click();
    const cards = () =>
      Array.from(app.root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button'), (card) => card.value);
    expect(cards()).toEqual(order.slice(0, 3));
    app.button('.collage-picker-more').click();
    expect(cards()).toEqual(order);
    app.button(`.collage-picker-options button[value="${order[1]}"]`).click();
    expect(covers()).toEqual([order[0], order[1]]);
  });

  it('предлагает тройку лидеров, открывает полный список и сохраняет ручной выбор за пределами тройки', async () => {
    await app.persisted;
    const order = LIST_FIXTURE.works.map((work) => work.id);
    const collection = createCollection(
      { ...LIST_FIXTURE, profile: app.store.get('ratings')!.profile },
      order,
      'ratings',
    );
    app.setOrder(
      collection,
      order.map((id) => [id]),
    );
    for (const work of collection.works) work.genres = [{ id: '1', name: 'Драма' }];
    collection.works[0]!.themes = [{ id: '2', name: 'Школа' }];
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    observePosterText();
    await app.openShare();
    const layout = app.root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
    layout.value = 'genres';
    layout.dispatchEvent(new Event('input', { bubbles: true }));
    const cells = [...app.root.querySelectorAll<HTMLButtonElement>('.collage-work button')];
    expect(cells).toHaveLength(2);
    cells[1]!.click();
    expect(app.root.querySelector('#collage-picker-title')!.textContent).toContain('Драма');
    const cards = [...app.root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button')];
    expect(cards.map((card) => card.value)).toEqual(order.slice(0, 3));
    expect(cards[0]!.querySelector('small')!.textContent).toContain('1');
    expect(cards[1]!.querySelector('small')).toBeNull();
    app.button('.collage-picker-more').click();
    const all = [...app.root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button')];
    expect(all.map((card) => card.value)).toEqual(order);
    const search = app.root.querySelector<HTMLInputElement>('.collage-picker input')!;
    search.value = 'ТВОЁ';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(all.filter((card) => !card.hidden).map((card) => card.value)).toEqual([order[5]]);
    all[5]!.click();
    app.button('[data-screen="result"]').click();
    await app.openShare();
    const restored = [...app.root.querySelectorAll<HTMLButtonElement>('.collage-work button')];
    expect(restored[1]!.value).toBe(order[5]);
    restored[0]!.click();
    expect(app.root.querySelector('.collage-picker-more')).toBeNull();
    expect(app.root.querySelector('#collage-picker-title')!.textContent).toContain('Школа');
    expect(app.root.querySelector('.collage-picker-options small')).toBeNull();
  });

  it('размещает самые частые темы по углам и различает жанр и тему с одинаковым ID', async () => {
    const order = Array.from({ length: 9 }, (_, i) => String(i + 1));
    const tags = Array.from({ length: 6 }, (_, index) => ({ id: String(index + 1), name: String(index + 1) }));
    const collection = createCollection(
      {
        ...LIST_FIXTURE,
        profile: app.store.get('ratings')!.profile,
        works: order.map((id, i) => ({
          ...LIST_FIXTURE.works[0]!,
          id,
          russian: `Тайтл ${i}`,
          genres: tags,
          themes: i === 0 ? [tags[5]!] : tags,
        })),
        entries: order.map((id) => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
      },
      order,
      'ratings',
    );
    app.setOrder(
      collection,
      order.map((id) => [id]),
    );
    await app.store.set(collection);
    await app.startApp();
    const text = observePosterText();
    await app.openShare();
    app.selectShareLayout('genres');
    const cells = [...app.root.querySelectorAll<HTMLButtonElement>('.collage-tags button[data-cell]')].sort(
      (a, b) => Number(a.dataset.cell) - Number(b.dataset.cell),
    );
    expect(cells.map((cell) => cell.value)).toEqual([
      'theme:6',
      'genre:1',
      'theme:1',
      'genre:2',
      'genre:3',
      'genre:4',
      'theme:2',
      'genre:5',
      'theme:3',
    ]);
    cells[1]!.click();
    text.mockClear();
    expect(app.root.querySelector('.collage-picker')).toBeNull();
    const replacement = app.button('.collage-tags button[value="theme:4"]');
    replacement.click();
    expect(text.mock.calls.map(([label]) => label)).toEqual(['Тайтл 1', '4']);
    expect(replacement.dataset.cell).toBe('2');
    expect(cells[1]!.dataset.cell).toBeUndefined();
  });
});

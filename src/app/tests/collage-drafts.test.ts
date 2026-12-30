// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIST_FIXTURE } from './list-fixture';
import { createCollection } from '../../entities/collection/collection';
import { fixedRatingCutoffs, scaleFromCutoffs } from '../../entities/rating/ratings';
import { ShareScreen } from '../share-screen';
import { observePosterText } from './canvas';
import { RatingApp } from './rating-app';
let app: RatingApp;
beforeEach(async ({ onTestFinished }) => {
  app = new RatingApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('границы оценок результата', () => {
  it('восстанавливает все шесть форматов после перехода в другой рейтинг с теми же тайтлами', async () => {
    await app.persisted;
    const second = { ...app.store.get('ratings')!, id: 'another', name: 'Другой рейтинг' };
    expect(await app.store.set(second)).toBe('saved');
    await app.startApp();
    observePosterText();
    const switchRating = async (id: string) => {
      app.button('[data-screen="import"]').click();
      const select = app.root.querySelector<HTMLSelectElement>('#resume-collection')!;
      select.value = id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      app.button('[data-action="resume-selection"]').click();
      await app.openShare();
    };
    const heading = () => app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    const layouts = ['wide', 'list', 'genres', 'tiers', 'taste', 'opinion'];
    await switchRating('ratings');
    for (const layout of layouts) {
      app.selectShareLayout(layout);
      heading().value = 'Первый · ' + layout;
      heading().dispatchEvent(new Event('input', { bubbles: true }));
    }
    await switchRating(second.id);
    for (const layout of layouts) {
      app.selectShareLayout(layout);
      expect(heading().value).not.toContain('Первый ·');
    }
    await switchRating('ratings');
    for (const layout of layouts) {
      app.selectShareLayout(layout);
      expect(heading().value).toBe('Первый · ' + layout);
    }
  });

  it.each(['wide', 'list', 'genres', 'tiers', 'taste', 'opinion'])(
    'возвращает черновик %s после ухода с пустой выборкой',
    async (layout) => {
      observePosterText();
      await app.openShare();
      app.selectShareLayout(layout);
      const heading = () => app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
      heading().value = 'Заголовок ' + layout;
      heading().dispatchEvent(new Event('input', { bubbles: true }));
      app.toggleFilter('kind', 'movie');
      expect(app.root.querySelector('.collage-preview')).toBeNull();
      app.button('[data-screen="result"]').click();
      await app.openShare();
      expect(app.root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!.value).toBe(layout);
      expect(heading().value).toBe('Заголовок ' + layout);
      expect(app.root.querySelector<HTMLInputElement>('[name="collage-kind"][value="movie"]')!.checked).toBe(true);
      expect(app.root.querySelector('.collage-preview')).toBeNull();
    },
  );

  it('разделяет загрузку коллажей и не возвращает на экран после ухода', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const load = vi.fn(async () => {
      await pending;
      return import('../../pages/share');
    });
    await app.startApp(undefined, new ShareScreen(load));
    expect(load).not.toHaveBeenCalled();
    app.button('nav [data-screen="share"]').click();
    expect(app.root.querySelector('.screen-content [role="status"]')?.textContent).toContain('Загружаю');
    app.button('nav [data-screen="share"]').click();
    expect(load).toHaveBeenCalledOnce();
    app.button('[data-screen="result"]').click();
    finish();
    await load.mock.results[0]!.value;
    expect(app.root.querySelector('.result-table')).not.toBeNull();
    app.button('nav [data-screen="share"]').click();
    expect(app.root.querySelector('.collage-page')).not.toBeNull();
    expect(load).toHaveBeenCalledOnce();
  });

  it('повторяет загрузку после ошибки и сохраняет черновик при повторном входе', async () => {
    observePosterText();
    const load = vi.fn(() => import('../../pages/share')).mockRejectedValueOnce(new Error('offline'));
    await app.startApp(undefined, new ShareScreen(load));
    app.button('nav [data-screen="share"]').click();
    await vi.waitFor(() =>
      expect(app.root.querySelector('.screen-content [role="alert"]')?.textContent).toContain('Не удалось'),
    );
    await app.openShare('.screen-content [data-screen="share"]');
    const heading = () => app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    heading().value = 'Мой черновик';
    heading().dispatchEvent(new Event('input', { bubbles: true }));
    app.button('[data-screen="result"]').click();
    app.button('nav [data-screen="share"]').click();
    expect(heading().value).toBe('Мой черновик');
    expect(document.head.querySelectorAll('style[data-share-styles]')).toHaveLength(1);
    const stage = app.root.querySelector('.collage-stage')!;
    app.button('nav [data-screen="share"]').click();
    expect(stage.isConnected).toBe(true);
    stage.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, cancelable: true }));
    expect(app.button('.collage-zoom .text-button').textContent).toBe('125%');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('при сбое загрузки оставляет демо-рейтинг доступным для скачивания', async () => {
    const load = vi.fn(() => import('../../pages/share')).mockRejectedValueOnce(new Error('offline'));
    await app.startApp(undefined, new ShareScreen(load));
    app.button('nav [data-screen="import"]').click();
    app.button('[data-action="load-demo"]').click();
    await vi.waitFor(() => expect(app.root.querySelectorAll('.anime-choice')).toHaveLength(9));
    app.button('[data-action="start-comparison"]').click();
    for (let i = 0; i < 50; i++) {
      const left = app.button('[data-action="answer"][data-answer="left"]');
      if (!left) break;
      left.click();
    }
    expect(load).not.toHaveBeenCalled();
    const text = observePosterText();
    app.button('nav [data-screen="share"]').click();
    await vi.waitFor(() => expect(app.button('#demo-preview button')?.disabled).toBe(false));
    expect(text).toHaveBeenCalled();
    await app.openShare('.demo-collage [data-screen="share"]');
    expect(app.root.querySelector('#demo-preview')).toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('сохраняет обмен и ручной выбор при изменении длины ряда и переходе между вкладками', async () => {
    const order = LIST_FIXTURE.entries.map((entry) => entry.workId);
    const works = LIST_FIXTURE.works.map((work) => ({ ...work, completedCount: 200000 }));
    const collection = createCollection(
      { ...LIST_FIXTURE, works, profile: app.store.get('ratings')!.profile },
      order,
      'ratings',
    );
    app.setOrder(
      collection,
      order.map((id) => [id]),
    );
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    observePosterText();
    await app.openShare();
    app.selectShareLayout('tiers');
    const cells = () =>
      [...app.root.querySelectorAll<HTMLButtonElement>('.collage-work button')].map((cell) => cell.value);
    const canvas = app.root.querySelector('.collage-preview canvas');
    app.button(`.collage-work button[value="${order[2]}"]`).click();
    app.button(`.collage-picker-options button[value="${order[3]}"]`).click();
    const swapped = [order[0], order[1], order[3], order[2], ...order.slice(4)];
    expect(cells()).toEqual(swapped);
    expect(app.root.querySelector('.collage-preview canvas')).toBe(canvas);
    app.toggleFilter('popularity', 'popular');
    expect(cells()).toEqual(order);
    app.toggleFilter('popularity', 'popular');
    app.button('[data-screen="result"]').click();
    await app.openShare();
    expect(cells()).toEqual(swapped);
    app.button('[data-tier="C"] button:last-child').click();
    expect(cells()).toEqual(swapped.filter((id) => id !== order[2]));
    expect(app.button('[data-tier="C"] button:last-child').disabled).toBe(true);
    app.button('[data-tier="C"] button:first-child').click();
    expect(cells()).toEqual(swapped);
    expect(app.button('[data-tier="C"] button:first-child').disabled).toBe(true);
    const count = app.root.querySelector<HTMLInputElement>('[name="tier-count"]')!;
    expect([count.type, count.min, count.max]).toEqual(['range', '4', '7']);
    expect(count.value).toBe('5');
    count.value = '4';
    const beforeResize = app.root.querySelector('.collage-preview canvas');
    count.dispatchEvent(new Event('input', { bubbles: true }));
    expect(app.root.querySelector('.collage-preview canvas')).toBe(beforeResize);
    expect(cells()).toEqual(swapped);
    app.button('[data-screen="result"]').click();
    await app.openShare();
    expect(app.root.querySelector<HTMLInputElement>('[name="tier-count"]')!.value).toBe('4');
  });

  it('возвращает вытесненную обложку, когда при расширении тира автоподбор совпал с ручной заменой', async () => {
    await app.openTierList();
    const row = () =>
      Array.from(
        app.root.querySelectorAll<HTMLButtonElement>('.collage-work button[aria-label*="Тир D"]'),
        (cell) => cell.value,
      );
    app.button('[data-tier="D"] button:last-child').click();
    expect(row()).toEqual(['15', '16', '17', '18']);
    app.button('[data-tier="D"] button:last-child').click();
    app.button('.collage-work button[value="16"]').click();
    const options = () =>
      Array.from(app.root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button'), (item) => item.value);
    expect(options()).toEqual(['16', '18', '14']);
    app.button('.collage-picker-more').click();
    expect(options()).toEqual(['16', '18', '14', '15', '17', '19']);
    app.button('.collage-picker-options button[value="18"]').click();
    expect(row()).toEqual(['15', '18', '17']);
    app.button('[data-tier="D"] button:first-child').click();
    expect(row()).toEqual(['15', '18', '16', '17']);

    // После расширения вторая ячейка занята вручную, а третья вернулась из автоподбора.
    app.button('.collage-work button[value="18"]').click();
    app.button('.collage-picker-more').click();
    app.button('.collage-picker-options button[value="19"]').click();
    expect(row()).toEqual(['15', '19', '16', '17']);
    app.selectShareLayout('wide');
    app.selectShareLayout('tiers');
    expect(row()).toEqual(['15', '19', '16', '17']);
    app.button('[data-screen="result"]').click();
    await app.openShare();
    expect(row()).toEqual(['15', '19', '16', '17']);
  });

  it('при фильтрации сетки сохраняет заголовок и обновляет только изменившиеся ячейки', async () => {
    const order = Array.from({ length: 11 }, (_, i) => String(i + 1));
    const snapshot = {
      ...LIST_FIXTURE,
      profile: app.store.get('ratings')!.profile,
      works: order.map((id) => ({
        ...LIST_FIXTURE.works[0]!,
        id,
        russian: 'Тайтл ' + id,
        releaseDate: id === '10' ? '2000' : '2022',
      })),
      entries: order.map((id) => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
    };
    const collection = createCollection(snapshot, order, 'ratings');
    app.setOrder(
      collection,
      order.map((id) => [id]),
    );
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    const text = observePosterText();
    await app.openShare();
    const heading = app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    const initial = heading.value;
    text.mockClear();
    app.toggleFilter('era', 'recent');
    expect(heading.value).toBe(initial);
    expect(text.mock.calls.map(([label]) => label).filter((label) => label.startsWith('Тайтл'))).toEqual(['Тайтл 11']);
    text.mockClear();
    app.toggleFilter('era', 'ancient');
    expect(text).not.toHaveBeenCalled();
  });

  it('сохраняет порядок палитр и выбирает исходную палитру каждого формата', async () => {
    observePosterText();
    await app.openShare();
    const defaults = { wide: 0, list: 1, tiers: 2, genres: 3, taste: 0, opinion: 2 };
    for (const [layout, selected] of Object.entries(defaults)) {
      app.selectShareLayout(layout);
      const choices = [...app.root.querySelectorAll<HTMLInputElement>('[name="palette"]')];
      expect(choices.map((input) => input.closest('label')!.lastChild!.textContent!.trim())).toEqual([
        'Кобальт',
        'Бумага',
        'Классика',
        'Сирень',
      ]);
      expect(choices.findIndex((input) => input.checked)).toBe(selected);
    }
  });

  it('после перезапуска восстанавливает палитру каждого макета, включая последний выбор без скачивания', async () => {
    observePosterText();
    await app.openShare();
    const selected = { wide: '1', list: '3', tiers: '0', genres: '2', taste: '3', opinion: '1' };
    for (const [layout, value] of Object.entries(selected)) {
      app.selectShareLayout(layout);
      app.root.querySelector<HTMLInputElement>(`[name="palette"][value="${value}"]`)!.click();
    }
    await app.startApp();
    await app.openShare();
    const current = () => app.root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value;
    expect(current()).toBe(selected.wide);
    for (const [layout, value] of Object.entries(selected)) {
      app.selectShareLayout(layout);
      expect(current()).toBe(value);
    }
  });

  it('игнорирует неизвестную палитру и при ошибке записи запоминает выбор до перезагрузки', async () => {
    localStorage.setItem('docchirank.collage-palette.wide', 'Неизвестная');
    localStorage.setItem('docchirank.collage-palette.list', 'Сирень');
    await app.startApp();
    observePosterText();
    await app.openShare();
    const current = () => app.root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value;
    expect(current()).toBe('0');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Недоступно');
    });
    app.root.querySelector<HTMLInputElement>('[name="palette"][value="2"]')!.click();
    app.selectShareLayout('list');
    expect(current()).toBe('3');
    app.selectShareLayout('wide');
    expect(current()).toBe('2');
  });

  it('меняет палитру на прежнем холсте и при вводе заголовка обновляет только шапку', async () => {
    const collection = app.store.get('ratings')!;
    collection.works.find((work) => work.id === app.ids[0])!.genres = [{ id: '1', name: 'Драма' }];
    await app.store.set(collection);
    await app.startApp();
    const text = observePosterText();
    await app.openShare();
    const layout = app.root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
    const heading = app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    for (const format of ['list', 'wide', 'genres', 'tiers']) {
      layout.value = format;
      layout.dispatchEvent(new Event('input', { bubbles: true }));
      const canvas = app.root.querySelector('.collage-preview canvas');
      expect(canvas).not.toBeNull();
      const preview = app.root.querySelector<HTMLElement>('.collage-preview')!;
      const initialRatio = Number(preview.style.getPropertyValue('--ratio'));
      const control = app.root.querySelector('.collage-work button');
      app.root.querySelector<HTMLInputElement>('[name="palette"]:not(:checked)')!.click();
      expect(app.root.querySelector('.collage-preview canvas')).toBe(canvas);
      expect(app.root.querySelector('.collage-work button')).toBe(control);
      for (const value of ['Мои сериалы', 'Мои', '', '  ', 'Новый заголовок']) {
        text.mockClear();
        heading.value = value;
        heading.dispatchEvent(new Event('input', { bubbles: true }));
        expect(app.root.querySelector('.collage-preview canvas')).toBe(canvas);
        const ratio = Number(preview.style.getPropertyValue('--ratio'));
        if (value.trim()) expect(ratio).toBe(initialRatio);
        else expect(ratio).toBeGreaterThan(initialRatio);
        expect(text.mock.calls.map(([label]) => label)).toEqual([format === 'tiers' ? value.toUpperCase() : value]);
      }
    }
  });

  it('хранит настройки отдельно для каждого формата и показывает год только под горизонтальными обложками', async () => {
    const collection = app.store.get('ratings')!;
    collection.works.find((work) => work.id === app.ids[0])!.releaseDate = '2009-04';
    await app.store.set(collection);
    await app.startApp();
    const text = observePosterText();
    await app.openShare();
    app.selectShareLayout('list');
    const heading = app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    heading.value = 'Мои фавориты';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    const layout = app.root.querySelector<HTMLSelectElement>('.collage-page [name="collage-layout"]')!;
    const selectLayout = (value: string) => {
      text.mockClear();
      layout.value = value;
      layout.dispatchEvent(new Event('input', { bubbles: true }));
      expect(layout.value).toBe(value);
      return text.mock.calls.map(([label]) => label);
    };
    selectLayout('tiers');
    heading.value = '';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    app.root.querySelector<HTMLInputElement>('[name="palette"][value="3"]')!.click();
    app.button('[data-zoom="in"]').click();
    const horizontal = selectLayout('wide');
    expect(horizontal).toContain('Мой топ аниме');
    expect(app.button('.collage-zoom .text-button').textContent).toBe('100%');
    expect(app.root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value).toBe('0');
    expect(horizontal).toContain('2009');
    expect(horizontal.filter((label) => label === '—')).toHaveLength(3);
    expect(selectLayout('list')).not.toContain('2009');
    expect(heading.value).toBe('Мои фавориты');
    selectLayout('tiers');
    expect(heading.value).toBe('');
    app.button('.collage-heading-reset').click();
    expect(heading.value).toBe('Мой тир-лист');
    expect(app.root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value).toBe('3');
    expect(app.button('.collage-zoom .text-button').textContent).toBe('125%');
    selectLayout('list');
    expect(heading.value).toBe('Мои фавориты');
  });

  it('после изменения оценок пересчитывает представителей жанров и сохраняет ручную замену', async () => {
    const order = Array.from({ length: 7 }, (_, i) => String(i + 1));
    const collection = createCollection(
      {
        ...LIST_FIXTURE,
        profile: app.store.get('ratings')!.profile,
        works: order.map((id, i) => ({
          ...LIST_FIXTURE.works[0]!,
          id,
          communityScore: 8,
          franchise: i < 3 ? 'series' : null,
          genres: i < 2 ? [] : [{ id: '1', name: 'Драма' }],
          themes: i < 2 ? [{ id: '2', name: 'Школа' }] : [],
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
    app.selectShareLayout('genres');
    const covers = () =>
      Array.from(app.root.querySelectorAll<HTMLButtonElement>('.collage-work button'), (cell) => cell.value);
    expect(covers()).toEqual(['1', '4']);
    app.button('.collage-work button[aria-label*="Школа"]').click();
    app.button('.collage-picker-options button[value="2"]').click();
    expect(covers()).toEqual(['2', '4']);
    app.button('[data-screen="result"]').click();
    app.rateAll(10);
    await app.openShare();
    expect(covers()).toEqual(['2', '3']);
  });

  it('сохраняет ручной повтор и размер неполной сетки отдельно для каждого фильтра', async () => {
    const collection = app.store.get('ratings')!;
    const genres = [...app.ids, '99999'].map((id) => ({ id, name: id }));
    for (const work of collection.works) {
      work.genres = genres;
      work.releaseDate = work.id === app.ids[3] ? '2000' : '2022';
    }
    await app.store.set(collection);
    await app.startApp();
    observePosterText();
    await app.openShare();
    app.selectShareLayout('genres');
    const cells = () => [...app.root.querySelectorAll<HTMLButtonElement>('.collage-work button')];
    expect(app.root.querySelector('.collage-tags details[open]')).toBeNull();
    expect(app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!.value).toBe('Лучшие в своём жанре');
    expect(cells().map((cell) => cell.value)).toEqual(app.ids);
    cells()[1]!.click();
    app.button(`.collage-picker-options button[value="${app.ids[2]}"]`).click();
    const manual = [app.ids[0], app.ids[2], app.ids[2], app.ids[3]];
    expect(cells().map((cell) => cell.value)).toEqual(manual);
    app.toggleFilter('era', 'recent');
    expect(cells().map((cell) => cell.value)).toEqual(app.ids.slice(0, 3));
    app.toggleFilter('era', 'recent');
    app.selectShareLayout('list');
    app.selectShareLayout('genres');
    expect(cells().map((cell) => cell.value)).toEqual(manual);
    app.button('[data-screen="result"]').click();
    await app.openShare();
    expect(cells().map((cell) => cell.value)).toEqual(manual);
  });

  it('возвращает настройки коллажа и положение обеих вкладок после перехода', async () => {
    observePosterText();
    const table = app.root.querySelector<HTMLElement>('.result-table-wrap')!;
    table.scrollLeft = 74;
    const fold = app.button('[data-result-fold]');
    const score = fold.dataset.resultFold;
    fold.click();
    await app.openShare();
    const layout = app.root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
    layout.value = 'wide';
    layout.dispatchEvent(new Event('input', { bubbles: true }));
    app.root.querySelector<HTMLInputElement>('[name="palette"][value="3"]')!.click();
    const heading = app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    heading.value = 'Мой выбор';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    app.button('[data-zoom="in"]').click();
    app.root.querySelector<HTMLElement>('.collage-stage')!.scrollLeft = 90;
    app.root.querySelector<HTMLElement>('.collage-panel')!.scrollTop = 55;
    app.button('[data-screen="result"]').click();
    expect(app.root.querySelector('.result-table-wrap')!.scrollLeft).toBe(74);
    expect(app.button(`[data-result-fold="${score}"]`).getAttribute('aria-expanded')).toBe('false');
    await app.openShare();
    expect(app.root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!.value).toBe('wide');
    expect(app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!.value).toBe('Мой выбор');
    expect(app.root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value).toBe('3');
    expect(app.button('.collage-zoom .text-button').textContent).toBe('125%');
    expect(app.root.querySelector('.collage-stage')!.scrollLeft).toBe(90);
    expect(app.root.querySelector('.collage-panel')!.scrollTop).toBe(55);
  });
});

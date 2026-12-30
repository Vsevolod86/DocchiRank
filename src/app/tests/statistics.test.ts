// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RATING_DEFAULTS } from '../../config/ratings';
import * as statistics from '../../widgets/result/rating-statistics';
import { RatingApp } from './rating-app';
let app: RatingApp;
beforeEach(async ({ onTestFinished }) => {
  app = new RatingApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('границы оценок результата', () => {
  it('откладывает свёрнутую статистику до открытия мобильного окна', () => {
    const stats = vi.spyOn(statistics, 'ratingStatisticsContent');
    app.button('[data-panel-group="statistics"]').click();
    app.change('rating-method', 'uniform');
    expect(stats).not.toHaveBeenCalled();
    app.button('[data-action="open-statistics"]').click();
    expect(stats).toHaveBeenCalledOnce();
  });

  it('независимо раскрывает жанры и темы и сохраняет состояние диаграммы в мобильном окне', async () => {
    const collection = app.store.get('ratings')!;
    const tags = Array.from({ length: 7 }, (_, index) => ({ id: String(index + 1), name: `Тег ${index + 1}` }));
    collection.works[0]!.genres = tags;
    collection.works[0]!.themes = tags.slice(0, 6);
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();

    const panel = '#panel-statistics-options';
    const mobile = '#mobile-statistics-dialog';
    const counts = (host: string) =>
      Array.from(app.root.querySelectorAll(`${host} .tag-movers`), (list) => list.children.length);
    app.selectStatisticsTop(panel, 'genre');
    expect(counts(panel)).toEqual([5]);
    app.button(`${panel} [data-panel-group="ratingChart"]`).click();
    app.button(`${panel} [data-panel-group="moreGenres"]`).click();
    expect(counts(panel)).toEqual([7]);
    app.button(`${panel} [data-panel-group="statisticsTop"]`).click();
    expect(counts(panel)).toEqual([]);
    app.button(`${panel} [data-panel-group="statisticsTop"]`).click();
    app.button('[data-action="open-statistics"]').click();
    expect(app.root.querySelector(`${mobile} .rating-change-chart`)).toBeNull();
    app.selectStatisticsTop(mobile, 'theme');
    expect(counts(mobile)).toEqual([5]);
    app.button(`${mobile} [data-panel-group="moreThemes"]`).click();
    expect(counts(mobile)).toEqual([6]);
    app.selectStatisticsTop(mobile, 'genre');
    expect(counts(mobile)).toEqual([7]);
    app.button(`${mobile} [data-panel-group="moreGenres"]`).click();
    app.button(`${mobile} [data-panel-group="ratingChart"]`).click();
    expect(counts(mobile)).toEqual([5]);
    expect(app.root.querySelector(`${mobile} .rating-change-chart`)).not.toBeNull();
    const ids = Array.from(app.root.querySelectorAll('[id]'), (node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('обновляет цвета и статистику по старым оценкам после ручной правки', async () => {
    const collection = app.store.get('ratings')!;
    collection.entries.find((entry) => entry.workId === app.ids[0])!.originalScore = null;
    collection.entries.find((entry) => entry.workId === app.ids[1])!.originalScore = 4;
    for (const work of collection.works) {
      if (app.ids.slice(0, 3).includes(work.id)) work.genres = [{ id: '1', name: 'Драма' }];
      if (work.id === app.ids[3]) {
        work.genres = [{ id: '2', name: 'Комедия' }];
        work.themes = [{ id: '1', name: 'Школа' }];
      }
    }
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();

    app.change('rating-method', 'bell');
    app.change('rating-center', '10');
    app.moveBoundary(8, 1);
    app.moveBoundary(7, 3);
    app.moveBoundary(9, 0);
    const color = (id: string) =>
      app.root.querySelector<HTMLElement>(`[data-ordered-id="${id}"] .result-score-badge`)?.dataset.ratingChange;
    const count = (change: string) =>
      Number(
        app.root.querySelector(`.rating-change-column[data-rating-change="${change}"] .rating-change-count`)
          ?.textContent ?? 0,
      );
    expect(app.ids.map(color)).toEqual(['new', '2', '0', '-2']);
    expect(['new', '2', '0', '-2'].map(count)).toEqual([1, 1, 1, 1]);
    const movers = (panel: Element) =>
      Array.from(panel.querySelectorAll('.rating-movers li'), (row) => row.textContent?.trim().replace(/\s+/g, ' '));
    const panel = '#panel-statistics-options';
    const rows = () => movers(app.root.querySelector(panel)!);
    expect(rows()).toEqual(['Врата Штейна 4 → 8 +4']);
    app.selectStatisticsTop(panel, 'losses');
    expect(rows()).toEqual(['Унесённые призраками 9 → 7 -2']);
    app.selectStatisticsTop(panel, 'genre');
    expect(rows()).toEqual(['Драма (2) №2 → №1 +1', 'Комедия (1) №1 → №2 -1']);
    app.selectStatisticsTop(panel, 'theme');
    expect(rows()).toEqual(['Школа (1) №1 → №1 0']);
    app.selectStatisticsTop(panel, 'gains');
    app.button('#panel-statistics-options .rating-mover-link').click();
    expect(document.activeElement?.getAttribute('data-ordered-id')).toBe(app.ids[1]);
    app.moveBoundary(7, 4);
    expect(color(app.ids[3]!)).toBe('-1');
    expect([count('-2'), count('-1'), count('new')]).toEqual([0, 1, 1]);
    app.button('[data-result-fold="8"]').click();
    app.button('[data-action="open-statistics"]').click();
    const statistics = app.root.querySelector<HTMLDialogElement>('#mobile-statistics-dialog')!;
    expect(statistics.open).toBe(true);
    expect(statistics.querySelector('.rating-change-chart')).not.toBeNull();
    app.selectStatisticsTop('#mobile-statistics-dialog', 'genre');
    expect(movers(statistics)).toContain('Драма (2) №2 → №1 +1');
    app.selectStatisticsTop('#mobile-statistics-dialog', 'losses');
    expect(movers(statistics)).toContain('Унесённые призраками 9 → 8 -1');
    const row = app.root.querySelector<HTMLElement>(`[data-ordered-id="${app.ids[3]}"]`)!;
    const scroll = vi.spyOn(row, 'scrollIntoView');
    statistics.querySelector<HTMLButtonElement>('.rating-mover-link')!.click();
    expect(statistics.open).toBe(false);
    expect(row.closest('tbody')!.hidden).toBe(false);
    expect(document.activeElement).toBe(row);
    expect(scroll).toHaveBeenCalledOnce();
    app.button('[data-panel-group="statistics"]').click();
    expect(app.root.querySelector<HTMLElement>('#panel-statistics-options')!.hidden).toBe(true);
    expect(app.root.querySelector<HTMLElement>('#panel-distribution-options')!.hidden).toBe(false);
  });

  it('отдельно открывает мобильное распределение, применяет центр и запоминает открытие', async () => {
    const shell = app.root.querySelector('.app-shell')!;
    const toggle = app.button('#mobile-distribution-toggle');
    const dialog = app.root.querySelector<HTMLDialogElement>('#mobile-distribution-dialog')!;
    expect(shell.classList.contains('distribution-unseen')).toBe(true);
    expect(toggle.matches('.sidebar-actions > .icon-button.primary:not([hidden])')).toBe(true);
    expect(toggle.getAttribute('aria-label')).toBe('Распределение оценок');
    toggle.click();

    expect(dialog.open).toBe(true);
    expect(shell.classList.contains('distribution-unseen')).toBe(false);
    const method = dialog.querySelector<HTMLSelectElement>('[name="rating-method"]')!;
    expect(method.value).toBe('bell');
    const center = dialog.querySelector<HTMLSelectElement>('[name="rating-center"]')!;
    expect(center.value).toBe(String(RATING_DEFAULTS.center));
    expect(shell.classList.contains('rating-center-unseen')).toBe(true);
    center.focus();
    expect(shell.classList.contains('rating-center-unseen')).toBe(false);
    center.value = '10';
    center.dispatchEvent(new Event('change', { bubbles: true }));
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector<HTMLSelectElement>('[name="rating-center"]')!.value).toBe('10');
    expect(Object.values(app.grades())).toEqual([10, 10, 10, 10]);
    dialog.querySelector('button')!.click();
    expect(dialog.open).toBe(false);

    await app.startApp();
    expect(app.root.querySelector('.app-shell')!.classList.contains('distribution-unseen')).toBe(false);
    expect(app.root.querySelector('.app-shell')!.classList.contains('rating-center-unseen')).toBe(false);
  });
});

// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as tables from '../../widgets/result/result-table';
import * as statistics from '../../widgets/result/rating-statistics';
import * as journal from '../../widgets/comparison-history/history-view';
import { RatingApp } from './rating-app';
let app: RatingApp;
beforeEach(async ({ onTestFinished }) => {
  app = new RatingApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('границы оценок результата', () => {
  it('переиспользует таблицу, статистику и открытую историю при переключении настроек', () => {
    const table = vi.spyOn(tables, 'resultTables');
    const stats = vi.spyOn(statistics, 'ratingStatisticsContent');
    const history = vi.spyOn(journal, 'historyPanel');
    app.button('[data-panel-group="history"]').click();
    table.mockClear();
    stats.mockClear();
    history.mockClear();
    for (let i = 0; i < 20; i++) app.button('[data-panel-group="settings"]').click();
    expect(table).not.toHaveBeenCalled();
    expect(stats).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
    app.change('rating-method', 'uniform');
    expect(table).toHaveBeenCalledOnce();
    expect(stats).toHaveBeenCalledOnce();
    expect(history).not.toHaveBeenCalled();
  });

  function resize(innerWidth: number): void {
    Object.assign(window, { innerWidth });
    window.dispatchEvent(new Event('resize'));
  }

  it.each([
    ['settings', 'open-settings'],
    ['statistics', 'open-statistics'],
    ['distribution', 'open-rating-distribution'],
  ])('закрывает мобильное окно %s при переходе от 900 к 901 пикселю', (name, action) => {
    const width = window.innerWidth;
    try {
      resize(900);
      const toggle = app.button(`[data-action="${action}"]`);
      const dialog = app.root.querySelector<HTMLDialogElement>(`#mobile-${name}-dialog`)!;
      const panel = app.root.querySelector('#app-settings-panel')!;
      toggle.click();
      expect(dialog.open).toBe(true);
      resize(901);
      expect(dialog.open).toBe(false);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(app.root.querySelector('.app-shell > #app-settings-panel')).toBe(panel);
    } finally {
      resize(width);
    }
  });

  it('скрывает старую оценку только в узком результате и запоминает ручное включение', () => {
    const width = window.innerWidth;
    const toggle = () => app.root.querySelector<HTMLInputElement>('[name="display-field"][value="userScore"]')!;
    try {
      resize(900);
      expect(toggle().checked).toBe(false);
      expect(app.root.querySelector('.result-score-column, .result-table [data-card-field="userScore"]')).toBeNull();
      expect(app.root.querySelector('.result-new-score-column')).not.toBeNull();
      resize(901);
      expect(app.root.querySelector('.result-score-column')).not.toBeNull();
      resize(360);
      app.button('nav [data-screen="selection"]').click();
      expect(toggle().checked).toBe(true);
      app.button('nav [data-screen="result"]').click();
      expect(toggle().checked).toBe(false);
      app.button('[data-action="open-settings"]').click();
      toggle().click();
      expect(app.root.querySelectorAll('.result-table [data-card-field="userScore"]')).toHaveLength(4);
      app.button('#mobile-settings-dialog [data-close-settings]').click();
      resize(1024);
      toggle().click();
      expect(app.root.querySelector('.result-score-column')).toBeNull();
      resize(360);
      expect(toggle().checked).toBe(true);
      expect(app.root.querySelector('.result-score-column')).not.toBeNull();
    } finally {
      resize(width);
    }
  });

  it('применяет настройки колонок, сохраняя прокрутку таблицы и диаграмму', () => {
    const previousTable = app.root.querySelector<HTMLElement>('.result-table-wrap')!;
    const chart = app.root.querySelector('.rating-distribution')!;
    previousTable.scrollLeft = 96;
    app.button('[data-panel-group="settings"]').click();
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="userScore"]')!.click();
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="communityScore"]')!.click();
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="russianTitle"]')!.click();
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="shikimoriLink"]')!.click();
    expect(app.root.querySelector('.result-table thead')!.querySelectorAll('th')).toHaveLength(5);
    expect(
      app.root.querySelector(
        '[data-card-field="russianTitle"], [data-card-field="userScore"], [data-card-field="communityScore"]',
      ),
    ).toBeNull();
    expect(app.root.querySelectorAll('[data-card-field="originalTitle"]')).toHaveLength(4);
    expect(app.root.querySelector('.result-names a')).toBeNull();
    const updatedTable = app.root.querySelector<HTMLElement>('.result-table-wrap')!;
    expect(updatedTable).not.toBe(previousTable);
    expect(updatedTable.scrollLeft).toBe(96);
    expect(app.root.querySelector('.rating-distribution')).toBe(chart);
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="shikimoriLink"]')!.click();
    expect(app.root.querySelectorAll('.highlight-result-links .result-names a')).toHaveLength(4);
  });

  it('показывает оригинальное название один раз, если русского перевода нет', async () => {
    const collection = app.store.get('ratings')!;
    const anime = collection.works.find((item) => item.id === app.ids[0])!;
    anime.russian = null;
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    const row = app.root.querySelector('[data-ordered-id="' + app.ids[0] + '"]')!;
    expect(row.querySelector('[data-card-field="russianTitle"]')).toBeNull();
    expect(row.querySelectorAll('[data-card-field="originalTitle"]')).toHaveLength(1);
    expect(row.querySelector('[data-card-field="originalTitle"]')!.textContent).toBe(anime.name);
  });
});

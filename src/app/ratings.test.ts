// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { RATING_DEFAULTS } from '../config/ratings';
import { RESULT_RATING_DRAG } from '../config/interface';
import { LIST_FIXTURE } from './list-fixture';
import { createCollection } from '../entities/collection/collection';
import type { Collection } from '../entities/collection/model';
import { fixedRatingCutoffs, presetRatingCutoffs, ratingAssignments, scaleFromCutoffs } from '../entities/collection/ratings';
import type { ListMetadataSource } from '../integrations/list-source';
import { demoSource } from '../integrations/demo';
import { ImportError } from '../integrations/shikimori-data';
import { PairwiseSorterEngine } from '../entities/sorting/engine';
import { BrowserCollectionStore } from '../storage/collection-store';
import { BrowserSelectionStore } from '../storage/selection-store';
import { parseCollectionBackup, serializeCollectionBackup } from '../storage/collection-backup';
import { mountApp } from './mount-app';

let root: HTMLElement;
let store: BrowserCollectionStore;
let database: IDBFactory;
let persisted: Promise<unknown> | undefined;
let storage: Pick<Storage, 'getItem' | 'setItem'>;
let ids: string[];
let groups: string[][];

const lookupProfile = vi.fn<ListMetadataSource['lookupProfile']>();
const loadExport = vi.fn<ListMetadataSource['loadExport']>();

beforeEach(async () => {
  const values = new Map<string, string>();
  storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
  database = new IDBFactory();
  persisted = undefined;
  store = await BrowserCollectionStore.open(database);
  const snapshot = structuredClone(LIST_FIXTURE);
  snapshot.profile = { id: '42', nickname: 'ratings-user', source: 'shikimori', url: 'https://shikimori.io/ratings-user' };
  lookupProfile.mockReset().mockResolvedValue({ ...snapshot.profile, nickname: 'Ratings.User' });
  loadExport.mockReset().mockResolvedValue('[]');
  snapshot.works = snapshot.works.map(anime => ({ ...anime, coverUrl: null, kind: 'tv' }));
  ids = snapshot.entries.slice(0, 4).map(entry => entry.workId);
  groups = [[ids[0]!], [ids[1]!, ids[2]!], [ids[3]!]];
  const collection = createCollection(snapshot, ids, 'ratings');
  setOrder(collection, groups);
  expect(await store.set(collection)).toBe('saved');
  await startApp();
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.removeItem('docchirank.rating-distribution-opened');
  localStorage.removeItem('docchirank.rating-center-used');
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('границы оценок результата', () => {
  it('загружает свежий список и экспортирует только оценки последнего применённого набора', async () => {
    const collection = store.get('ratings')!;
    collection.ratingSetIds = ids.slice(0, 3);
    collection.selectedIds = [ids[3]!];
    expect(await store.set(collection)).toBe('saved');
    await startApp();
    localStorage.removeItem('docchirank.shikimori-download-notice-seen');
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:shikimori-export');
    const row = { target_id: Number(ids[0]), target_type: 'Anime', target_title: 'Аниме', score: 0,
      status: 'completed', rewatches: 2, episodes: 12, text: 'Заметка' };
    const untouched = { ...row, target_id: Number(ids[3]), score: 1 };
    loadExport.mockResolvedValueOnce(JSON.stringify([row, untouched]));
    const buttons = root.querySelectorAll<HTMLButtonElement>('[data-action="export-shikimori-json"]');
    expect([...buttons].map(button => [button.classList.contains('primary'), button.disabled])).toEqual([[true, false], [true, false]]);
    expect(root.querySelector('.result-actions [data-action="undo-comparison"]')).toBeNull();
    expect(root.querySelector('.result-actions [data-action="export-shikimori-json"]')).toBe(buttons[1]);
    buttons[1]!.click();
    const dialog = document.querySelector<HTMLDialogElement>('.shikimori-export-dialog')!;
    const form = dialog.querySelector<HTMLFormElement>('#shikimori-export-file-form')!;
    const downloadButton = dialog.querySelector<HTMLButtonElement>('button[form="shikimori-export-file-form"]')!;
    const notice = dialog.querySelector<HTMLElement>('.shikimori-download-overlay')!;
    const exportLink = dialog.querySelector<HTMLAnchorElement>('#shikimori-export-source')!;
    const importLink = dialog.querySelector<HTMLAnchorElement>('#shikimori-export-import')!;
    const steps = dialog.querySelectorAll('.shikimori-export-steps > li');
    expect(dialog.querySelector('[aria-current="step"]')).toBe(steps[0]);
    expect(steps).toHaveLength(4);
    expect(exportLink.hidden || importLink.hidden).toBe(false);
    expect(exportLink.getAttribute('aria-disabled')).toBe('true');
    expect(exportLink.hasAttribute('href')).toBe(false);
    expect(importLink.hasAttribute('href')).toBe(false);
    expect(downloadButton.disabled).toBe(true);
    const warning = form.querySelector<HTMLElement>('.shikimori-export-warning')!;
    await vi.waitFor(() => expect(downloadButton.disabled).toBe(false));
    expect(lookupProfile).toHaveBeenCalledWith('ratings-user', { signal: expect.any(AbortSignal) });
    expect(loadExport).toHaveBeenCalledExactlyOnceWith('Ratings.User', 'anime', { signal: expect.any(AbortSignal) });
    expect(exportLink.href).toBe('https://shikimori.io/Ratings.User/list_export/animes.json');
    expect(form.querySelector('details')?.open).toBe(false);
    expect(dialog.querySelector('#shikimori-export-file-status')?.textContent).toBe('Список был загружен автоматически из Shikimori');
    expect(form.querySelector('input')?.files?.length).toBe(0);
    expect(warning.hidden).toBe(false);
    expect(dialog.querySelector('[aria-current="step"]')).toBe(steps[2]);
    expect(Array.from(dialog.querySelectorAll('[data-complete]'))).toEqual([steps[0], steps[1]]);
    expect(Array.from(warning.querySelectorAll('li'), item => item.textContent)).toEqual(['Ковбой Бибоп', 'Врата Штейна']);
    expect(download).not.toHaveBeenCalled();
    expect(importLink.getAttribute('aria-disabled')).toBe('true');
    expect(notice.hidden).toBe(true);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    vi.useFakeTimers();
    downloadButton.click();
    form.requestSubmit();
    expect(notice.hidden).toBe(false);
    expect(downloadButton.disabled).toBe(true);
    expect(download).not.toHaveBeenCalled();
    expect(importLink.getAttribute('aria-disabled')).toBe('true');

    await vi.advanceTimersByTimeAsync(4_999);
    expect(notice.hidden).toBe(false);
    expect(download).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(download).toHaveBeenCalledOnce();
    expect(notice.hidden).toBe(true);
    expect((download.mock.contexts[0] as HTMLAnchorElement).download).toBe('Ratings.User_animes-docchirank.json');
    const [blob] = createUrl.mock.calls[0]!;
    expect(blob).toBeInstanceOf(Blob);
    const [existing, outsideSet, ...added] = JSON.parse(await (blob as Blob).text());
    expect(existing).toEqual({ ...row, text: 'Заметка\nDocchiRank: 1;', score: grades()[ids[0]!] });
    expect(outsideSet).toEqual(untouched);
    expect(added).toHaveLength(2);
    expect(added[0]).toEqual({ target_id: 1, target_type: 'Anime', target_title: 'Cowboy Bebop', target_title_ru: 'Ковбой Бибоп',
      score: grades()['1'], status: 'planned', episodes: 0, rewatches: 0, text: 'DocchiRank: 3;' });
    expect(importLink.hasAttribute('aria-disabled')).toBe(false);
    expect(importLink.href).toBe('https://shikimori.io/Ratings.User/list_imports/new');
    expect(Array.from(dialog.querySelectorAll('[aria-current="step"]'))).toEqual([steps[3]]);
    expect(Array.from(dialog.querySelectorAll('[data-complete]'))).toEqual([steps[0], steps[1], steps[2]]);
    expect(localStorage.getItem('docchirank.shikimori-download-notice-seen')).toBe('1');

    const ranks = dialog.querySelector<HTMLInputElement>('#export-ranks')!;
    expect(ranks.checked).toBe(true);
    ranks.click();
    downloadButton.click();
    expect(JSON.parse(await (createUrl.mock.calls[1]![0] as Blob).text())[0].text).toBe(row.text);
    expect(notice.hidden).toBe(true);
    expect(download).toHaveBeenCalledTimes(2);

    random.mockReturnValue(0.199);
    downloadButton.click();
    expect(notice.hidden).toBe(false);
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(dialog.open).toBe(false);
    await vi.runOnlyPendingTimersAsync();
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('при сетевом отказе открывает ручной выбор и готовит выбранный JSON', async () => {
    loadExport.mockRejectedValueOnce(new ImportError('network', 'Сетевая ошибка.'));
    button('[data-action="export-shikimori-json"]').click();
    const dialog = document.querySelector<HTMLDialogElement>('.shikimori-export-dialog')!;
    const manual = dialog.querySelector('details')!;
    const input = manual.querySelector<HTMLInputElement>('[type="file"]')!;
    const downloadButton = dialog.querySelector<HTMLButtonElement>('button[form="shikimori-export-file-form"]')!;
    await vi.waitFor(() => expect(manual.open).toBe(true));
    expect(downloadButton.disabled).toBe(true);

    const files = new DataTransfer();
    files.items.add(new File(['[]'], 'backup_animes.json'));
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(downloadButton.disabled).toBe(false));
    expect(dialog.querySelector('[aria-current="step"]')?.textContent).toContain('Скачать обновлённые оценки');
    expect(dialog.querySelector('#shikimori-export-file-status')?.hasAttribute('hidden')).toBe(true);
  });

  it('при смене ника отменяет загрузку и не готовит поздний ответ прежнего профиля', async () => {
    let finishExport!: (contents: string) => void;
    loadExport.mockImplementationOnce(() => new Promise(resolve => { finishExport = resolve; }));
    button('[data-action="export-shikimori-json"]').click();
    const form = document.querySelector<HTMLFormElement>('#shikimori-export-profile-form')!;
    const link = document.querySelector<HTMLAnchorElement>('#shikimori-export-source')!;
    const input = form.querySelector('input')!;
    await vi.waitFor(() => expect(loadExport).toHaveBeenCalledOnce());
    expect(link.hasAttribute('href')).toBe(true);
    const signal = loadExport.mock.calls[0]![2]!.signal!;
    const steps = form.closest('ol')!;
    expect(steps.querySelector('[aria-current="step"]')).toBe(steps.children[1]);

    lookupProfile.mockRejectedValueOnce(new ImportError('not-found', 'Профиль не найден.'));
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', 'https://shikimori.io/missing/');
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
    expect(input.value).toBe('missing');
    expect(signal.aborted).toBe(true);
    finishExport('[]');
    expect(link.hidden).toBe(false);
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(steps.querySelector('[aria-current="step"]')).toBe(steps.children[0]);
    form.requestSubmit();
    await vi.waitFor(() => expect(form.querySelector('[role="status"]')?.textContent).toBe('Профиль не найден.'));
    expect(lookupProfile).toHaveBeenLastCalledWith('missing', { signal: expect.any(AbortSignal) });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(link.hasAttribute('href')).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('button[form="shikimori-export-file-form"]')!.disabled).toBe(true);
  });

  it('начинает с колокола вокруг 6 и сохраняет ручные оценки при повторном открытии', async () => {
    const original = store.get('ratings')!;
    expect(Object.keys(grades())).toHaveLength(4);
    expect(root.querySelector('#mobile-distribution-dialog [name="rating-method"]')).toBeNull();
    expect(root.querySelector('.filter-panel .rating-editor')).not.toBeNull();
    expect(root.querySelector('[name="rating-position-range"], .rating-gap')).toBeNull();
    const method = root.querySelector<HTMLSelectElement>('[name="rating-method"]')!;
    expect(Array.from(method.options, option => option.value)).toEqual(['manual', 'uniform', 'bell']);
    expect(method.value).toBe('bell');
    expect(root.querySelector<HTMLSelectElement>('[name="rating-center"]')!.value).toBe('6');
    const writes = vi.mocked(store.set).mock.calls.length;
    expect(writes).toBe(1);
    button('[data-panel-group="distribution"]').click();
    button('[data-panel-group="distribution"]').click();
    expect(vi.mocked(store.set).mock.calls).toHaveLength(writes);
    expect(Array.from(root.querySelectorAll('.filter-panel h2'), item => item.textContent!.trim()))
      .toEqual(['Распределение оценок', 'Статистика', 'Настройки', 'История сравнений']);
    expect(root.querySelector<HTMLElement>('#panel-display-options')!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(true);
    expect(root.querySelector('.result-table thead')!.querySelectorAll('th')).toHaveLength(7);
    expect(root.querySelector('.result-table select')).toBeNull();
    expect(root.querySelectorAll('.result-score-badge')).toHaveLength(4);
    expect(root.querySelectorAll('.result-review-button.primary')).toHaveLength(4);

    change('rating-method', 'bell');
    change('rating-center', '10');
    moveBoundary(8, 1);
    expect(root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe('manual');
    moveBoundary(7, 3);
    moveBoundary(9, 0);
    expect(grades()).toEqual({ [ids[0]!]: 9, [ids[1]!]: 8, [ids[2]!]: 8, [ids[3]!]: 7 });
    expect(Array.from(root.querySelectorAll('[data-result-score]'), item => item.getAttribute('data-result-score'))).toEqual(['10', '9', '8', '7', '6', '5', '4', '3', '2', '1']);
    expect(root.querySelectorAll('[data-result-body="8"] tr')).toHaveLength(2);
    expect(button('[data-result-fold="8"]').textContent).toContain('Отлично');
    button('[data-result-fold="8"]').click();
    moveBoundary(6, 3);
    expect(button('[data-result-fold="8"]').getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelectorAll('[data-result-body="8"][hidden]')).toHaveLength(2);
    moveBoundary(6, 4);
    expect(Array.from(root.querySelectorAll('[data-ordered-id]'), row => row.getAttribute('data-ordered-id'))).toEqual(ids);
    expect(store.get('ratings')!.session).toEqual(original.session);
    expect(store.get('ratings')!.entries).toEqual(original.entries);
    const backup = parseCollectionBackup(serializeCollectionBackup(store.get('ratings')!));
    expect(backup.ratings).toEqual(store.get('ratings')!.ratings);
    await startApp();
    expect(vi.mocked(store.set)).not.toHaveBeenCalled();
    expect(root.querySelectorAll('.result-rank-group tr')).toHaveLength(4);
    expect(grades()[ids[3]!]).toBe(7);
  });

  it('независимо раскрывает жанры и темы и сохраняет состояние диаграммы в мобильном окне', async () => {
    const collection = store.get('ratings')!;
    const tags = Array.from({ length: 7 }, (_, index) => ({ id: String(index + 1), name: `Тег ${index + 1}` }));
    collection.works[0]!.genres = tags;
    collection.works[0]!.themes = tags.slice(0, 6);
    expect(await store.set(collection)).toBe('saved');
    await startApp();

    const panel = '#panel-statistics-options';
    const mobile = '#mobile-statistics-dialog';
    const counts = (host: string) => Array.from(root.querySelectorAll(`${host} .tag-movers`), list => list.children.length);
    expect(counts(panel)).toEqual([5, 5]);
    button(`${panel} [data-panel-group="ratingChart"]`).click();
    button(`${panel} [data-panel-group="moreGenres"]`).click();
    expect(counts(panel)).toEqual([7, 5]);
    button(`${panel} [data-panel-group="rankedGenres"]`).click();
    expect(counts(panel)).toEqual([5]);
    button(`${panel} [data-panel-group="rankedGenres"]`).click();
    button('[data-action="open-statistics"]').click();
    expect(root.querySelector(`${mobile} .rating-change-chart`)).toBeNull();
    button(`${mobile} [data-panel-group="moreThemes"]`).click();
    expect(counts(mobile)).toEqual([7, 6]);
    button(`${mobile} [data-panel-group="moreGenres"]`).click();
    button(`${mobile} [data-panel-group="ratingChart"]`).click();
    expect(counts(mobile)).toEqual([5, 6]);
    expect(root.querySelector(`${mobile} .rating-change-chart`)).not.toBeNull();
  });

  it('обновляет цвета и статистику по старым оценкам после ручной правки', async () => {
    const collection = store.get('ratings')!;
    collection.entries.find(entry => entry.workId === ids[0])!.originalScore = null;
    collection.entries.find(entry => entry.workId === ids[1])!.originalScore = 4;
    for (const work of collection.works) {
      if (ids.slice(0, 3).includes(work.id)) work.genres = [{ id: '1', name: 'Драма' }];
      if (work.id === ids[3]) {
        work.genres = [{ id: '2', name: 'Комедия' }];
        work.themes = [{ id: '1', name: 'Школа' }];
      }
    }
    expect(await store.set(collection)).toBe('saved');
    await startApp();

    change('rating-method', 'bell');
    change('rating-center', '10');
    moveBoundary(8, 1);
    moveBoundary(7, 3);
    moveBoundary(9, 0);
    const color = (id: string) => root.querySelector<HTMLElement>(`[data-ordered-id="${id}"] .result-score-badge`)?.dataset.ratingChange;
    const count = (change: string) => Number(root.querySelector(`.rating-change-column[data-rating-change="${change}"] .rating-change-count`)?.textContent ?? 0);
    expect(ids.map(color)).toEqual(['new', '2', '0', '-2']);
    expect(['new', '2', '0', '-2'].map(count)).toEqual([1, 1, 1, 1]);
    const movers = (panel: Element) => Array.from(panel.querySelectorAll('.rating-movers li'),
      row => row.textContent?.trim().replace(/\s+/g, ' '));
    expect(movers(root.querySelector('#panel-statistics-options')!)).toEqual([
      'Врата Штейна 4 → 8 +4', 'Унесённые призраками 9 → 7 -2',
      'Драма (2) №2 → №1 +1', 'Комедия (1) №1 → №2 -1', 'Школа (1) №1 → №1 0',
    ]);

    button('[data-panel-group="ratingLosses"]').click();
    expect(root.querySelectorAll('#panel-statistics-options .rating-mover-link')).toHaveLength(1);
    button('[data-panel-group="ratingLosses"]').click();
    button('#panel-statistics-options .rating-mover-link').click();
    expect(document.activeElement?.getAttribute('data-ordered-id')).toBe(ids[1]);
    moveBoundary(7, 4);
    expect(color(ids[3]!)).toBe('-1');
    expect([count('-2'), count('-1'), count('new')]).toEqual([0, 1, 1]);
    button('[data-result-fold="8"]').click();
    button('[data-action="open-statistics"]').click();
    const statistics = root.querySelector<HTMLDialogElement>('#mobile-statistics-dialog')!;
    expect(statistics.open).toBe(true);
    expect(statistics.querySelector('.rating-change-chart')).not.toBeNull();
    expect(movers(statistics)).toContain('Унесённые призраками 9 → 8 -1');
    expect(movers(statistics)).toContain('Драма (2) №2 → №1 +1');
    const row = root.querySelector<HTMLElement>(`[data-ordered-id="${ids[3]}"]`)!;
    const scroll = vi.spyOn(row, 'scrollIntoView');
    statistics.querySelectorAll<HTMLButtonElement>('.rating-mover-link')[1]!.click();
    expect(statistics.open).toBe(false);
    expect(row.closest('tbody')!.hidden).toBe(false);
    expect(document.activeElement).toBe(row);
    expect(scroll).toHaveBeenCalledOnce();
    button('[data-panel-group="statistics"]').click();
    expect(root.querySelector<HTMLElement>('#panel-statistics-options')!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('#panel-distribution-options')!.hidden).toBe(false);
  });

  it('сворачивает распределение, сохраняя способ и оценки при переходах между вкладками', () => {
    change('rating-method', 'uniform');
    const before = store.get('ratings')!.ratings;
    button('[data-panel-group="distribution"]').click();
    expect(root.querySelector<HTMLElement>('#panel-distribution-options')!.hidden).toBe(true);
    button('[data-screen="selection"]').click();
    button('[data-screen="result"]').click();
    expect(root.querySelector<HTMLElement>('#panel-distribution-options')!.hidden).toBe(true);
    expect(store.get('ratings')!.ratings).toEqual(before);
    button('[data-panel-group="distribution"]').click();
    expect(root.querySelector<HTMLElement>('#panel-distribution-options')!.hidden).toBe(false);
    expect(root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe('uniform');
  });

  it('без прежних опор назначает колокол с центром 6 без предупреждения', async () => {
    rateAll(3);
    await persisted;
    const collection = store.get('ratings')!;
    collection.ratingTransition = { scores: grades(), changedIds: [...ids] };
    expect(await store.set(collection)).toBe('saved');
    await startApp();
    await persisted;

    const singletonGroups = ids.map(id => [id]);
    const expected = scaleFromCutoffs(singletonGroups, presetRatingCutoffs(singletonGroups, 'bell', 6));
    expect(store.get('ratings')!.ratings).toEqual(expected);
    expect(store.get('ratings')!.orderedIds).toEqual(ids);
    expect(store.get('ratings')!.ratingTransition).toBeUndefined();
    expect(root.querySelector('.rating-reevaluation-dialog')).toBeNull();
    expect(root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe('bell');
    expect(root.querySelector<HTMLSelectElement>('[name="rating-center"]')!.value).toBe('6');
    expect(button('[data-action="export-shikimori-json"]').disabled).toBe(false);
  });

  it('открывает одно действие для пересчёта только конфликтующих оценок', async () => {
    prepareRatingDrag();
    await persisted;
    const collection = store.get('ratings')!;
    const originalGrades = grades();
    const [first, second, third, last] = ids as [string, string, string, string];
    const newOrder = [first, third, second, last];
    setOrder(collection, newOrder.map(id => [id]));
    collection.ratingTransition = { scores: originalGrades, changedIds: [] };
    expect(await store.set(collection)).toBe('saved');
    await startApp();

    const dialog = root.querySelector<HTMLDialogElement>('.rating-reevaluation-dialog')!;
    expect(dialog.open).toBe(true);
    const titles = [third, second].map(id => collection.works.find(work => work.id === id)!.russian);
    expect([...dialog.querySelectorAll('li')].map(item => item.textContent)).toEqual(titles);
    expect(dialog.querySelectorAll('button')).toHaveLength(1);
    expect(button('[data-action="export-shikimori-json"]').disabled).toBe(true);
    button('[data-action="reevaluate-ratings"]').click();
    await persisted;

    expect(root.querySelector('.rating-reevaluation-dialog')).toBeNull();
    expect(store.get('ratings')!.orderedIds).toEqual(newOrder);
    expect(store.get('ratings')!.ratingTransition).toBeUndefined();
    expect(grades()).toEqual({ [first]: originalGrades[first], [third]: 10, [second]: 10, [last]: originalGrades[last] });
    expect(button('[data-action="export-shikimori-json"]').disabled).toBe(false);
  });

  it('отдельно открывает мобильное распределение, применяет центр и запоминает открытие', async () => {
    const shell = root.querySelector('.app-shell')!;
    const toggle = button('#mobile-distribution-toggle');
    const dialog = root.querySelector<HTMLDialogElement>('#mobile-distribution-dialog')!;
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
    expect(Object.values(grades())).toEqual([10, 10, 10, 10]);
    dialog.querySelector('button')!.click();
    expect(dialog.open).toBe(false);

    await startApp();
    expect(root.querySelector('.app-shell')!.classList.contains('distribution-unseen')).toBe(false);
    expect(root.querySelector('.app-shell')!.classList.contains('rating-center-unseen')).toBe(false);
  });

  it('перемещает границы между бывшими членами группы и объединяет одинаковые баллы в таблицу', () => {
    rateAll(7);
    moveBoundary(8, 2);
    expect(grades()).toEqual({ [ids[0]!]: 9, [ids[1]!]: 9, [ids[2]!]: 7, [ids[3]!]: 7 });
    expect(root.querySelectorAll('[data-result-body="9"] tr')).toHaveLength(2);
    moveBoundary(2, 2);
    expect(grades()).toEqual({ [ids[0]!]: 9, [ids[1]!]: 9, [ids[2]!]: 2, [ids[3]!]: 2 });
    moveBoundary(1, 0);
    expect(Object.values(grades())).toEqual([1, 1, 1, 1]);
    expect(root.querySelectorAll('.result-table')).toHaveLength(1);
    expect(root.querySelectorAll('.result-rank-group tr')).toHaveLength(4);
    expect(Array.from(root.querySelectorAll<HTMLTableCellElement>('.result-rank'), cell => [cell.textContent, cell.rowSpan]))
      .toEqual([['1', 1], ['2', 1], ['3', 1], ['4', 1]]);
    expect([...root.querySelectorAll('.result-score-badge')].map(badge => badge.textContent)).toEqual(['1', '1', '1', '1']);
    expect(root.querySelector('[data-distribution-score="1"]')!.getAttribute('title')).toBe('1 / 10: 4 тайтлов');
    expect(root.querySelector('[data-distribution-score="1"] .rating-bar')!.getAttribute('style')).toBe('height:100%');
  });

  it('переносит границу через несколько оценок и сохраняет места тайтлов', async () => {
    prepareRatingDrag();
    button('[data-result-fold="9"]').click();
    const before = store.get('ratings')!;
    const grip = button('[data-rating-divider="7"]');

    ratingPointer(grip, 'pointerdown', 320);
    ratingPointer(grip, 'pointermove', 170);
    expect(root.querySelector('.result-rating-drop-line')).not.toBeNull();
    expect(grades()).toEqual({ [ids[0]!]: 10, [ids[1]!]: 9, [ids[2]!]: 8, [ids[3]!]: 7 });
    ratingPointer(grip, 'pointerup', 170);
    await persisted;

    expect(grades()).toEqual({ [ids[0]!]: 10, [ids[1]!]: 7, [ids[2]!]: 7, [ids[3]!]: 7 });
    expect(store.get('ratings')!.orderedIds).toEqual(ids);
    expect(store.get('ratings')!.session).toEqual(before.session);
    expect(root.querySelectorAll('.result-table')).toHaveLength(1);
    expect(root.querySelectorAll('[data-result-score]')).toHaveLength(10);
    expect(root.querySelector('.result-rating-drop-line')).toBeNull();
  });

  it('на сенсорном экране начинает перенос только после удержания ручки', async () => {
    prepareRatingDrag();
    const grip = button('[data-rating-divider="7"]');
    vi.useFakeTimers();

    ratingPointer(grip, 'pointerdown', 320, 'touch');
    ratingPointer(grip, 'pointermove', 170, 'touch');
    ratingPointer(grip, 'pointerup', 170, 'touch');
    expect(root.querySelector('.result-rating-drop-line')).toBeNull();
    expect(grades()[ids[1]!]).toBe(9);

    ratingPointer(grip, 'pointerdown', 320, 'touch');
    vi.advanceTimersByTime(RESULT_RATING_DRAG.holdMs);
    ratingPointer(grip, 'pointermove', 170, 'touch');
    expect(root.querySelector('.result-rating-drop-line')).not.toBeNull();
    ratingPointer(grip, 'pointerup', 170, 'touch');

    vi.useRealTimers();
    await persisted;
    expect(grades()[ids[1]!]).toBe(7);
  });

  it('применяет настройки колонок, сохраняя прокрутку таблицы и диаграмму', () => {
    const previousTable = root.querySelector<HTMLElement>('.result-table-wrap')!;
    const chart = root.querySelector('.rating-distribution')!;
    previousTable.scrollLeft = 96;
    button('[data-panel-group="settings"]').click();
    root.querySelector<HTMLInputElement>('[name="display-field"][value="userScore"]')!.click();
    root.querySelector<HTMLInputElement>('[name="display-field"][value="communityScore"]')!.click();
    root.querySelector<HTMLInputElement>('[name="display-field"][value="russianTitle"]')!.click();
    root.querySelector<HTMLInputElement>('[name="display-field"][value="shikimoriLink"]')!.click();
    expect(root.querySelector('.result-table thead')!.querySelectorAll('th')).toHaveLength(5);
    expect(root.querySelector('[data-card-field="russianTitle"], [data-card-field="userScore"], [data-card-field="communityScore"]')).toBeNull();
    expect(root.querySelectorAll('[data-card-field="originalTitle"]')).toHaveLength(4);
    expect(root.querySelector('.result-names a')).toBeNull();
    const updatedTable = root.querySelector<HTMLElement>('.result-table-wrap')!;
    expect(updatedTable).not.toBe(previousTable);
    expect(updatedTable.scrollLeft).toBe(96);
    expect(root.querySelector('.rating-distribution')).toBe(chart);
    root.querySelector<HTMLInputElement>('[name="display-field"][value="shikimoriLink"]')!.click();
    expect(root.querySelectorAll('.highlight-result-links .result-names a')).toHaveLength(4);
  });

  it('показывает оригинальное название один раз, если русского перевода нет', async () => {
    const collection = store.get('ratings')!;
    const anime = collection.works.find(item => item.id === ids[0])!;
    anime.russian = null;
    expect(await store.set(collection)).toBe('saved');
    await startApp();
    const row = root.querySelector('[data-ordered-id="' + ids[0] + '"]')!;
    expect(row.querySelector('[data-card-field="russianTitle"]')).toBeNull();
    expect(row.querySelectorAll('[data-card-field="originalTitle"]')).toHaveLength(1);
    expect(row.querySelector('[data-card-field="originalTitle"]')!.textContent).toBe(anime.name);
  });

  it('применяет пресеты по выбору способа к раздельным местам', () => {
    const before = store.get('ratings')!.ratings;
    change('rating-method', 'manual');
    expect(store.get('ratings')!.ratings).toEqual(before);
    for (const preset of ['uniform', 'bell']) {
      change('rating-method', preset);
      expect(root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe(preset);
      expect(Object.keys(grades())).toHaveLength(4);
    }
  });

  it('меняет центр колокола, а переключение на ручной режим сохраняет оценки', () => {
    expect(root.querySelector<HTMLSelectElement>('[name="rating-center"]')!.value).toBe('6');
    change('rating-method', 'bell');
    change('rating-center', '3');
    const lower = Object.values(grades()).reduce((sum, score) => sum + score, 0);
    change('rating-center', '8');
    expect(Object.values(grades()).reduce((sum, score) => sum + score, 0)).toBeGreaterThan(lower);
    expect(grades()[ids[1]!]).toBe(grades()[ids[2]!]);
    change('rating-method', 'uniform');
    const uniform = store.get('ratings')!.ratings;
    change('rating-method', 'manual');
    expect(store.get('ratings')!.ratings).toEqual(uniform);
    expect(root.querySelector('[name="rating-center"]')).toBeNull();
    change('rating-method', 'bell');
    change('rating-center', '1');
    expect(Object.values(grades())).toEqual([1, 1, 1, 1]);
  });

  it('оставляет незавершённый результат без редактора границ', async () => {
    const collection = store.get('ratings')!;
    const item = (id: string) => ({ id, title: id, userScore: 8, communityScore: 8 });
    const engine = new PairwiseSorterEngine({ known: [[item(ids[0]!)]], pending: ids.slice(1).map(item) });
    collection.session = engine.getState();
    collection.orderedIds = engine.getView().orderedGroups.flat();
    collection.ratings = { topScore: null, boundaries: [] };
    expect(await store.set(collection)).toBe('saved');
    document.body.innerHTML = '<div id="app"></div>';
    root = document.querySelector<HTMLElement>('#app')!;
    mountApp(root, { demo: demoSource, shikimori: { load: vi.fn(), enrich: vi.fn(), lookupProfile, loadExport } }, store);
    button('[data-action="resume-selection"]').click();
    button('[data-screen="result"]').click();
    expect(root.querySelector('h1')!.textContent).toBe('Промежуточный рейтинг');
    const exports = root.querySelectorAll<HTMLButtonElement>('[data-action="export-shikimori-json"]');
    expect([...exports].map(button => button.disabled)).toEqual([true, true]);
    expect(root.querySelector('[name="rating-method"], [data-rating-divider]')).toBeNull();
    expect(button('#mobile-distribution-toggle').hidden).toBe(true);
    expect(root.querySelector('.rating-gap')).toBeNull();
    expect(store.get('ratings')!.ratings.topScore).toBeNull();
  });

  it('завершает перенос оценок при открытии коллекции и назначает больший соседний балл', async () => {
    const collection = store.get('ratings')!;
    const added = collection.entries.slice(4, 6).map(entry => entry.workId);
    const oldScores = { [ids[0]!]: 9 as const, [ids[1]!]: 7 as const, [ids[2]!]: 7 as const, [ids[3]!]: 7 as const };
    collection.ratings = scaleFromCutoffs(groups, { 10: 0, 9: 1, 8: 1, 7: 4, 6: 4, 5: 4, 4: 4, 3: 4, 2: 4 });
    collection.ratingTransition = { scores: oldScores, changedIds: added };
    setOrder(collection, [[ids[0]!], [added[0]!], [added[1]!], ...groups.slice(1)]);
    expect(await store.set(collection)).toBe('saved');
    await startApp();
    expect(store.get('ratings')!.ratingTransition).toBeUndefined();
    expect(grades()).toEqual({ ...oldScores, [added[0]!]: 9, [added[1]!]: 9 });
    expect(root.querySelector('.filter-panel [name="rating-method"]')).not.toBeNull();
  });

  it('пересматривает место двоичным поиском и сохраняет оценки остальных', async () => {
    rateAll(7);
    moveBoundary(8, 1);
    const original = store.get('ratings')!;
    const moved = ids[3]!;
    const expectedOrder = [ids[0]!, moved, ids[1]!, ids[2]!];
    for (const work of original.works) if (work.id === moved || work.id === ids[0]) work.franchise = 'same-series';
    await persisted;
    expect(await store.set(original)).toBe('saved');
    await startApp();

    button(`[data-action="reposition"][data-review-id="${moved}"]`).click();
    const session = () => store.get('ratings')!.session!;
    expect(store.get('ratings')!.ratingTransition!.scores[moved]).toBe(7);
    expect(session().input.initialOpponents).toEqual({ [moved]: ids[2] });
    const backup = parseCollectionBackup(serializeCollectionBackup(store.get('ratings')!));
    expect(backup.session!.progress.current).toEqual({ leftId: moved, rightId: ids[2] });
    expect(root.querySelector('[data-action="edit-selection"]')).toBeNull();
    button('.comparison-tools [data-screen="result"]').click();
    expect(root.querySelector('[data-action="edit-selection"]')).toBeNull();
    button('[data-action="resume-comparison"]').click();
    button('[data-action="answer"][data-answer="left"]').click();
    expect(session().progress.position.phase).toBe('binary');
    expect(session().progress.current).toEqual({ leftId: moved, rightId: ids[0] });
    for (let index = 0; index < 30; index++) {
      const current = PairwiseSorterEngine.restore(store.get('ratings')!.session).getView().current;
      if (!current) break;
      const answer = expectedOrder.indexOf(current.leftId) < expectedOrder.indexOf(current.rightId) ? 'left' : 'right';
      button(`[data-action="answer"][data-answer="${answer}"]`).click();
    }
    expect(PairwiseSorterEngine.restore(store.get('ratings')!.session).getView().status).toBe('complete');
    expect(store.get('ratings')!.ratingTransition).toBeUndefined();
    expect(store.get('ratings')!.orderedIds).toEqual(expectedOrder);
    expect(root.querySelector('[data-action="edit-selection"]')).not.toBeNull();
    expect(grades()).toEqual({ [ids[0]!]: 9, [moved]: 9, [ids[1]!]: 7, [ids[2]!]: 7 });
    expect(store.get('ratings')!.entries).toEqual(original.entries);
    moveBoundary(7, 1);
    expect(grades()[moved]).toBe(7);
  });

  it('восстанавливает оценки и ручной режим при замене коллекции резервной копией', async () => {
    change('rating-method', 'uniform');
    const replacement = store.get('ratings')!;
    const reversed = [...groups].reverse();
    setOrder(replacement, reversed);
    replacement.ratings = scaleFromCutoffs(reversed, fixedRatingCutoffs(reversed, 6));
    button('[data-screen="import"]').click();
    const input = root.querySelector<HTMLInputElement>('[name="collection-backup"]')!;
    Object.defineProperty(input, 'files', { value: [new File([serializeCollectionBackup(replacement)], 'ratings.json', { type: 'application/json' })] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => { expect(root.querySelector('.backup-preview')).not.toBeNull(); });
    button('[data-action="import-backup-replace"]').click();
    expect(root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe('manual');
    expect(Object.values(ratingAssignments(replacement.session!.progress.orderedGroups, store.get('ratings')!.ratings))).toEqual([6, 6, 6, 6]);
  });
});

/** Восстанавливает сохранённую коллекцию без сети в новом экземпляре приложения. */
async function startApp(): Promise<void> {
  await persisted;
  document.body.innerHTML = '<div id="app"></div>';
  root = document.querySelector<HTMLElement>('#app')!;
  store = await BrowserCollectionStore.open(database);
  const save = store.set.bind(store);
  vi.spyOn(store, 'set').mockImplementation(collection => persisted = save(collection));
  mountApp(root, { demo: demoSource, shikimori: { load: vi.fn(), enrich: vi.fn(), lookupProfile, loadExport } }, store, new BrowserSelectionStore(storage));
  root.querySelector<HTMLButtonElement>('[data-action="resume-selection"]')?.click();
  await vi.waitFor(() => { expect(root.querySelector('.result-table')).not.toBeNull(); });
}

/** Устанавливает готовый порядок с заданными классами равных для проверки оценивания. */
function setOrder(collection: Collection, ordered: string[][]): void {
  const engine = new PairwiseSorterEngine({ known: ordered.map(group => group.map(id => ({ id, title: id, userScore: 8, communityScore: 8 }))), pending: [] });
  collection.session = engine.getState();
  collection.orderedIds = ordered.flat();
  collection.comparisonSelection = { ids: [...collection.orderedIds], scenario: 'new' };
  collection.ratingSetIds = [...collection.orderedIds];
}

/** Возвращает сохранённые оценки по ID, независимо от их порядка в DOM. */
function grades(): ReturnType<typeof ratingAssignments> {
  const collection = store.get('ratings')!;
  return ratingAssignments(collection.orderedIds.map(id => [id]), collection.ratings);
}

/** Отправляет обычное изменение выбранного элемента управления. */
function change(name: string, value: string): void {
  const control = root.querySelector<HTMLSelectElement>(`[name="${name}"]`)!;
  control.value = value;
  control.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Перемещает границу через клавиатуру с проверкой допустимой позиции. */
function moveBoundary(score: number, position: number): void {
  for (let step = 0; step <= ids.length; step++) {
    const grip = button(`[data-rating-divider="${score}"]`);
    const current = Number(grip.dataset.ratingPosition);
    if (current === position) return;
    grip.dispatchEvent(new KeyboardEvent('keydown', {
      key: current > position ? 'ArrowUp' : 'ArrowDown', bubbles: true, cancelable: true,
    }));
  }
  throw new Error(`Не удалось переместить границу ${score} к позиции ${position}.`);
}

/** Выставляет одну оценку с помощью пресета и перемещения границы. */
function rateAll(score: number): void {
  change('rating-method', 'bell');
  change('rating-center', '10');
  if (score !== 10) moveBoundary(score, 0);
}

/** Выставляет четыре разных балла и фиксирует геометрию строк для проверки жеста. */
function prepareRatingDrag(): void {
  rateAll(10);
  moveBoundary(9, 1);
  moveBoundary(8, 2);
  moveBoundary(7, 3);
  mockRatingDragGeometry();
}

/** Фиксирует координаты допустимых промежутков для синтетического перемещения. */
function mockRatingDragGeometry(): void {
  for (const selector of ['.result-table', '.result-table-wrap']) {
    vi.spyOn(root.querySelector(selector)!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 500));
  }
  root.querySelectorAll('[data-ordered-id]').forEach((row, index) => {
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100 + index * 70, 600, 70));
  });
}

/** Имитирует основной указатель мыши или касания на ручке оценки. */
function ratingPointer(grip: HTMLElement, type: string, y: number, pointerType = 'mouse'): void {
  grip.dispatchEvent(new PointerEvent(type, {
    bubbles: true, isPrimary: true, pointerId: 1, pointerType, button: 0, clientX: 24, clientY: y,
  }));
}

/** Находит кнопку после обновления интерфейса. */
function button(selector: string): HTMLButtonElement { return root.querySelector<HTMLButtonElement>(selector)!; }

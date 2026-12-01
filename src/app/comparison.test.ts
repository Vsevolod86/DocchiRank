// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { LIST_FIXTURE } from './list-fixture';
import { demoSource } from '../integrations/demo';
import { DEMO_SNAPSHOT } from '../demo/data';
import type { ListMetadataSource } from '../integrations/list-source';
import { createCollection } from '../entities/collection/collection';
import { beginComparison } from '../entities/collection/comparison';
import { PairwiseSorterEngine } from '../entities/sorting/engine';
import { BrowserCollectionStore } from '../storage/collection-store';
import { BrowserSelectionStore } from '../storage/selection-store';
import { parseCollectionBackup, serializeCollectionBackup } from '../storage/collection-backup';
import { mountApp } from './mount-app';

let root: HTMLElement;
let store: BrowserCollectionStore;
let source: ListMetadataSource;
let values: Map<string, string>;
let database: IDBFactory;
let persisted: Promise<unknown> | undefined;
let storage: Pick<Storage, 'getItem' | 'setItem'>;

beforeEach(async () => {
  values = new Map();
  database = new IDBFactory();
  persisted = undefined;
  storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
  const snapshot = structuredClone(LIST_FIXTURE);
  snapshot.animes = snapshot.animes.slice(0, 4).map(anime => ({ ...anime, coverUrl: `https://shikimori.io/covers/${anime.id}.jpg` }));
  snapshot.entries = snapshot.entries.slice(0, 4);
  snapshot.profile = { id: '42', nickname: 'public-user', source: 'shikimori', url: 'https://shikimori.io/public-user' };
  source = {
    load: vi.fn(async () => structuredClone(snapshot)), lookupProfile: vi.fn(async () => snapshot.profile),
    enrich: vi.fn(async data => ({ snapshot: data, matched: data.animes.length, error: null })),
  };
  await startApp();
});

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('сравнение реальной коллекции', () => {
  it('сравнивает отмеченные серии целиком и разделяет их на отдельные места в результате', async () => {
    const snapshot = await source.load('public-user');
    snapshot.animes.push({ ...LIST_FIXTURE.animes[4]! });
    snapshot.entries.push({ ...LIST_FIXTURE.entries[4]! });
    snapshot.animes[3]!.communityScore = 8.72;
    snapshot.entries[3]!.originalScore = 7;
    snapshot.animes.forEach((work, index) => { work.franchise = index < 3 ? 'first-series' : 'second-series'; });
    snapshot.animes[0]!.russian = 'Январь';
    snapshot.animes[1]!.russian = 'Август';
    snapshot.animes[2]!.releaseDate = '2008';
    snapshot.animes[3]!.releaseDate = '2010-08';
    snapshot.animes[4]!.releaseDate = '2007-09-16';
    vi.mocked(source.load).mockResolvedValueOnce(snapshot);
    await importAndSelect(5);
    button('[data-screen="grouping"]').click();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('grouping');

    const groups = () => [...root.querySelectorAll<HTMLInputElement>('input[name="franchise-group"]')];
    const toggle = () => button('[data-action="toggle-franchise-groups"]').click();
    expect(groups().map(input => input.checked)).toEqual([true, true]);
    const seriesRows = [...root.querySelectorAll('#franchise-groups tbody')];
    expect(seriesRows.map(series => series.querySelectorAll('td.result-cover').length)).toEqual([2, 3]);
    const groupHeadings = () => [...root.querySelectorAll<HTMLTableCellElement>('#franchise-groups th[scope="rowgroup"]')];
    expect(groupHeadings().map(cell => cell.colSpan)).toEqual([5, 5]);
    expect(groups().every(input => input.closest('th[scope="rowgroup"]'))).toBe(true);
    const sortedTitles = [...seriesRows[1]!.querySelectorAll<HTMLInputElement>('input[name="franchise-title"]')];
    expect(sortedTitles.map(input => input.value)).toEqual([2, 1, 0].map(index => snapshot.animes[index]!.id));
    expect(seriesRows[0]?.querySelector('input[name="franchise-title"]')).toBeNull();
    const scores = (field: 'communityScore' | 'userScore') =>
      [...root.querySelectorAll(`#franchise-groups [data-card-field="${field}"]`)].map(cell => cell.textContent);
    const scoreHeaders = () => [...root.querySelectorAll('#franchise-groups .result-score-column')].map(cell => cell.textContent);
    expect(scoreHeaders()).toEqual(['Shikimori', 'Моя']);
    expect(scores('communityScore').slice(0, 2)).toEqual(['—', '8.72']);
    expect(scores('userScore').slice(0, 2)).toEqual(['—', '7']);

    button('[data-panel-group="settings"]').click();
    const userScore = () => root.querySelector<HTMLInputElement>('input[name="display-field"][value="userScore"]')!;
    userScore().click();
    expect(scoreHeaders()).toEqual(['Shikimori']);
    expect(groupHeadings().map(cell => cell.colSpan)).toEqual([4, 4]);
    expect(scores('userScore')).toEqual([]);
    userScore().click();
    expect(scoreHeaders()).toEqual(['Shikimori', 'Моя']);
    expect(root.querySelector('[data-action="answer"]')).toBeNull();
    const counts = () => [...root.querySelectorAll('[data-grouping-count]')].map(count => count.textContent);
    expect(counts()).toEqual(['2 из 2', '5 из 5']);

    toggle();
    expect(groups().map(input => input.checked)).toEqual([false, false]);
    expect(counts()).toEqual(['0 из 2', '0 из 5']);
    toggle();
    expect(groups().map(input => input.checked)).toEqual([true, true]);
    groups()[1]!.click();
    expect(groups().map(input => input.checked)).toEqual([true, false]);
    expect(counts()).toEqual(['1 из 2', '2 из 5']);

    button('[data-screen="comparison"]').click();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('comparison');
    const collection = () => store.get('shikimori:42')!;
    const included = snapshot.animes.slice(3).map(work => work.id);
    expect(collection().session?.input.pendingGroups).toEqual([included]);
    expect(collection().session?.history).toEqual([]);

    finishComparison();
    const restored = parseCollectionBackup(serializeCollectionBackup(collection()));
    expect(restored.session?.progress.orderedGroups).toContainEqual(included);
    expect(restored.session?.progress.orderedGroups).toHaveLength(4);
    const rows = [...root.querySelectorAll<HTMLTableRowElement>('[data-ordered-id]')];
    expect(rows.map(row => row.dataset.orderedId)).toEqual(restored.orderedIds);
    expect(rows.map(row => row.querySelector('.result-rank')?.textContent)).toEqual(['1', '2', '3', '4', '5']);
  });
  it('передаёт в стартовую группу только отмеченные тайтлы и сохраняет выбор при отключении группы', async () => {
    const snapshot = await source.load('public-user');
    const series = snapshot.animes.slice(0, 3);
    series.forEach(work => { work.franchise = 'example-series'; });
    vi.mocked(source.load).mockResolvedValueOnce(snapshot);
    await importAndSelect();
    button('[data-screen="grouping"]').click();

    const group = () => root.querySelector<HTMLInputElement>('input[name="franchise-group"]')!;
    const titles = () => [...root.querySelectorAll<HTMLInputElement>('input[name="franchise-title"]')];
    const titleOption = (id: string) => titles().find(input => input.value === id)!;
    const groupCount = () => root.querySelector('.franchise-group-count')?.textContent;
    const counts = () => [...root.querySelectorAll('[data-grouping-count]')].map(count => count.textContent);
    expect(titles().map(input => input.checked)).toEqual([true, true, true]);
    expect(counts()).toEqual(['1 из 1', '3 из 3']);

    titleOption(series[2]!.id).click();
    expect(counts()).toEqual(['1 из 1', '2 из 3']);
    expect(groupCount()).toBe('2 из 3');
    group().click();
    expect(titles().every(input => input.disabled)).toBe(true);
    expect(counts()).toEqual(['0 из 1', '0 из 3']);
    expect(groupCount()).toBe('0 из 3');

    group().click();
    expect(titles().every(input => !input.disabled)).toBe(true);
    expect(titleOption(series[2]!.id).checked).toBe(false);
    titleOption(series[1]!.id).click();
    expect(counts()).toEqual(['0 из 1', '0 из 3']);
    expect(groupCount()).toBe('1 из 3');
    titleOption(series[1]!.id).click();

    button('[data-action="confirm-franchise-groups"]').click();
    const input = store.get('shikimori:42')!.session!.input;
    expect(input.pendingGroups).toEqual([series.slice(0, 2).map(work => work.id)]);
    expect(input.pending).toContain(series[2]!.id);
    finishComparison();
    expect(store.get('shikimori:42')!.session!.progress.orderedGroups).toContainEqual([series[2]!.id]);
  });

  it('открывает слияние в сохранённой сессии до первого ответа и сохраняет прежний выбор группы', async () => {
    const snapshot = await source.load('public-user');
    const series = snapshot.animes.slice(2);
    const known = snapshot.animes.slice(0, 2).map(work => work.id);
    series.forEach(work => { work.franchise = 'example-series'; });
    snapshot.entries.slice(2).forEach(entry => { entry.originalScore = null; });
    const collection = createCollection(snapshot, series.map(work => work.id), 'shikimori:42');
    collection.orderedIds = known;
    const resumed = beginComparison(collection, 'add');
    const engine = PairwiseSorterEngine.restore(resumed.session);
    expect(engine.answer('skip').ok).toBe(true);
    resumed.session = engine.getState();
    await store.set(resumed);

    await startApp();
    button('[data-action="resume-selection"]').click();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('comparison');
    expect(button('[data-screen="grouping"]').disabled).toBe(false);
    button('[data-screen="selection"]').click();
    expect(root.querySelector<HTMLInputElement>('[name="comparison-scenario"]:checked')?.value).toBe('add');
    button('[data-screen="grouping"]').click();
    const group = root.querySelector<HTMLInputElement>('input[name="franchise-group"]')!;
    expect(group.checked).toBe(false);
    group.click();
    button('[data-action="confirm-franchise-groups"]').click();
    const session = store.get('shikimori:42')!.session!;
    expect(session.input.pendingGroups).toEqual([series.map(work => work.id)]);
    expect(session.input.known).toEqual(known.map(id => [id]));
    expect(session.progress.comparisonCount).toBe(0);

    button('[data-action="answer"][data-answer="left"]').click();
    expect(button('[data-screen="grouping"]').disabled).toBe(true);
    button('[data-action="undo-comparison"]').click();
    expect(button('[data-screen="grouping"]').disabled).toBe(true);
  });

  it('учитывает новый сезон из набора при слиянии в текущей сессии без ответов', async () => {
    const snapshot = await source.load('public-user');
    const series = snapshot.animes.slice(0, 2);
    series.forEach(work => { work.franchise = 'example-series'; });
    vi.mocked(source.load).mockResolvedValueOnce(snapshot);
    await importAndSelect();
    const added = () => root.querySelector<HTMLInputElement>(`input[name="anime"][value="${series[1]!.id}"]`)!;
    added().click();
    button('[data-action="start-comparison"]').click();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('comparison');

    button('[data-screen="selection"]').click();
    added().click();
    button('[data-screen="grouping"]').click();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('grouping');
    expect(root.querySelector<HTMLInputElement>('input[name="franchise-group"]')!.checked).toBe(true);
    button('[data-action="confirm-franchise-groups"]').click();
    expect(store.get('shikimori:42')!.session!.input.pendingGroups).toEqual([series.map(work => work.id)]);
  });

  it.each(['profile', 'file'] as const)('открывает новый импорт %s отдельно от сохранённого сравнения', async method => {
    const importList = method === 'profile' ? importAndSelect : importFileAndSelect;
    await importList();
    button('[data-action="start-comparison"]').click();
    button('[data-action="answer"][data-answer="left"]').click();
    await persisted;
    const saved = store.list()[0]!;
    expect(saved.session?.history).toHaveLength(1);

    button('[data-screen="import"]').click();
    await importList();
    await persisted;
    const fresh = store.list().find(collection => collection.id !== saved.id)!;
    expect(fresh.session).toBeNull();
    expect(fresh.name).toBe(`${saved.name} (2)`);
    expect(root.querySelector('[data-action="resume-comparison"]')).toBeNull();
    expect(button('[data-screen="result"]').disabled).toBe(true);
    expect(store.get(saved.id)?.session).toEqual(saved.session);

    button('[data-screen="import"]').click();
    const select = root.querySelector<HTMLSelectElement>('#resume-collection')!;
    expect(select.value).toBe(saved.id);
    button('[data-action="resume-selection"]').click();
    expect(root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(saved.session?.progress.current?.leftId);

    button('[data-screen="import"]').click();
    const choice = root.querySelector<HTMLSelectElement>('#resume-collection')!;
    choice.value = fresh.id;
    choice.dispatchEvent(new Event('change', { bubbles: true }));
    button('[data-action="resume-selection"]').click();
    button('[data-screen="comparison"]').click();
    expect(store.get(fresh.id)?.session?.history).toEqual([]);
    expect(store.get(saved.id)?.session).toEqual(saved.session);
  });

  it('выполняет ответы, пропуск и отмену с клавиатуры', async () => {
    await importAndStart();
    const session = () => store.get('shikimori:42')!.session!;

    expect(sendKey('keyup', 'ArrowLeft')).toBe(false);
    expect(sendKey('keydown', 'ArrowLeft')).toBe(true);
    expect(sendKey('keydown', 'ArrowLeft', { repeat: true })).toBe(true);
    expect(session().history).toHaveLength(0);
    expect(sendKey('keyup', 'ArrowLeft')).toBe(true);
    const beforeSkip = session();
    expect(beforeSkip.history.at(-1)?.answer).toBe('left');
    expect(pressKey(' ')).toBe(true);
    expect(session().history.at(-1)?.answer).toBe('skip');

    expect(pressKey('я', { code: 'KeyZ', ctrlKey: true })).toBe(true);
    expect(session().history.at(-1)?.type).toBe('undo');
    expect(session().progress).toEqual(beforeSkip.progress);

    expect(pressKey('ArrowRight')).toBe(true);
    expect(session().history.at(-1)?.answer).toBe('right');
    expect(pressKey('ArrowDown')).toBe(true);
    expect(session().history.at(-1)?.answer).toBe('tie');
  });

  it('показывает состав группы равных и принимает один ответ за всю сторону', async () => {
    await startSeparateDemoComparison();
    for (let count = 0; count < 3; count++) button('[data-action="answer"][data-answer="tie"]').click();
    button('[data-panel-group="settings"]').click();
    chooseGroupDisplay('list');

    const group = root.querySelector<HTMLElement>('.comparison-group')!;
    expect(group.getAttribute('aria-label')).toBe('4 тайтла на одном месте');
    expect(group.querySelectorAll('ul:not([hidden]) .comparison-group-cover img')).toHaveLength(4);
    expect(group.querySelectorAll('button')).toHaveLength(1);
    root.querySelector<HTMLInputElement>('[name="display-field"][value="russianTitle"]')!.click();
    root.querySelector<HTMLInputElement>('[name="display-field"][value="originalTitle"]')!.click();

    const groupList = root.querySelector<HTMLElement>('.comparison-group-scroll')!;
    expect(groupList.querySelectorAll('li > span.visually-hidden')).toHaveLength(4);
    groupList.focus();
    expect(pressKey('ArrowDown')).toBe(false);
    expect(root.querySelector('.comparison-progress-label strong')?.textContent).toBe('3');
    const shortcut = groupList.closest('.comparison-group')!.querySelector('[aria-keyshortcuts]')!.getAttribute('aria-keyshortcuts')!;
    expect(pressKey(shortcut)).toBe(true);
    expect(root.querySelector('.comparison-progress-label strong')?.textContent).toBe('4');
  });

  it('переключает способ показа группы и циклически меняет карточки каждые 2,5 секунды', async () => {
    await startSeparateDemoComparison();
    button('[data-action="answer"][data-answer="tie"]').click();
    const group = root.querySelector('[data-comparison-carousel]')!;
    const onLeft = group.hasAttribute('data-comparison-left');
    const slideIds = [...group.querySelectorAll<HTMLElement>('[data-carousel-work]')].map(card => card.dataset.carouselWork);
    const dates = slideIds.map(id => Date.parse(DEMO_SNAPSHOT.animes.find(work => work.id === id)!.releaseDate!));
    expect(dates[0]).toBeLessThan(dates[1]!);
    const firstWork = slideIds[0];
    button('[data-panel-group="settings"]').click();
    expect(root.querySelector<HTMLOptionElement>('select[name="comparison-group-display"] option[selected]')?.value).toBe('carousel');
    expect(group.querySelector('.comparison-carousel-pause')).not.toBeNull();

    vi.useFakeTimers();
    try {
      chooseGroupDisplay('representative');
      const manual = root.querySelector('[data-comparison-carousel]')!;
      expect(manual.querySelector('[data-carousel-slide]:not([hidden]) [data-carousel-work]')?.getAttribute('data-carousel-work')).toBe(firstWork);
      expect(manual.querySelector('.comparison-carousel-pause')).toBeNull();
      expect(manual.querySelector('.comparison-carousel-counter strong')?.textContent).toBe('2');
      vi.spyOn(manual, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 160, 250));
      for (const footer of manual.querySelectorAll('.card-meta')) {
        vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 220, 160, 20));
      }
      manual.dispatchEvent(new PointerEvent('pointerenter', { clientX: 250, pointerType: 'mouse' }));
      expect(manual.querySelector('.comparison-carousel-position')?.textContent).toBe('2');
      manual.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
      vi.advanceTimersByTime(2500);
      expect(manual.querySelector('.comparison-carousel-position')?.textContent).toBe('2');

      chooseGroupDisplay('carousel');
      const carousel = root.querySelector('[data-comparison-carousel]')!;
      const visibleWork = () => carousel.querySelector('[data-carousel-slide]:not([hidden]) [data-carousel-work]')?.getAttribute('data-carousel-work');
      expect(visibleWork()).toBe(firstWork);
      expect(carousel.querySelector('[data-carousel-slide][hidden] img')?.getAttribute('loading')).toBe('eager');
      const counter = carousel.querySelector('.comparison-carousel-counter')!;
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe('1');
      expect(counter.querySelector('strong')?.textContent).toBe('2');
      vi.advanceTimersByTime(2499);
      expect(visibleWork()).toBe(firstWork);
      vi.advanceTimersByTime(1);
      const second = visibleWork();
      expect(second).toBe(slideIds[1]);
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe('2');
      expect(counter.querySelector('strong')?.textContent).toBe('2');

      const pause = carousel.querySelector<HTMLButtonElement>('.comparison-carousel-pause')!;
      pause.click();
      vi.advanceTimersByTime(2500);
      expect(visibleWork()).toBe(second);
      pause.click();
      vi.advanceTimersByTime(2500);
      expect(visibleWork()).toBe(firstWork);

      vi.spyOn(carousel, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 160, 250));
      for (const description of carousel.querySelectorAll('.choice-description')) {
        vi.spyOn(description, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 150, 160, 100));
      }
      for (const footer of carousel.querySelectorAll('.card-meta')) {
        vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 220, 160, 20));
      }
      const point = (type: string, x: number, pointerType = 'mouse', y = 60) =>
        carousel.dispatchEvent(new PointerEvent(type, { bubbles: type === 'pointermove', clientX: x, clientY: y, pointerType }));
      point('pointerenter', 250, 'touch');
      expect(visibleWork()).toBe(firstWork);
      vi.advanceTimersByTime(1000);
      point('pointerenter', 250);
      expect(visibleWork()).toBe(second);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(true);
      vi.advanceTimersByTime(5000);
      expect(visibleWork()).toBe(second);
      point('pointermove', 105, 'mouse', 235);
      expect(visibleWork()).toBe(second);
      point('pointermove', 105, 'mouse', 195);
      expect(visibleWork()).toBe(firstWork);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(false);
      point('pointermove', 250);
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe('2');
      expect(carousel.classList.contains('is-cover-hovered')).toBe(true);
      point('pointerleave', 270);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(false);
      vi.advanceTimersByTime(2499);
      expect(visibleWork()).toBe(second);
      vi.advanceTimersByTime(1);
      expect(visibleWork()).toBe(firstWork);

      root.querySelector<HTMLElement>('.comparison-section h1')!.focus();
      expect(pressKey(onLeft ? 'ArrowLeft' : 'ArrowRight')).toBe(true);
      expect(root.querySelector('.comparison-progress-label strong')?.textContent).toBe('2');
      chooseGroupDisplay('list');
      expect(root.querySelector('[data-comparison-carousel]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('принимает стрелку сравнения с фокусом на флажке настройки', async () => {
    await importAndStart();
    button('[data-panel-group="settings"]').click();
    const checkbox = root.querySelector<HTMLInputElement>('[name="display-field"][value="status"]')!;
    checkbox.focus();

    expect(pressKey('ArrowLeft')).toBe(true);
    expect(store.get('shikimori:42')!.session!.history.at(-1)?.answer).toBe('left');
    expect(root.querySelector('.filter-panel')!.contains(document.activeElement)).toBe(false);
  });

  it('сохраняет навигацию Tab и игнорирует повтор и клавиши вне сравнения', async () => {
    await importAndStart();
    const initial = store.get('shikimori:42')!.session;
    expect(pressKey('Tab')).toBe(false);
    expect(pressKey('Tab', { shiftKey: true })).toBe(false);
    expect(pressKey('ArrowLeft', { repeat: true })).toBe(true);
    expect(store.get('shikimori:42')!.session).toEqual(initial);

    finishComparison();
    const completed = store.get('shikimori:42')!.session;
    expect(button('[data-action="undo-comparison"]').disabled).toBe(false);
    expect(pressKey('z', { ctrlKey: true })).toBe(false);
    expect(store.get('shikimori:42')!.session).toEqual(completed);

    button('[data-screen="comparison"]').click();
    expect(pressKey('Tab')).toBe(false);
  });

  it('синхронизирует настройки полей между набором и сравнением без изменения сессии', async () => {
    await importAndStart();
    expect(Array.from(root.querySelectorAll('.filter-panel h2'), heading => heading.textContent!.trim()))
      .toEqual(['Настройки', 'История сравнений']);
    expect(Array.from(root.querySelectorAll('#panel-settings-options h3'), heading => heading.textContent!.trim()))
      .toEqual(['Отображение']);
    expect(root.querySelector<HTMLElement>('#panel-settings-options')!.hidden).toBe(true);
    button('[data-panel-group="settings"]').click();
    expect(root.querySelector<HTMLElement>('#panel-settings-options')!.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('#panel-display-options')!.hidden).toBe(false);
    expect(root.querySelectorAll('[data-card-field="status"]')).toHaveLength(0);
    root.querySelector<HTMLInputElement>('[name="display-field"][value="status"]')!.click();
    expect(root.querySelectorAll('[data-card-field="status"]')).toHaveLength(2);
    const session = store.get('shikimori:42')!.session;
    root.querySelector<HTMLInputElement>('[name="display-field"][value="russianTitle"]')!.click();
    expect(root.querySelectorAll('[data-card-field="russianTitle"]')).toHaveLength(0);
    expect(root.querySelectorAll('[data-card-field="originalTitle"]')).toHaveLength(2);
    button('[data-screen="selection"]').click();
    expect(root.querySelector<HTMLInputElement>('[name="display-field"][value="russianTitle"]')!.checked).toBe(false);
    expect(root.querySelectorAll('[data-card-field="russianTitle"]')).toHaveLength(0);
    root.querySelector<HTMLInputElement>('[name="display-field"][value="userScore"]')!.click();
    root.querySelector<HTMLInputElement>('[name="display-field"][value="status"]')!.click();
    root.querySelector<HTMLInputElement>('[name="display-field"][value="shikimoriLink"]')!.click();
    button('[data-screen="comparison"]').click();
    expect(root.querySelectorAll('[data-card-field="status"], [data-card-field="userScore"], [data-card-field="shikimoriLink"]')).toHaveLength(0);
    expect(store.get('shikimori:42')!.session).toEqual(session);
  });

  it('показывает число прямых ответов и прогноз, включая пропуск и отмену', async () => {
    await importAndStart();
    const progress = () => root.querySelector('[role="progressbar"]')!;
    const initialEstimate = progress().getAttribute('aria-valuemax');
    expect(root.querySelector('.comparison-progress-label')!.textContent).toBe(`0 из ~${initialEstimate}`);
    expect(progress().getAttribute('data-progress-percent')).toBe('0%');
    button('[data-action="answer"][data-answer="left"]').click();
    expect(progress().getAttribute('aria-valuenow')).toBe('1');
    button('[data-action="answer"][data-answer="skip"]').click();
    expect(progress().getAttribute('aria-valuenow')).toBe('1');
    button('[data-action="undo-comparison"]').click();
    button('[data-action="undo-comparison"]').click();
    expect(progress().getAttribute('aria-valuenow')).toBe('0');
    expect(progress().getAttribute('aria-valuemax')).toBe(initialEstimate);
  });

  it('открывает размещённые тайтлы и возвращается к той же паре', async () => {
    await startSeparateDemoComparison();
    button('[data-action="answer"][data-answer="tie"]').click();
    const compareLeft = () => root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left');
    const left = compareLeft();
    const placed = button('.comparison-tools [data-screen="result"]');
    expect(placed.textContent).toContain('Посмотреть размещённые');
    placed.click();
    expect(root.querySelectorAll('[data-ordered-id]')).toHaveLength(2);
    button('[data-action="resume-comparison"]').click();
    expect(compareLeft()).toBe(left);
    expect(root.querySelector('.comparison-progress-label strong')?.textContent).toBe('1');
  });

  it('сохраняет свёрнутую историю после обычных ответов', async () => {
    await importAndStart();
    expect(root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(true);
    button('[data-action="answer"][data-answer="left"]').click();
    button('[data-action="answer"][data-answer="left"]').click();
    expect(root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(true);
    button('[data-panel-group="history"]').click();
    expect(root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(false);
    expect(root.querySelectorAll('.history-loser')).toHaveLength(2);
  });

  it('скачивает копию из заголовка свёрнутой истории в сравнении и результате', async () => {
    await importAndStart();
    button('[data-action="answer"][data-answer="left"]').click();
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:collection-backup');
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const selector = '.comparison-panel-history .panel-section-heading [data-action="export-collection"]';
    const shortcut = button(selector);
    expect(shortcut.getAttribute('aria-label')).toBe('Скачать историю');
    expect(shortcut.querySelector('svg')).not.toBeNull();
    shortcut.click();
    expect(root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(true);
    const [blob] = createUrl.mock.calls[0]!;
    expect(blob).toBeInstanceOf(Blob);
    const backup = parseCollectionBackup(await (blob as Blob).text());
    expect(backup.session?.history).toEqual(store.get('shikimori:42')!.session?.history);

    finishComparison();
    button(selector).click();
    expect(download).toHaveBeenCalledTimes(2);
    expect(root.querySelector('main [data-action="export-collection"]:not([hidden])')).toBeNull();
  });

  it('продолжает ту же пару после перезапуска и отменяет пропуск с восстановлением поиска', async () => {
    await importAndStart();
    button('[data-action="answer"][data-answer="left"]').click();
    const beforeSkip = store.get('shikimori:42')!.session!;
    button('[data-action="answer"][data-answer="skip"]').click();
    const skipped = store.get('shikimori:42')!.session!;
    expect(skipped.progress.current).not.toEqual(beforeSkip.progress.current);
    await startApp();
    button('[data-action="resume-selection"]').click();
    expect(store.get('shikimori:42')!.session).toEqual(skipped);
    expect(root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left') ?? null).toBe(skipped.progress.current?.leftId ?? null);
    button('[data-action="undo-comparison"]').click();
    const undone = store.get('shikimori:42')!.session!;
    expect(undone.progress).toEqual(beforeSkip.progress);
    expect(undone.history.length).toBeGreaterThan(skipped.history.length);
  });

  it('продолжает сравнение с оставшимися ответами после снятия отметки и восстановления', async () => {
    await importAndStart();
    button('[data-action="answer"][data-answer="left"]').click();
    button('[data-action="answer"][data-answer="left"]').click();
    const before = store.get('shikimori:42')!.session!;
    const [first, retained] = before.history;
    const removed = [first!.leftId, first!.rightId].find(id => id !== retained!.leftId && id !== retained!.rightId)!;

    button('[data-screen="selection"]').click();
    root.querySelector<HTMLInputElement>(`input[name="anime"][value="${removed}"]`)!.click();
    button('[data-screen="comparison"]').click();

    const collection = store.get('shikimori:42')!;
    const updated = collection.session!;
    const engine = PairwiseSorterEngine.restore(updated);
    expect(updated.input.pending).not.toContain(removed);
    expect(engine.getView().activeAnswers).toEqual([expect.objectContaining({
      type: 'reuse', leftId: retained!.leftId, rightId: retained!.rightId, answer: retained!.answer,
    })]);
    expect(root.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('1');
    expect(root.querySelector(`[data-comparison-left="${removed}"], [data-comparison-right="${removed}"]`)).toBeNull();
    expect(parseCollectionBackup(serializeCollectionBackup(collection)).session).toEqual(updated);

    await startApp();
    button('[data-action="resume-selection"]').click();
    expect(store.get(collection.id)!.session).toEqual(updated);
    expect(button('[data-action="undo-comparison"]').disabled).toBe(false);
    button('[data-action="undo-comparison"]').click();
    expect(PairwiseSorterEngine.restore(store.get(collection.id)!.session).getView().activeAnswers).toEqual([]);
  });

  it('строит реальный результат и пересматривает место, сохраняя порядок остальных и прежний журнал', async () => {
    await importAndStart();
    finishComparison();
    const completed = store.get('shikimori:42')!;
    const view = PairwiseSorterEngine.restore(completed.session).getView();
    expect([view.directComparisonCount, view.inferredComparisonCount, view.comparisonTotal]).toEqual([3, 3, 6]);
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('result');
    expect(root.querySelector('.comparison-section')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('h1'));
    expect(root.querySelectorAll('[data-ordered-id]')).toHaveLength(4);
    expect(completed.ratings.topScore).not.toBeNull();

    const saves = vi.mocked(store.set).mock.calls.length;
    button('[data-screen="comparison"]').click();
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('comparison');
    expect(root.querySelector('h1')!.textContent).toBe('Сравнение завершено');
    expect(root.querySelector('.comparison-progress-label')?.textContent).toBe('3 из 3');
    expect(root.querySelector('[role="progressbar"]')?.getAttribute('data-progress-percent')).toBe('100%');
    expect(root.querySelector('[data-action="answer"]')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('h1'));
    const result = button('.comparison-tools [data-screen="result"]');
    expect(result.textContent).toBe('К результатам');
    result.click();
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('result');
    expect(vi.mocked(store.set).mock.calls).toHaveLength(saves);
    expect(store.get('shikimori:42')).toEqual(completed);

    const moved = completed.orderedIds[0]!;
    button(`[data-action="reposition"][data-review-id="${moved}"]`).click();
    expect(store.get('shikimori:42')!.archivedSessions).toEqual([completed.session]);
    finishComparison();
    expect(store.get('shikimori:42')!.orderedIds.filter(id => id !== moved)).toEqual(completed.orderedIds.filter(id => id !== moved));
  });

  it('возвращается к паре при отмене из результата и снова открывает результат после ответа', async () => {
    await importAndStart();
    finishComparison();
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('result');
    expect(root.querySelector('[data-action="resume-comparison"]')).toBeNull();
    button('[data-action="undo-comparison"]').click();
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('comparison');
    expect(root.querySelector('[data-action="answer"]')).not.toBeNull();
    expect(document.activeElement).toBe(root.querySelector('h1'));
    finishComparison();
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('result');
  });

  it('показывает общую историю после пересмотра места и восстановления коллекции', async () => {
    await importAndStart();
    button('[data-action="answer"][data-answer="left"]').click();
    button('[data-action="answer"][data-answer="left"]').click();
    button('[data-action="undo-comparison"]').click();
    button('[data-panel-group="history"]').click();
    const beforeRevision = store.get('shikimori:42')!.session!;
    const decision = beforeRevision.history[0]!;
    const edit = `[data-action="revise-pair"][data-event-id="${decision.id}"]`;
    button(edit).click();
    expect(root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(decision.leftId);
    expect(root.querySelector('[data-comparison-right]')?.getAttribute('data-comparison-right')).toBe(decision.rightId);
    expect(button('[data-action="answer"][data-answer="left"]').disabled).toBe(true);
    expect(store.get('shikimori:42')!.session).toEqual(beforeRevision);
    button('[data-action="cancel-revision"]').click();
    expect(root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(beforeRevision.progress.current!.leftId);
    expect(store.get('shikimori:42')!.session).toEqual(beforeRevision);
    button(edit).click();
    button('[data-action="answer"][data-answer="tie"]').click();
    expect(store.get('shikimori:42')!.session!.history.at(-1)).toMatchObject({ type: 'revise', targetEventId: decision.id, answer: 'tie' });
    finishComparison();

    const first = store.get('shikimori:42')!;
    button(`[data-action="reposition"][data-review-id="${first.orderedIds[0]}"]`).click();
    const archived = root.querySelectorAll('.comparison-history-session')[1]!;
    const entries = Array.from(archived.querySelectorAll('.history-row'));
    const revised = entries.find(entry => entry.querySelector('.history-sequence')?.textContent === '1');
    expect(revised?.querySelector('.history-relation')?.textContent).toBe('=');
    const originalPair = first.session!.history[0]!;
    for (const id of [originalPair.leftId, originalPair.rightId]) {
      const anime = first.animes.find(item => item.id === id)!;
      expect([...revised!.querySelectorAll<HTMLElement>('.history-poster')].map(poster => poster.title)).toContain(anime.russian || anime.name);
    }
    expect(entries.some(entry => entry.querySelector('.history-sequence')?.textContent === '2')).toBe(false);
    expect(root.querySelector('[data-action="revise-pair"]')).toBeNull();

    finishComparison();
    await startApp();
    button('[data-action="resume-selection"]').click();
    button('[data-panel-group="history"]').click();
    const [current, restoredArchive] = root.querySelectorAll('.comparison-history-session');
    expect(current?.querySelectorAll('[data-action="revise-pair"]').length).toBeGreaterThan(0);
    expect(restoredArchive?.querySelectorAll('.history-row')).toHaveLength(entries.length);
    expect(restoredArchive?.querySelector('details, summary, [data-action="revise-pair"]')).toBeNull();

    const historyEntry = restoredArchive!.querySelector('.history-row');
    const result = root.querySelector('.ordered-result');
    const chart = root.querySelector('.rating-distribution');
    const panel = root.querySelector<HTMLElement>('.filter-panel')!;
    panel.scrollTop = 42;
    button('[data-panel-group="settings"]').click();
    expect(root.querySelectorAll('.comparison-history-session')[1]?.querySelector('.history-row')).toBe(historyEntry);
    expect(root.querySelector('.ordered-result')).toBe(result);
    expect(root.querySelector('.rating-distribution')).toBe(chart);
    expect(panel.scrollTop).toBe(42);
    expect(document.activeElement).toBe(button('[data-panel-group="settings"]'));

    button('[data-panel-group="history"]').click();
    button('[data-panel-group="history"]').click();
    expect(root.querySelectorAll('.comparison-history-session')[1]?.querySelectorAll('.history-row')).toHaveLength(entries.length);
  });

  it('открывает прежнюю пару из результата и подтверждает конфликт перед изменением журнала', async () => {
    await importAndStart();
    const collection = store.get('shikimori:42')!;
    const rankById = new Map(collection.entries.map(({ animeId }, index) => [animeId, index + 1]));
    const pending = [4, 1, 3, 2].map(rank => ({
      id: collection.entries[rank - 1]!.animeId, title: String(rank), userScore: null, communityScore: null,
    }));
    const engine = new PairwiseSorterEngine({ known: [], pending }, { strategy: 'insertion' });
    for (let step = 0; step < 10; step++) {
      const pair = engine.getView().current;
      if (!pair) break;
      expect(engine.answer(rankById.get(pair.leftId)! < rankById.get(pair.rightId)! ? 'left' : 'right').ok).toBe(true);
    }
    expect(engine.getView().status).toBe('complete');
    collection.session = engine.getState();
    collection.orderedIds = collection.session.progress.orderedIds;
    expect(await store.set(collection)).toBe('saved');

    await startApp();
    button('[data-action="resume-selection"]').click();
    button('[data-panel-group="history"]').click();
    const first = collection.session.history[0]!;
    const edit = `[data-action="revise-pair"][data-event-id="${first.id}"]`;
    button(edit).click();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('comparison');
    expect(document.activeElement?.textContent).toBe('Пересмотр ответа');
    expect(root.querySelector('[data-comparison-right]')?.getAttribute('data-comparison-right')).toBe(first.rightId);
    button('[data-action="answer"][data-answer="tie"]').click();
    expect(root.querySelector('#conflict-heading')).not.toBeNull();
    expect(store.get(collection.id)!.session).toEqual(collection.session);
    button('[data-action="cancel-revision"]').click();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('result');
    expect(store.get(collection.id)!.session).toEqual(collection.session);
    button(edit).click();
    button('[data-action="answer"][data-answer="tie"]').click();
    button('[data-action="confirm-revision"]').click();
    expect(store.get(collection.id)!.session!.history.at(-1)).toMatchObject({ type: 'revise', targetEventId: first.id, answer: 'tie' });
  });

  it('сразу открывает результат для единственного выбранного тайтла', async () => {
    await importAndStart();
    button('[data-screen="selection"]').click();
    button('[data-action="select-all"]').click();
    root.querySelector<HTMLInputElement>('[name="anime"]')!.click();
    button('[data-action="start-comparison"]').click();
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('result');
    expect(root.querySelectorAll('[data-ordered-id]')).toHaveLength(1);
    expect(root.querySelector('[data-action="answer"]')).toBeNull();
  });

  it('восстанавливает промежуточный JSON отдельной коллекцией и отклоняет повреждённый файл без потери данных', async () => {
    await importAndStart();
    button('[data-action="answer"][data-answer="tie"]').click();
    const original = store.get('shikimori:42')!;
    button('[data-screen="import"]').click();
    await chooseBackup('{"schemaVersion":999}', false);
    expect(root.querySelector('.backup-preview')).toBeNull();
    expect(store.get(original.id)).toEqual(original);
    const backup = serializeCollectionBackup(original);
    await chooseBackup(backup);
    const preview = root.querySelector<HTMLDialogElement>('dialog.backup-preview[open]')!;
    expect(preview.querySelector('h2')?.textContent).toContain(original.name);
    preview.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(root.querySelector('.backup-preview')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('#collection-backup'));
    expect(store.get(original.id)).toEqual(original);

    await chooseBackup(backup);
    expect(root.querySelector('dialog.backup-preview[open]')).not.toBeNull();
    button('[data-action="import-backup-copy"]').click();
    const copy = store.list().find(item => item.id !== original.id)!;
    expect(copy.session).toEqual(original.session);
    expect(store.get(original.id)).toEqual(original);
    expect(root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left') ?? null).toBe(original.session!.progress.current?.leftId ?? null);

    button('[data-screen="selection"]').click();
    vi.mocked(source.load).mockResolvedValue({
      profile: { ...original.profile, nickname: 'renamed-profile' },
      animes: original.animes.map(anime => ({ ...anime, communityScore: 8.75 })), entries: original.entries,
    });
    button('[data-action="refresh"]').click();
    await vi.waitFor(() => expect(root.querySelector('[data-action="cancel-import"]')).toBeNull());
    expect(store.get(copy.id)).toMatchObject({ name: copy.name, profile: { nickname: 'renamed-profile' }, session: original.session });
    expect(store.get(copy.id)!.animes[0]!.communityScore).toBe(8.75);
    expect(store.get(original.id)).toEqual(original);
  });

  it.each([true, false])('оставляет результат последнего чтения копии при обратном порядке завершения (%s)', async latestValid => {
    await importAndStart();
    const backup = serializeCollectionBackup(store.get('shikimori:42')!);
    button('[data-screen="import"]').click();
    let finishEarlier!: (text: string) => void;
    const earlierRead = new Promise<string>(resolve => { finishEarlier = resolve; });
    const earlierFile = new File([], 'earlier.json');
    vi.spyOn(earlierFile, 'text').mockReturnValue(earlierRead);
    selectBackup(earlierFile);
    await chooseBackup(latestValid ? backup : '{"schemaVersion":999}', latestValid);
    const shown = root.querySelector(latestValid ? '.backup-preview' : '.import-error:not([hidden])');
    expect(shown).not.toBeNull();
    finishEarlier(latestValid ? '{"schemaVersion":999}' : backup);
    await earlierRead;
    expect(root.querySelector(latestValid ? '.backup-preview' : '.import-error:not([hidden])')).toBe(shown);
    expect(root.querySelector(latestValid ? '.import-error:not([hidden])' : '.backup-preview')).toBeNull();
  });

  it('добавляет тайтл после повторного импорта, сохраняя старый порядок и исходные данные завершённого цикла', async () => {
    await importAndStart();
    finishComparison();
    const original = store.get('shikimori:42')!;
    const incoming = {
      profile: original.profile,
      animes: [...original.animes, { ...LIST_FIXTURE.animes[4]!, coverUrl: 'https://shikimori.io/covers/33352.jpg' }],
      entries: [...original.entries, LIST_FIXTURE.entries[4]!].map(entry => ({ ...entry })),
    };
    incoming.entries[0]!.originalScore = 1;
    incoming.entries[4]!.originalScore = 7;
    vi.mocked(source.load).mockResolvedValue(incoming);
    button('[data-screen="selection"]').click();
    button('[data-action="refresh"]').click();
    await vi.waitFor(() => { expect(root.querySelectorAll('.anime-choice')).toHaveLength(5); expect(root.querySelector('[data-action="cancel-import"]')).toBeNull(); });
    expect(store.get(original.id)!.session).toEqual(original.session);
    root.querySelector<HTMLElement>('[data-anime="33352"]')!.click();
    root.querySelector<HTMLInputElement>('input[name="comparison-scenario"][value="add"]')!.click();
    button('[data-action="start-comparison"]').click();
    expect(store.get(original.id)!.session!.input.pending).toEqual(['33352']);
    finishComparison();
    expect(store.get(original.id)!.orderedIds.filter(id => id !== '33352')).toEqual(original.orderedIds);
    expect(store.get(original.id)!.archivedSessions).toEqual([original.session]);
  });

  it('продолжает существующую коллекцию, если быстрый указатель ссылается на отсутствующий ID', async () => {
    await importAndStart();
    const original = store.get('shikimori:42')!;
    const selections = new BrowserSelectionStore(storage);
    selections.set({ ...selections.get()!, collectionId: 'missing' });
    await startApp();
    button('[data-action="resume-selection"]').click();
    expect(store.get(original.id)!.session).toEqual(original.session);
    expect(root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(original.session!.progress.current!.leftId);
    expect(selections.get()!.collectionId).toBe(original.id);
  });

  it('оставляет прогресс в памяти и сообщает об отказе записи, сохраняя предыдущую постоянную сессию', async () => {
    await importAndStart();
    await persisted;
    const saved = store.get('shikimori:42')!.session!;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
    button('[data-action="answer"][data-answer="left"]').click();
    expect(store.get('shikimori:42')!.session!.progress.comparisonCount).toBe(saved.progress.comparisonCount + 1);
    await vi.waitFor(() => expect(root.querySelector('#selection-save-error')!.textContent).toContain('Не удалось сохранить'));
    expect((await BrowserCollectionStore.open(database)).get('shikimori:42')!.session).toEqual(saved);
  });

  it('показывает конфликт в наборе и сохраняет возможность экспортировать локальные изменения', async () => {
    await importAndStart();
    await persisted;
    const otherTab = await BrowserCollectionStore.open(database);
    const remote = otherTab.get('shikimori:42')!;
    remote.selectedIds = ['5114'];
    expect(await otherTab.set(remote)).toBe('saved');

    button('[data-screen="selection"]').click();
    root.querySelector<HTMLInputElement>('input[name="anime"][value="5114"]')!.click();
    await vi.waitFor(() => expect(root.querySelector('#selection-save-error')!.textContent).toContain('в другой вкладке'));
    expect(button('#export-unsaved-collection').hidden).toBe(false);
    expect(store.get(remote.id)!.selectedIds).not.toContain('5114');
    expect((await BrowserCollectionStore.open(database)).get(remote.id)!.selectedIds).toEqual(['5114']);
  });
});

/** Перезапускает приложение с новым экземпляром постоянного хранилища. */
async function startApp(): Promise<void> {
  await persisted;
  document.body.innerHTML = '<div id="app"></div>';
  root = document.querySelector<HTMLElement>('#app')!;
  store = await BrowserCollectionStore.open(database);
  const save = store.set.bind(store);
  vi.spyOn(store, 'set').mockImplementation(collection => persisted = save(collection));
  mountApp(root, { demo: demoSource, shikimori: source }, store, new BrowserSelectionStore(storage));
}

/** Запускает демонстрацию с отдельным сравнением каждого тайтла. */
async function startSeparateDemoComparison(): Promise<void> {
  button('[data-action="load-demo"]').click();
  await vi.waitFor(() => expect(root.querySelectorAll('.anime-choice')).toHaveLength(9));
  button('[data-action="start-comparison"]').click();
  button('[data-action="toggle-franchise-groups"]').click();
  button('[data-action="confirm-franchise-groups"]').click();
}

/** Загружает публичный список, выбирает его и запускает настоящий движок. */
async function importAndStart(): Promise<void> {
  await importAndSelect();
  button('[data-action="start-comparison"]').click();
  expect(root.querySelector('[data-action="answer"]')).not.toBeNull();
}

/** Загружает публичный список и отмечает доступные произведения. */
async function importAndSelect(expectedCount = 4): Promise<void> {
  const method = root.querySelector<HTMLSelectElement>('#import-method')!;
  method.value = 'profile';
  method.dispatchEvent(new Event('change', { bubbles: true }));
  root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
  root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
  await vi.waitFor(() => { expect(root.querySelectorAll('.anime-choice')).toHaveLength(expectedCount); expect(root.querySelector('[data-action="cancel-import"]')).toBeNull(); });
  button('[data-action="select-all"]').click();
}

/** Повторно импортирует ту же выгрузку Shikimori и выбирает все тайтлы. */
async function importFileAndSelect(): Promise<void> {
  const method = root.querySelector<HTMLSelectElement>('#import-method')!;
  method.value = 'file';
  method.dispatchEvent(new Event('change', { bubbles: true }));
  const content = JSON.stringify(LIST_FIXTURE.animes.slice(0, 4).map(work =>
    ({ target_id: Number(work.id), target_type: 'Anime', target_title: work.name, status: 'completed', score: 0 })));
  const files = new DataTransfer();
  files.items.add(new File([content], 'public-user_animes.json'));
  root.querySelector<HTMLInputElement>('#json-input')!.files = files.files;
  root.querySelector<HTMLFormElement>('#json-import-form')!.requestSubmit();
  await vi.waitFor(() => expect(button('[data-action="reset-filters"]').disabled).toBe(false));
  button('[data-action="reset-filters"]').click();
  button('[data-action="select-all"]').click();
}

/** Завершает небольшой пример последовательными согласованными предпочтениями. */
function finishComparison(): void {
  for (let i = 0; i < 50; i++) {
    if (!PairwiseSorterEngine.restore(store.get('shikimori:42')!.session).getView().current) return;
    button('[data-action="answer"][data-answer="left"]').click();
  }
  throw new Error('Движок не завершил пример за 50 ответов.');
}

/** Дожидается предпросмотра или ошибки при чтении локальной копии. */
async function chooseBackup(text: string, expectedPreview = true): Promise<void> {
  selectBackup(new File([text], 'docchirank.json', { type: 'application/json' }));
  await vi.waitFor(() => { expect(root.querySelector(expectedPreview ? '.backup-preview' : '.import-error:not([hidden])')).not.toBeNull(); });
}

/** Передаёт файл стандартному обработчику выбора резервной копии. */
function selectBackup(file: File): void {
  const input = root.querySelector<HTMLInputElement>('[name="collection-backup"]')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Меняет режим через выпадающий список настроек сравнения. */
function chooseGroupDisplay(value: string): void {
  const choice = root.querySelector<HTMLSelectElement>('select[name="comparison-group-display"]')!;
  choice.value = value;
  choice.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Находит кнопку после очередного обновления интерфейса. */
function button(selector: string): HTMLButtonElement { return root.querySelector<HTMLButtonElement>(selector)!; }

/** Отправляет полное нажатие клавиши и возвращает признак обработки. */
function pressKey(key: string, options: KeyboardEventInit = {}): boolean {
  const preventedOnPress = sendKey('keydown', key, options);
  return sendKey('keyup', key, { ...options, repeat: false }) || preventedOnPress;
}

/** Отправляет отдельную фазу клавиши сфокусированному элементу. */
function sendKey(type: 'keydown' | 'keyup', key: string, options: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...options });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event.defaultPrevented;
}

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { LIST_FIXTURE } from './list-fixture';
import { demoSource } from '../../integrations/demo';
import { DEMO_SNAPSHOT } from '../../demo/data';
import type { ListMetadataSource } from '../../integrations/list-source';
import { createCollection } from '../../entities/collection/collection';
import { ratingAssignments } from '../../entities/rating/ratings';
import { PairwiseSorterEngine } from '../../entities/sorting/engine';
import { BrowserCollectionStore } from '../../storage/collection-store';
import { BrowserSelectionStore } from '../../storage/selection-store';
import { parseCollectionBackup, serializeCollectionBackup } from '../../storage/collection-backup';
import { mountApp } from '../mount-app';

let root: HTMLElement;
let dispose: ReturnType<typeof mountApp> | undefined;
let store: BrowserCollectionStore;
let source: ListMetadataSource;
let database: IDBFactory;
let persisted: Promise<unknown> | undefined;
let storage: Pick<Storage, 'getItem' | 'setItem'>;

beforeEach(async () => {
  // Запоздалые записи предыдущего теста не должны менять указатель текущего рейтинга.
  const values = new Map<string, string>();
  database = new IDBFactory();
  persisted = undefined;
  storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
  const snapshot = structuredClone(LIST_FIXTURE);
  snapshot.works = snapshot.works.slice(0, 4).map(anime => ({ ...anime, coverUrl: `https://shikimori.io/covers/${anime.id}.jpg` }));
  snapshot.entries = snapshot.entries.slice(0, 4);
  snapshot.profile = { id: '42', nickname: 'public-user', source: 'shikimori', url: 'https://shikimori.io/public-user' };
  source = {
    load: vi.fn(async () => structuredClone(snapshot)), lookupProfile: vi.fn(async () => snapshot.profile),
    loadExport: vi.fn(),
    enrich: vi.fn(async data => ({ snapshot: data, matched: data.works.length, error: null })),
  };
  await startApp();
});

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('сравнение реальной коллекции', () => {
  it('сразу восстанавливает уникальные места на экране набора и сравнивает только добавленные тайтлы', async () => {
    const snapshot = await source.load('public-user');
    const ids = snapshot.entries.map(entry => entry.workId);
    snapshot.entries.forEach((entry, index) => { entry.originalRank = [4, 6, 6, 1][index]!; });
    vi.mocked(source.load).mockResolvedValueOnce(snapshot);
    submitProfile();
    await vi.waitFor(() => expect(root.querySelectorAll('.anime-choice')).toHaveLength(4));
    const restored = parseCollectionBackup(serializeCollectionBackup(store.get('shikimori:42')!));
    expect(restored.orderedIds).toEqual([ids[3], ids[0]]);
    expect(restored.selectedIds).toEqual(restored.orderedIds);
    expect(ratingAssignments(restored.session!.progress.orderedGroups, restored.ratings)).toEqual({ [ids[3]!]: 9, [ids[0]!]: 9 });
    expect(restored.ratingTransition).toBeUndefined();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('selection');
    expect(root.querySelector('[name="comparison-scenario"]:checked')?.getAttribute('value')).toBe('resume');
    expect(root.querySelectorAll('input[name="anime"]:checked')).toHaveLength(2);
    expect(root.querySelector('[data-action="restore-ranking"]')).toBeNull();
    expect(button('[data-screen="result"]').disabled).toBe(false);
    expect(button('[data-action="start-comparison"]').disabled).toBe(false);
    button('[data-action="select-all"]').click();
    button('[data-action="start-comparison"]').click();
    expect(store.get('shikimori:42')!.session!.input.pending.sort()).toEqual(ids.slice(1, 3).sort());
    finishComparison();
    const order = store.get('shikimori:42')!.orderedIds;
    expect(order.indexOf(ids[3]!)).toBeLessThan(order.indexOf(ids[0]!));
  });

  it('продолжает сравнение после сохранённого ответа «Одинаково» и открывает результат', async () => {
    const snapshot = await source.load('public-user');
    const ids = snapshot.works.map(work => work.id);
    const group = ids.slice(0, 2);
    const collection = createCollection(snapshot, ids, 'shikimori:42');
    const engine = new PairwiseSorterEngine({ known: [], pending: ids, queue: ids, hints: {} });
    expect(engine.answer('tie').ok).toBe(true);
    collection.session = engine.getState();
    collection.comparisonSelection = { ids: [...collection.selectedIds], scenario: 'new' };
    collection.ratingSetIds = [...collection.selectedIds];
    collection.orderedIds = collection.session.progress.orderedIds;
    expect(await store.set(collection)).toBe('saved');

    await startApp();
    button('[data-action="resume-selection"]').click();
    expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('comparison');
    expect(button('[data-screen="share"]').disabled).toBe(true);
    expect(root.querySelector('[data-comparison-carousel]')).not.toBeNull();
    expect(store.get(collection.id)!.session!.history.at(-1)?.answer).toBe('tie');

    finishComparison();
    const restored = parseCollectionBackup(serializeCollectionBackup(store.get(collection.id)!));
    expect(restored.session!.progress.orderedGroups).toContainEqual(group);
    const rows = [...root.querySelectorAll<HTMLTableRowElement>('[data-ordered-id]')];
    expect(rows.map(row => row.dataset.orderedId)).toEqual(restored.orderedIds);
    expect(rows.map(row => row.querySelector('.result-rank')?.textContent)).toEqual(['1', '2', '3', '4']);
  });

  it.each(['profile', 'file'] as const)('открывает новый импорт %s отдельно от сохранённого сравнения', async method => {
    const importList = method === 'profile' ? importAndSelect : importFileAndSelect;
    await importList();
    button('[data-action="start-comparison"]').click();
    button('[data-action="answer"][data-answer="left"]').click();
    await persisted;
    const saved = store.list()[0]!;
    expect(saved.session?.history).toHaveLength(1);

    const list = vi.spyOn(store, 'list');
    button('[data-screen="import"]').click();
    await importList();
    await persisted;
    expect(list).not.toHaveBeenCalled();
    const fresh = store.list().find(collection => collection.id !== saved.id)!;
    expect(fresh.session).toBeNull();
    expect(fresh.name).toBe(`${saved.name} (2)`);
    expect(root.querySelector('[name="comparison-scenario"][value="resume"]')).toBeNull();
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

  it('обновляет общие теги по видимому слайду и учитывает весь список группы', async () => {
    const snapshot = await source.load('public-user');
    // Каждый тайтл исключает один уникальный жанр из пересечения.
    const genres = snapshot.works.map((_, i) => ({ id: String(i + 1), name: 'Жанр ' + i }));
    snapshot.works.forEach((work, i) => {
      work.genres = genres.filter((_, j) => i !== j);
      work.themes = [{ id: '1', name: 'Школа' }];
    });
    vi.mocked(source.load).mockResolvedValue(snapshot);
    await importAndStart();
    button('[data-panel-group="settings"]').click();
    vi.useFakeTimers();
    try {
      button('[data-action="answer"][data-answer="tie"]').click();
      const names = () => [...root.querySelectorAll('.comparison-tag')].map(tag => tag.textContent);
      const first = names();
      expect(first).toHaveLength(3);
      expect(first.at(-1)).toBe('Школа');
      vi.advanceTimersByTime(2500);
      const second = names();
      expect(second).not.toEqual(first);
      chooseGroupDisplay('list');
      expect(names()).toEqual(first.filter(name => second.includes(name)));
      root.querySelector<HTMLInputElement>('[name="show-common-tags"]')!.click();
      expect(root.querySelector('.comparison-tags')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('показывает состав группы равных и принимает один ответ за всю сторону', async () => {
    await startDemoComparison();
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
    expect(groupList.tabIndex).toBe(-1);
    groupList.focus();
    expect(document.activeElement).not.toBe(groupList);
    const shortcut = groupList.closest('.comparison-group')!.querySelector('[aria-keyshortcuts]')!.getAttribute('aria-keyshortcuts')!;
    expect(pressKey(shortcut)).toBe(true);
    expect(root.querySelector('.comparison-progress-label strong')?.textContent).toBe('4');
  });

  it('переключает способ показа группы и циклически меняет карточки каждые 2,5 секунды', async () => {
    await startDemoComparison();
    button('[data-action="answer"][data-answer="tie"]').click();
    const group = root.querySelector('[data-comparison-carousel]')!;
    const onLeft = group.hasAttribute('data-comparison-left');
    const slideIds = [...group.querySelectorAll<HTMLElement>('[data-carousel-work]')].map(card => card.dataset.carouselWork);
    const dates = slideIds.map(id => Date.parse(DEMO_SNAPSHOT.works.find(work => work.id === id)!.releaseDate!));
    expect(dates[0]).toBeLessThan(dates[1]!);
    const firstWork = group.getAttribute(onLeft ? 'data-comparison-left' : 'data-comparison-right')!;
    const firstIndex = slideIds.indexOf(firstWork);
    const nextIndex = (firstIndex + 1) % slideIds.length;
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
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe(String(firstIndex + 1));
      expect(counter.querySelector('strong')?.textContent).toBe('2');
      vi.advanceTimersByTime(2499);
      expect(visibleWork()).toBe(firstWork);
      vi.advanceTimersByTime(1);
      const second = visibleWork();
      expect(second).toBe(slideIds[nextIndex]);
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe(String(nextIndex + 1));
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
      expect(visibleWork()).toBe(slideIds[1]);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(true);
      vi.advanceTimersByTime(5000);
      expect(visibleWork()).toBe(slideIds[1]);
      point('pointermove', 105, 'mouse', 235);
      expect(visibleWork()).toBe(slideIds[1]);
      point('pointermove', 105, 'mouse', 195);
      expect(visibleWork()).toBe(slideIds[0]);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(false);
      point('pointermove', 250);
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe('2');
      expect(carousel.classList.contains('is-cover-hovered')).toBe(true);
      point('pointerleave', 270);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(false);
      vi.advanceTimersByTime(2499);
      expect(visibleWork()).toBe(slideIds[1]);
      vi.advanceTimersByTime(1);
      expect(visibleWork()).toBe(slideIds[0]);

      root.querySelector<HTMLElement>('.comparison-section h1')!.focus();
      expect(pressKey(onLeft ? 'ArrowLeft' : 'ArrowRight')).toBe(true);
      expect(root.querySelector('.comparison-progress-label strong')?.textContent).toBe('2');
      chooseGroupDisplay('list');
      expect(root.querySelector('[data-comparison-carousel]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('сохраняет горячие клавиши после отмены и переключения настроек', async () => {
    await importAndStart();
    const history = () => store.get('shikimori:42')!.session!.history;
    expect(pressKey('ArrowLeft')).toBe(true);
    const undo = button('[data-action="undo-comparison"]');
    expect(undo.tabIndex).toBe(-1);
    const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    undo.dispatchEvent(mousedown);
    expect(mousedown.defaultPrevented).toBe(true);
    undo.focus();
    expect(document.activeElement).not.toBe(undo);
    undo.click();
    expect(history().at(-1)?.type).toBe('undo');

    button('[data-panel-group="settings"]').click();
    const checkbox = root.querySelector<HTMLInputElement>('[name="display-field"][value="status"]')!;
    expect(checkbox.tabIndex).toBe(-1);
    checkbox.click();
    expect(root.querySelector('.filter-panel')!.contains(document.activeElement)).toBe(false);

    const display = root.querySelector<HTMLSelectElement>('[name="comparison-group-display"]')!;
    expect(display.tabIndex).toBe(-1);
    display.focus();
    expect(pressKey('ArrowRight')).toBe(true);
    expect(history().at(-1)?.answer).toBe('right');
    expect(document.activeElement).not.toBe(display);
  });

  it('возвращает обычный фокус вне сравнения и игнорирует посторонние клавиши', async () => {
    await importAndStart();
    const navigationButton = () => button('nav [data-screen="selection"]');
    expect(navigationButton().tabIndex).toBe(-1);
    const initial = store.get('shikimori:42')!.session;
    expect(pressKey('Tab')).toBe(false);
    expect(pressKey('Tab', { shiftKey: true })).toBe(false);
    expect(pressKey('ArrowLeft', { repeat: true })).toBe(true);
    expect(store.get('shikimori:42')!.session).toEqual(initial);

    finishComparison();
    const completed = store.get('shikimori:42')!.session;
    expect(navigationButton().tabIndex).toBe(0);
    expect(root.querySelector('[data-action="undo-comparison"]')).toBeNull();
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
    await startDemoComparison();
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
    const shownLeft = root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left');
    await startApp();
    button('[data-action="resume-selection"]').click();
    expect(store.get('shikimori:42')!.session).toEqual(skipped);
    expect(root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(shownLeft);
    button('[data-action="undo-comparison"]').click();
    const undone = store.get('shikimori:42')!.session!;
    expect(undone.progress).toEqual(beforeSkip.progress);
    expect(undone.history.length).toBeGreaterThan(skipped.history.length);
  });

  it('после пропусков показывает неразмещённый тайтл слева и сохраняет выбор этой стороны', async () => {
    const snapshot = await source.load('public-user');
    const ids = snapshot.works.map(work => work.id);
    const collection = createCollection(snapshot, ids, 'shikimori:42');
    const engine = new PairwiseSorterEngine({ known: [], pending: ids, queue: ids, hints: {} });
    expect(engine.answer('skip').ok).toBe(true);
    collection.session = engine.getState();
    collection.comparisonSelection = { ids: [...collection.selectedIds], scenario: 'new' };
    collection.ratingSetIds = [...collection.selectedIds];
    collection.orderedIds = collection.session.progress.orderedIds;
    const placed = ids[0]!;
    const pending = ids[2]!;
    expect(collection.orderedIds).toEqual([placed]);
    expect(collection.session.progress.current).toEqual({ leftId: pending, rightId: placed });
    expect(await store.set(collection)).toBe('saved');

    await startApp();
    button('[data-action="resume-selection"]').click();
    expect(root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(pending);
    expect(root.querySelector('[data-comparison-right]')?.getAttribute('data-comparison-right')).toBe(placed);
    expect(pressKey('ArrowLeft')).toBe(true);
    expect(store.get(collection.id)!.session!.history.at(-1)).toMatchObject({
      leftId: pending, rightId: placed, answer: 'left',
    });
  });

  it.each(['comparison', 'result'] as const)('со страницы %s открывает продолжение и сохраняет ответы после правки набора', async origin => {
    await importAndStart();
    button('[data-action="answer"][data-answer="left"]').click();
    button('[data-action="answer"][data-answer="left"]').click();
    const before = store.get('shikimori:42')!.session!;
    const [first, retained] = before.history;
    const removed = [first!.leftId, first!.rightId].find(id => id !== retained!.leftId && id !== retained!.rightId)!;

    if (origin === 'result') button('.comparison-tools [data-screen="result"]').click();
    button('[data-action="edit-selection"]').click();
    expect(root.querySelector('input[name="comparison-scenario"]:checked')?.getAttribute('value')).toBe('resume');
    expect(store.get('shikimori:42')!.session).toEqual(before);
    root.querySelector<HTMLInputElement>(`input[name="anime"][value="${removed}"]`)!.click();
    button('.scenario-card.active [data-action="start-comparison"]').click();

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
    expect(view.comparisonTotal).toBe(6);
    expect(view.directComparisonCount + view.inferredComparisonCount).toBe(view.comparisonTotal);
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('result');
    expect(root.querySelector('.comparison-section')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('h1'));
    expect(root.querySelectorAll('[data-ordered-id]')).toHaveLength(4);
    expect(completed.ratings.topScore).not.toBeNull();

    const saves = vi.mocked(store.set).mock.calls.length;
    button('[data-screen="comparison"]').click();
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('comparison');
    expect(root.querySelector('h1')!.textContent).toBe('Сравнение завершено');
    expect(root.querySelector('.comparison-progress-label')?.textContent).toBe(`${view.directComparisonCount} из ${view.directComparisonCount}`);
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
      const anime = first.works.find(item => item.id === id)!;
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
    const rankById = new Map(collection.entries.map(({ workId }, index) => [workId, index + 1]));
    const pending = [4, 1, 3, 2].map(rank => ({
      id: collection.entries[rank - 1]!.workId, title: String(rank), userScore: null, communityScore: null,
    }));
    const engine = new PairwiseSorterEngine({ known: [], pending }, { random: () => .99 });
    for (let step = 0; step < 10; step++) {
      const pair = engine.getView().current;
      if (!pair) break;
      expect(engine.answer(rankById.get(pair.leftId)! < rankById.get(pair.rightId)! ? 'left' : 'right').ok).toBe(true);
    }
    expect(engine.getView().status).toBe('complete');
    collection.session = engine.getState();
    collection.comparisonSelection = { ids: [...collection.selectedIds], scenario: 'new' };
    collection.ratingSetIds = [...collection.selectedIds];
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

  it('продолжает завершённый рейтинг после изменения набора на результате', async () => {
    await importAndStart();
    finishComparison();
    const before = store.get('shikimori:42')!;
    const retained = before.session!.history[0]!;
    const removed = before.orderedIds.find(id => id !== retained.leftId && id !== retained.rightId)!;

    button('[data-action="edit-selection"]').click();
    expect(root.querySelector('input[name="comparison-scenario"]:checked')?.getAttribute('value')).toBe('resume');
    root.querySelector<HTMLInputElement>(`input[name="anime"][value="${removed}"]`)!.click();
    button('.scenario-card.active [data-action="start-comparison"]').click();

    const after = store.get(before.id)!;
    expect(after.ratingSetIds).toEqual(before.selectedIds.filter(id => id !== removed));
    expect(after.session!.input.pending).not.toContain(removed);
    expect(PairwiseSorterEngine.restore(after.session).getView().activeAnswers).toContainEqual(expect.objectContaining({
      type: 'reuse', leftId: retained.leftId, rightId: retained.rightId, answer: retained.answer,
    }));
  });

  it('блокирует продолжение набора с одним тайтлом и открывает сравнение с двумя', async () => {
    await importAndStart();
    button('[data-action="edit-selection"]').click();
    button('[data-action="select-all"]').click();
    const [first, second] = root.querySelectorAll<HTMLInputElement>('[name="anime"]');
    first!.click();
    expect(button('[data-action="start-comparison"]').disabled).toBe(true);
    expect(button('nav [data-screen="comparison"]').disabled).toBe(true);
    expect(root.querySelector<HTMLElement>('#selection-hint')!.hidden).toBe(false);

    second!.click();
    button('[data-action="start-comparison"]').click();
    expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('comparison');
    expect(store.get('shikimori:42')!.session!.input.pending).toHaveLength(2);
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
      media: original.media,
      profile: { ...original.profile, nickname: 'renamed-profile' },
      works: original.works.map(anime => ({ ...anime, communityScore: 8.75 })), entries: original.entries,
    });
    button('[data-action="refresh"]').click();
    await vi.waitFor(() => expect(root.querySelector('[data-action="cancel-import"]')).toBeNull());
    expect(store.get(copy.id)).toMatchObject({ name: copy.name, profile: { nickname: 'renamed-profile' }, session: original.session });
    expect(store.get(copy.id)!.works[0]!.communityScore).toBe(8.75);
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

  it('после обновления списка оставляет старую сессию до запуска нового сравнения', async () => {
    await importAndStart();
    finishComparison();
    const original = store.get('shikimori:42')!;
    const incoming = {
      media: original.media,
      profile: original.profile,
      works: [...original.works, { ...LIST_FIXTURE.works[4]!, coverUrl: 'https://shikimori.io/covers/33352.jpg' }],
      entries: [...original.entries, LIST_FIXTURE.entries[4]!].map(entry => ({ ...entry })),
    };
    incoming.entries[0]!.originalScore = 1;
    incoming.entries[4]!.originalScore = 7;
    incoming.entries[4]!.originalRank = 1;
    vi.mocked(source.load).mockResolvedValue(incoming);
    button('[data-screen="selection"]').click();
    button('[data-action="refresh"]').click();
    await vi.waitFor(() => { expect(root.querySelectorAll('.anime-choice')).toHaveLength(5); expect(root.querySelector('[data-action="cancel-import"]')).toBeNull(); });
    expect(store.get(original.id)!.session).toEqual(original.session);
    root.querySelector<HTMLElement>('[data-anime="33352"]')!.click();
    root.querySelector<HTMLInputElement>('input[name="comparison-scenario"][value="new"]')!.click();
    button('[data-action="start-comparison"]').click();
    expect(store.get(original.id)!.session!.input.pending).toContain('33352');
    finishComparison();
    expect(store.get(original.id)!.orderedIds).toContain('33352');
    expect(store.get(original.id)!.archivedSessions).toContainEqual(original.session);
  });

  it.each(['genre', 'theme'] as const)('подгружает метаданные и восстанавливает отдельную сессию %s', async kind => {
    await importAndStart();
    const generalId = 'shikimori:42';
    const original = store.get(generalId)!;
    const drama = { id: '8', name: 'Драма' };
    const school = { id: '23', name: 'Школа' };
    const tag = kind === 'genre' ? drama : school;
    vi.mocked(source.enrich).mockImplementationOnce(async snapshot => ({
      snapshot: { ...snapshot, works: snapshot.works.map((work, index) => ({ ...work, genres: index < 3 ? [drama] : [], themes: index < 3 ? [school] : [] })) },
      matched: snapshot.works.length, error: null,
    }));
    button('nav [data-screen="selection"]').click();
    button('[data-action="toggle-tag-picker"]').click();
    const option = `[data-tag-kind="${kind}"][data-tag-id="${tag.id}"]`;
    await vi.waitFor(() => expect(button(option).disabled).toBe(false));
    expect(button(option).textContent).toBe(`${tag.name} (3)`);
    button(option).click();
    button('[data-action="start-comparison"]').click();
    button('[data-action="answer"][data-answer="tie"]').click();
    await persisted;

    const id = `${kind}:${tag.id}:${generalId}`;
    const genre = store.get(id)!;
    expect(genre.session?.progress.comparisonCount).toBe(1);
    expect(genre.ratingSetIds).toEqual(['5114', '9253', '1']);
    expect(store.get(generalId)?.session).toEqual(original.session);
    const restored = parseCollectionBackup(serializeCollectionBackup(genre));
    expect(kind === 'genre' ? restored.genreRanking : restored.themeRanking).toEqual({
      sourceCollectionId: generalId, [kind]: tag,
    });

    await startApp();
    button('[data-action="resume-selection"]').click();
    expect(store.get(id)?.session).toEqual(genre.session);
    expect(root.querySelector('.comparison-progress-label strong')?.textContent).toBe('1');
  });

  it('сохраняет обновлённые оценки и обе сессии после переключения и перезагрузки', async () => {
    await importAndStartWithThemes();
    const generalId = 'shikimori:42';
    const generalSession = store.get(generalId)!.session;
    const rankingId = 'theme:23:shikimori:42';
    button('[data-action="edit-selection"]').click();
    button('[data-action="toggle-tag-picker"]').click();
    button('[data-tag-kind="theme"][data-tag-id="23"]').click();
    button('[data-action="start-comparison"]').click();
    button('[data-action="answer"][data-answer="left"]').click();
    await persisted;
    const session = store.get(rankingId)!.session;
    const incoming = structuredClone(await source.load('public-user'));
    Object.assign(incoming.entries[0]!, { originalScore: 1, importedAt: '2026-11-20T00:00:00Z' });
    vi.mocked(source.load).mockResolvedValue(incoming);

    button('[data-action="edit-selection"]').click();
    button('[data-action="refresh"]').click();
    await vi.waitFor(() => expect(button('[data-action="refresh"]').disabled).toBe(false));
    expect(store.get(rankingId)!.entries[0]!.originalScore).toBe(1);

    root.querySelector<HTMLInputElement>('input[name="comparison-scenario"][value="new"]')!.click();
    const cardScore = () => root.querySelector('[data-anime="5114"] [data-card-field="userScore"]')?.textContent;
    expect(cardScore()).toBe('Моя: 1');

    await startApp();
    button('[data-action="resume-selection"]').click();
    button('nav [data-screen="selection"]').click();
    expect(cardScore()).toBe('Моя: 1');
    expect(store.get(generalId)!.session).toEqual(generalSession);

    button('[data-action="toggle-tag-picker"]').click();
    button('[data-tag-kind="theme"][data-tag-id="23"]').click();
    expect(cardScore()).toBe('Моя: 1');
    expect(store.get(rankingId)!.session).toEqual(session);
    expect(store.set).not.toHaveBeenCalled();
  });

  it('убирает продолжение из набора после удаления исходного сравнения', async () => {
    await importAndStartWithThemes();
    const resumeCard = () => root.querySelector('input[name="comparison-scenario"][value="resume"]');
    button('[data-action="edit-selection"]').click();
    button('[data-action="toggle-tag-picker"]').click();
    button('[data-tag-kind="theme"][data-tag-id="23"]').click();
    expect(resumeCard()).not.toBeNull();

    button('nav [data-screen="import"]').click();
    button('[data-action="delete-collection"]').click();
    document.querySelector<HTMLButtonElement>('#delete-collection-dialog [data-confirm-delete]')!.click();
    await vi.waitFor(() => expect(document.querySelector('#delete-collection-dialog')).toBeNull());
    expect(store.get('shikimori:42')).toBeNull();

    button('nav [data-screen="selection"]').click();
    expect(resumeCard()).toBeNull();
    expect(button('[data-action="toggle-tag-picker"]').textContent).toBe('Школа');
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

  it('не перечисляет сохранения при ответе и переключении истории', async () => {
    await importAndStart();
    await persisted;
    const list = vi.spyOn(store, 'list');
    const summaries = vi.spyOn(store, 'listSummaries');
    const history = () => root.querySelector<HTMLElement>('#panel-history-options')!;
    const toggle = () => button('[data-panel-group="history"]').click();
    const wasHidden = history().hidden;
    toggle();
    expect(history().hidden).toBe(!wasHidden);
    toggle();
    expect(history().hidden).toBe(wasHidden);
    expect(list).not.toHaveBeenCalled();
    expect(summaries).not.toHaveBeenCalled();

    button('[data-action="answer"][data-answer="left"]').click();
    await persisted;
    expect(store.get('shikimori:42')!.session!.history).toHaveLength(1);
    expect(list).not.toHaveBeenCalled();
    expect(summaries).not.toHaveBeenCalled();

    button('[data-screen="import"]').click();
    expect(summaries).toHaveBeenCalledOnce();
    expect(list).not.toHaveBeenCalled();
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
  await dispose?.();
  await persisted;
  document.body.innerHTML = '<div id="app"></div>';
  root = document.querySelector<HTMLElement>('#app')!;
  store = await BrowserCollectionStore.open(database);
  const save = store.set.bind(store);
  vi.spyOn(store, 'set').mockImplementation(collection => persisted = save(collection));
  dispose = mountApp(root, { demo: demoSource, shikimori: source }, store, new BrowserSelectionStore(storage));
}

/** Запускает демонстрацию с отдельным сравнением каждого тайтла. */
async function startDemoComparison(): Promise<void> {
  button('[data-action="load-demo"]').click();
  await vi.waitFor(() => expect(root.querySelectorAll('.anime-choice')).toHaveLength(9));
  button('[data-action="start-comparison"]').click();
}

/** Загружает публичный список, выбирает его и запускает настоящий движок. */
async function importAndStart(): Promise<void> {
  await importAndSelect();
  button('[data-action="start-comparison"]').click();
  expect(root.querySelector('[data-action="answer"]')).not.toBeNull();
}

/** Запускает общий рейтинг списка, у которого все тайтлы относятся к одной теме. */
async function importAndStartWithThemes(): Promise<void> {
  const snapshot = await source.load('public-user');
  const school = { id: '23', name: 'Школа' };
  snapshot.works = snapshot.works.map(work => ({ ...work, genres: [], themes: [school] }));
  vi.mocked(source.load).mockResolvedValue(snapshot);
  await importAndStart();
  await persisted;
}

/** Запускает импорт по нику без действий на странице набора. */
function submitProfile(): void {
  const method = root.querySelector<HTMLSelectElement>('#import-method')!;
  method.value = 'profile';
  method.dispatchEvent(new Event('change', { bubbles: true }));
  root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
  root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
}

/** Загружает публичный список и отмечает доступные произведения. */
async function importAndSelect(): Promise<void> {
  submitProfile();
  await vi.waitFor(() => { expect(root.querySelectorAll('.anime-choice')).toHaveLength(4); expect(root.querySelector('[data-action="cancel-import"]')).toBeNull(); });
  button('[data-action="select-all"]').click();
}

/** Повторно импортирует ту же выгрузку Shikimori и выбирает все тайтлы. */
async function importFileAndSelect(): Promise<void> {
  const method = root.querySelector<HTMLSelectElement>('#import-method')!;
  method.value = 'file';
  method.dispatchEvent(new Event('change', { bubbles: true }));
  const content = JSON.stringify(LIST_FIXTURE.works.slice(0, 4).map(work =>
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

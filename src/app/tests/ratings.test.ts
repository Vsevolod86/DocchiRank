// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { RATING_DEFAULTS } from '../../config/ratings';
import { RESULT_RATING_DRAG } from '../../config/interface';
import { LIST_FIXTURE } from './list-fixture';
import { createCollection } from '../../entities/collection/collection';
import type { Collection } from '../../entities/collection/model';
import { fixedRatingCutoffs, presetRatingCutoffs, ratingAssignments, scaleFromCutoffs } from '../../entities/rating/ratings';
import type { ListMetadataSource } from '../../integrations/list-source';
import { demoSource } from '../../integrations/demo';
import { ImportError } from '../../integrations/shikimori/api-data';
import { PairwiseSorterEngine } from '../../entities/sorting/engine';
import { BrowserCollectionStore } from '../../storage/collection-store';
import { BrowserSelectionStore } from '../../storage/selection-store';
import { parseCollectionBackup, serializeCollectionBackup } from '../../storage/collection-backup';
import { mountApp } from '../mount-app';
import { ShareScreen } from '../share-screen';
import * as tables from '../../widgets/result/result-table';
import * as statistics from '../../widgets/result/rating-statistics';
import * as journal from '../../widgets/comparison-history/history-view';

let root: HTMLElement;
let dispose: ReturnType<typeof mountApp> | undefined;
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

afterEach(async () => {
    await dispose?.();
    dispose = undefined;
    vi.useRealTimers();
    localStorage.removeItem('docchirank.rating-distribution-opened');
    localStorage.removeItem('docchirank.rating-center-used');
    localStorage.removeItem('docchirank.share-format-opened');
    localStorage.removeItem('docchirank.collage-download');
    for (const layout of ['wide', 'list', 'tiers', 'genres', 'taste', 'opinion']) {
        localStorage.removeItem('docchirank.collage-palette.' + layout);
    }
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

/** Первый переход ждёт модуль, повторный открывает редактор сразу. */
async function openShare(selector = '[data-screen="share"]'): Promise<void> {
    button(selector).click();
    await vi.waitFor(() => expect(root.querySelector('.collage-page')).not.toBeNull(), { interval: 5 });
}

/** Переключает формат в настройках коллажа. */
function selectShareLayout(value: string) {
    const field = root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Выбирает категорию топа в панели или мобильном окне. */
function selectStatisticsTop(host: string, value: string) {
    const field = root.querySelector<HTMLSelectElement>(host + ' [name="statistics-top"]')!;
    field.value = value;
    field.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Переключает один из флажков фильтра коллажа. */
function toggleFilter(group: 'kind' | 'era' | 'popularity' | 'genre' | 'theme', value: string) {
    root.querySelector<HTMLInputElement>(`[name="collage-${group}"][value="${value}"]`)!.click();
}

describe('границы оценок результата', () => {
    it('переиспользует таблицу, статистику и открытую историю при переключении настроек', () => {
        const table = vi.spyOn(tables, 'resultTables');
        const stats = vi.spyOn(statistics, 'ratingStatisticsContent');
        const history = vi.spyOn(journal, 'historyPanel');
        button('[data-panel-group="history"]').click();
        table.mockClear();
        stats.mockClear();
        history.mockClear();
        for (let i = 0; i < 20; i++) button('[data-panel-group="settings"]').click();
        expect(table).not.toHaveBeenCalled();
        expect(stats).not.toHaveBeenCalled();
        expect(history).not.toHaveBeenCalled();
        change('rating-method', 'uniform');
        expect(table).toHaveBeenCalledOnce();
        expect(stats).toHaveBeenCalledOnce();
        expect(history).not.toHaveBeenCalled();
    });

    it('откладывает свёрнутую статистику до открытия мобильного окна', () => {
        const stats = vi.spyOn(statistics, 'ratingStatisticsContent');
        button('[data-panel-group="statistics"]').click();
        change('rating-method', 'uniform');
        expect(stats).not.toHaveBeenCalled();
        button('[data-action="open-statistics"]').click();
        expect(stats).toHaveBeenCalledOnce();
    });

    it('записывает стартовые оценки и изменение по одному разу, сохраняя таблицу при сворачивании', async () => {
        await persisted;
        expect(store.set).toHaveBeenCalledTimes(1);
        const table = root.querySelector('[data-ordered-result]');
        expect(table).not.toBeNull();
        button('[data-panel-group="history"]').click();
        button('[data-panel-group="statistics"]').click();
        expect(root.querySelector('[data-ordered-result]')).toBe(table);
        expect(store.set).toHaveBeenCalledTimes(1);
        change('rating-method', 'uniform');
        expect(store.set).toHaveBeenCalledTimes(2);
    });
    it('восстанавливает все шесть форматов после перехода в другой рейтинг с теми же тайтлами', async () => {
        await persisted;
        const second = { ...store.get('ratings')!, id: 'another', name: 'Другой рейтинг' };
        expect(await store.set(second)).toBe('saved');
        await startApp();
        observePosterText();
        const switchRating = async (id: string) => {
            button('[data-screen="import"]').click();
            const select = root.querySelector<HTMLSelectElement>('#resume-collection')!;
            select.value = id;
            select.dispatchEvent(new Event('change', { bubbles: true }));
            button('[data-action="resume-selection"]').click();
            await openShare();
        };
        const heading = () => root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        const layouts = ['wide', 'list', 'genres', 'tiers', 'taste', 'opinion'];
        await switchRating('ratings');
        for (const layout of layouts) {
            selectShareLayout(layout);
            heading().value = 'Первый · ' + layout;
            heading().dispatchEvent(new Event('input', { bubbles: true }));
        }
        await switchRating(second.id);
        for (const layout of layouts) {
            selectShareLayout(layout);
            expect(heading().value).not.toContain('Первый ·');
        }
        await switchRating('ratings');
        for (const layout of layouts) {
            selectShareLayout(layout);
            expect(heading().value).toBe('Первый · ' + layout);
        }
    });

    it.each(['wide', 'list', 'genres', 'tiers', 'taste', 'opinion'])(
        'возвращает черновик %s после ухода с пустой выборкой', async layout => {
            observePosterText();
            await openShare();
            selectShareLayout(layout);
            const heading = () => root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
            heading().value = 'Заголовок ' + layout;
            heading().dispatchEvent(new Event('input', { bubbles: true }));
            toggleFilter('kind', 'movie');
            expect(root.querySelector('.collage-preview')).toBeNull();
            button('[data-screen="result"]').click();
            await openShare();
            expect(root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!.value).toBe(layout);
            expect(heading().value).toBe('Заголовок ' + layout);
            expect(root.querySelector<HTMLInputElement>('[name="collage-kind"][value="movie"]')!.checked).toBe(true);
            expect(root.querySelector('.collage-preview')).toBeNull();
        },
    );

    it('разделяет загрузку коллажей и не возвращает на экран после ухода', async () => {
        let finish!: () => void;
        const pending = new Promise<void>(resolve => { finish = resolve; });
        const load = vi.fn(async () => { await pending; return import('../../pages/share'); });
        await startApp(undefined, new ShareScreen(load));
        expect(load).not.toHaveBeenCalled();
        button('nav [data-screen="share"]').click();
        expect(root.querySelector('.screen-content [role="status"]')?.textContent).toContain('Загружаю');
        button('nav [data-screen="share"]').click();
        expect(load).toHaveBeenCalledOnce();
        button('[data-screen="result"]').click();
        finish();
        await load.mock.results[0]!.value;
        expect(root.querySelector('.result-table')).not.toBeNull();
        button('nav [data-screen="share"]').click();
        expect(root.querySelector('.collage-page')).not.toBeNull();
        expect(load).toHaveBeenCalledOnce();
    });

    it('повторяет загрузку после ошибки и сохраняет черновик при повторном входе', async () => {
        observePosterText();
        const load = vi.fn(() => import('../../pages/share')).mockRejectedValueOnce(new Error('offline'));
        await startApp(undefined, new ShareScreen(load));
        button('nav [data-screen="share"]').click();
        await vi.waitFor(() => expect(root.querySelector('.screen-content [role="alert"]')?.textContent).toContain('Не удалось'));
        await openShare('.screen-content [data-screen="share"]');
        const heading = () => root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        heading().value = 'Мой черновик';
        heading().dispatchEvent(new Event('input', { bubbles: true }));
        button('[data-screen="result"]').click();
        button('nav [data-screen="share"]').click();
        expect(heading().value).toBe('Мой черновик');
        expect(document.head.querySelectorAll('style[data-share-styles]')).toHaveLength(1);
        const stage = root.querySelector('.collage-stage')!;
        button('nav [data-screen="share"]').click();
        expect(stage.isConnected).toBe(true);
        stage.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, cancelable: true }));
        expect(button('.collage-zoom .text-button').textContent).toBe('125%');
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('при сбое загрузки оставляет демо-рейтинг доступным для скачивания', async () => {
        const load = vi.fn(() => import('../../pages/share')).mockRejectedValueOnce(new Error('offline'));
        await startApp(undefined, new ShareScreen(load));
        button('nav [data-screen="import"]').click();
        button('[data-action="load-demo"]').click();
        await vi.waitFor(() => expect(root.querySelectorAll('.anime-choice')).toHaveLength(9));
        button('[data-action="start-comparison"]').click();
        for (let i = 0; i < 50; i++) {
            const left = button('[data-action="answer"][data-answer="left"]');
            if (!left) break;
            left.click();
        }
        expect(load).not.toHaveBeenCalled();
        const text = observePosterText();
        button('nav [data-screen="share"]').click();
        await vi.waitFor(() => expect(button('#demo-preview button')?.disabled).toBe(false));
        expect(text).toHaveBeenCalled();
        await openShare('.demo-collage [data-screen="share"]');
        expect(root.querySelector('#demo-preview')).toBeNull();
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('снимает подсветку формата при первом нажатии даже без смены коллажа', async () => {
        await openShare();
        expect(root.querySelector('.collage-format-unseen .collage-format')).not.toBeNull();
        root.querySelector('[name="collage-layout"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        expect(root.querySelector('.collage-format-unseen')).toBeNull();

        await startApp();
        expect(root.querySelector('.collage-format-unseen')).toBeNull();
        expect(root.querySelector('.rating-center-unseen')).not.toBeNull();
    });

    it('открывает сетку 5 × 2 и переключается на список без оценок из заголовка страницы', async () => {
        const fillText = observePosterText();
        rateAll(10);
        await openShare('#result-shikimori-export [data-screen="share"]');
        expect(root.querySelector<HTMLSelectElement>('.collage-page .section-heading [name="collage-layout"]')!.value).toBe('wide');
        expect(root.querySelector('[name="collage-category"], [name="collage-layout"] optgroup')).toBeNull();
        expect(root.querySelector('.collage-popularity p')!.textContent).toContain('охвате');
        expect(fillText.mock.calls.filter(([text]) => text === '—')).toHaveLength(4);
        fillText.mockClear();
        selectShareLayout('list');
        button('[data-action="open-settings"]').click();
        expect(root.querySelector('#mobile-settings-dialog[open] [name="collage-layout"]')).toBeNull();
        expect(root.querySelector('.collage-list-options [name="collage-title"]')).not.toBeNull();
        expect(root.querySelector('[name="collage-score"]')).toBeNull();
        const labels = fillText.mock.calls.map(([text]) => text);
        expect(labels.filter(text => /^0\d$/.test(text))).toEqual(['01', '02', '03', '04']);
        expect(labels).not.toContain('10');
    });

    it('пересекает популярность и эпоху во всех классических форматах без пересчёта оценок', async () => {
        const collection = store.get('ratings')!;
        ids.forEach((id, i) => {
            const work = collection.works.find(item => item.id === id)!;
            work.russian = 'Тайтл ' + i;
            work.genres = [{ id: '1', name: 'Драма' }];
            work.communityScore = i < 2 ? 9 : 6;
            work.completedCount = i === 1 || i === 2 ? 1000 : 200000;
            work.releaseDate = i < 2 ? '2021' : '2022';
        });
        collection.ratings = scaleFromCutoffs(groups, fixedRatingCutoffs(groups, 8));
        await store.set(collection);
        await startApp();
        const text = observePosterText();
        await openShare();
        const count = () => root.querySelector('.collage-filters summary span')!.textContent;
        for (const layout of ['wide', 'list', 'genres', 'tiers']) {
            selectShareLayout(layout);
            expect(count()).toBe('4 из 4');
            toggleFilter('era', 'old');
            expect(count()).toBe('2 из 4');
            expect(root.querySelector('[name="collage-popularity"][value="niche"] + span')!.textContent).toBe('1');
            text.mockClear();
            toggleFilter('popularity', 'niche');
            expect(text.mock.calls.map(([label]) => label).filter(label => /^Тайтл /.test(label))).toEqual(['Тайтл 1']);
            toggleFilter('era', 'old');
            toggleFilter('era', 'ancient');
            expect(root.querySelector('#collage-top button')).toBeNull();
            expect(count()).toBe('0 из 4');
            toggleFilter('era', 'ancient');
            toggleFilter('era', 'old');
        }
        selectShareLayout('wide');
        expect(count()).toBe('1 из 4');
        toggleFilter('popularity', 'popular');
        expect(count()).toBe('2 из 4');
        selectShareLayout('list');
        selectShareLayout('wide');
        expect(count()).toBe('2 из 4');
        toggleFilter('popularity', 'niche');
        expect(count()).toBe('1 из 4');
    });

    it('пересекает тип, жанры и темы до отбора обложек и сбрасывает только фильтры формата', async () => {
        const collection = store.get('ratings')!;
        collection.works.forEach((work, i) => {
            work.kind = i === 3 ? 'movie' : 'tv';
            work.genres = [i >= 4 ? { id: '9', name: 'Вне рейтинга' }
                : i === 1 ? { id: '2', name: 'Экшен' } : { id: '1', name: 'Драма' }];
            work.themes = i === 0 ? [] : [{ id: '1', name: 'Школа' }];
        });
        await store.set(collection);
        await startApp();
        observePosterText();
        await openShare();
        selectShareLayout('tiers');
        const covers = () => [...root.querySelectorAll<HTMLButtonElement>('.collage-work button')].map(cell => cell.value);
        expect(root.querySelector('.collage-genre')!.textContent).not.toContain('Вне рейтинга');
        toggleFilter('kind', 'tv');
        toggleFilter('genre', '1');
        toggleFilter('theme', '1');
        expect(covers()).toEqual([ids[2]]);
        toggleFilter('genre', '2');
        expect(covers()).toEqual(ids.slice(1, 3));
        button('.collage-genre button').click();
        expect(root.querySelectorAll('[name="collage-genre"]:checked')).toHaveLength(0);
        button('.collage-genre button').click();
        expect(root.querySelectorAll('[name="collage-genre"]:checked')).toHaveLength(2);
        selectShareLayout('wide');
        expect(root.querySelector('.collage-filters summary span')!.textContent).toBe('4 из 4');
        selectShareLayout('tiers');
        expect(covers()).toEqual(ids.slice(1, 3));
        button('[name="palette"][value="3"]').click();
        button('[data-reset-collage-filters]').click();
        expect(covers()).toEqual(ids);
        expect(root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value).toBe('3');
    });

    it('при раскрытии тем подгружает теги и сохраняет текущие параметры коллажа', async () => {
        const enrich = vi.fn<ListMetadataSource['enrich']>(async snapshot => ({
            snapshot: { ...snapshot, works: snapshot.works.map((work, i) => ({
                ...work, genres: [], themes: i === 1 ? [{ id: '23', name: 'Школа' }] : [],
            })) },
            matched: snapshot.works.length, error: null,
        }));
        await startApp(enrich);
        observePosterText();
        await openShare();
        selectShareLayout('tiers');
        toggleFilter('kind', 'tv');
        root.querySelector<HTMLElement>('.collage-theme > summary')!.click();
        await vi.waitFor(() => expect(root.querySelector('[name="collage-theme"][value="23"]')).not.toBeNull());
        expect(enrich).toHaveBeenCalledTimes(1);
        expect(enrich.mock.calls[0]![0].works.map(work => work.id)).toEqual(ids);
        expect(enrich.mock.calls[0]![0].entries.map(entry => entry.workId)).toEqual(ids);
        expect(store.get('ratings')!.works).toHaveLength(LIST_FIXTURE.works.length);
        expect(root.querySelector('[name="collage-kind"][value="tv"]:checked')).not.toBeNull();
        toggleFilter('theme', '23');
        expect(button('.collage-work button').value).toBe(ids[1]);
        expect(root.querySelectorAll('.collage-work')).toHaveLength(1);
    });

    it('позволяет отменить загрузку жанров и показывает ошибку при неудачном повторе', async () => {
        const enrich = vi.fn<ListMetadataSource['enrich']>()
            .mockImplementationOnce((snapshot, options) => new Promise(resolve => {
                options!.signal!.addEventListener('abort', () => resolve({
                    snapshot, matched: 0, error: new ImportError('cancelled', 'Отменено'),
                }));
            }))
            .mockRejectedValueOnce(new Error('Нет сети'));
        await startApp(enrich);
        observePosterText();
        await openShare();
        const open = () => root.querySelector<HTMLElement>('.collage-genre > summary')!.click();
        open();
        expect(button('[data-screen="result"]').disabled).toBe(true);
        button('.collage-filters [data-action="cancel-import"]').click();
        await vi.waitFor(() => expect(button('[data-screen="result"]').disabled).toBe(false));
        expect(root.querySelector('.collage-tag-status')!.textContent).toContain('отменена');
        open();
        open();
        await vi.waitFor(() => expect(root.querySelector('.collage-tag-status')!.textContent).toContain('Не удалось'));
        expect(enrich).toHaveBeenCalledTimes(2);
        expect(button('[data-screen="result"]').disabled).toBe(false);
    });

    it('учитывает место в жанре вместе с личной σ, сохраняет поиск и независимо показывает крайние группы', async () => {
        const works = LIST_FIXTURE.works.map((work, i) => ({
            ...work, communityScore: [null, 9, 5, 9, 5, 5][i]!, completedCount: [70000, 200000, 1000, 70000, 0, 0][i]!,
            genres: [{ id: '1', name: 'Драма' }],
            themes: i === 2 || i === 3 ? [{ id: '2', name: 'Школа' }] : [],
        }));
        const order = works.map(work => work.id);
        const collection = createCollection({ ...LIST_FIXTURE, works, profile: store.get('ratings')!.profile }, order, 'ratings');
        const tied = [order.slice(0, 3), order.slice(3)];
        setOrder(collection, tied);
        collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 3), 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 });
        await store.set(collection);
        await startApp();
        observePosterText();
        await openShare();
        selectShareLayout('genres');
        button('.collage-work button[aria-label*="Драма"]').click();
        const cards = () => [...root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button:not([hidden])')];
        // Более высокое место «Врат Штейна» перевешивает небольшое преимущество «Ковбоя Бибопа» по σ.
        expect(cards().slice(0, 2).map(card => card.value)).toEqual([order[1], order[2]]);
        const badges = (card: HTMLElement) => [...card.querySelectorAll<HTMLElement>('[data-badge]')].map(item => item.dataset.badge);
        expect(badges(cards()[0]!)).toEqual(['popular', 'high']);
        expect(badges(cards()[1]!)).toEqual(['niche', 'low']);
        button('.collage-picker-more').click();
        expect(cards()[0]!.value).toBe(order[1]);
        expect(cards().at(-1)!.value).toBe(order[0]);
        expect(cards().at(-1)!.querySelector('.collage-picker-badges')).toBeNull();
        const search = root.querySelector<HTMLInputElement>('.collage-picker input')!;
        search.value = 'Ковбой';
        search.dispatchEvent(new Event('input'));
        expect(cards().map(card => card.value)).toEqual([order[2]]);
        cards()[0]!.click();
        expect(button('.collage-work button[aria-label*="Драма"]').value).toBe(order[2]);
    });

    it('скрывает оценки в обоих тематических коллажах и сохраняет их фильтры отдельно', async () => {
        const works = LIST_FIXTURE.works.map((work, i) => ({
            ...work, communityScore: [9, 9, 5, 9, 5, 5][i]!, completedCount: i === 1 || i === 2 ? 1000 : 200000,
            releaseDate: i === 0 ? '2022' : '2021',
        }));
        const order = works.map(work => work.id);
        const collection = createCollection({ ...LIST_FIXTURE, works, profile: store.get('ratings')!.profile }, order, 'ratings');
        const tied = [order.slice(0, 3), order.slice(3)];
        setOrder(collection, tied);
        collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 3), 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 });
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        const text = observePosterText();
        await openShare();
        const covers = () => [...root.querySelectorAll<HTMLButtonElement>('.collage-work button')].map(button => button.value);
        const labels = () => text.mock.calls.map(([label]) => label);
        selectShareLayout('opinion');
        expect(covers()).toEqual([order[2], order[3]]);
        expect(labels()).toEqual(expect.arrayContaining(['Люблю вопреки', 'Не разделяю восторга']));
        expect(labels().some(label => /^(Я|Shiki)\s+\d/.test(label))).toBe(false);
        expect(root.querySelector('[name="collage-scores"]')).toBeNull();
        toggleFilter('popularity', 'niche');
        expect(covers()).toEqual([order[2]]);
        text.mockClear();
        selectShareLayout('taste');
        expect(covers()).toEqual(order.slice(0, 3));
        expect(labels()).toEqual(expect.arrayContaining(['Люблю вместе со всеми', 'Скрытые жемчужины', 'Люблю вопреки']));
        expect(labels()).not.toContain('Shiki  5,00');
        expect(root.querySelector('.collage-preset-options')!.hasAttribute('hidden')).toBe(true);
        toggleFilter('era', 'recent');
        expect(covers()).toEqual([order[0]]);
        selectShareLayout('opinion');
        expect(covers()).toEqual([order[2]]);
        selectShareLayout('taste');
        expect(covers()).toEqual([order[0]]);
        selectShareLayout('wide');
        expect(root.querySelector('.collage-popularity[hidden]')).toBeNull();
    });

    it('показывает взвешенный порядок смены тайтла в обоих тематических коллажах', async () => {
        const works = LIST_FIXTURE.works.map((work, i) => ({
            ...work, communityScore: [7.8, 8.15, 8.5, 9.1, 8.3, 9.1][i]!, completedCount: 200000,
        }));
        const order = works.map(work => work.id);
        const collection = createCollection({ ...LIST_FIXTURE, works, profile: store.get('ratings')!.profile }, order, 'ratings');
        const tied = [order.slice(0, 4), order.slice(4)];
        setOrder(collection, tied);
        collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 3), 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 4 });
        await store.set(collection);
        await startApp();
        observePosterText();
        await openShare();
        const covers = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-work button'), item => item.value);
        const options = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button'), item => item.value);
        selectShareLayout('taste');
        expect(covers()).toEqual([order[1], order[2], order[3]]);
        // Заменяем лидера по баллу, иначе его возврат при повторном открытии останется незаметным.
        button(`.collage-work button[value="${order[3]}"]`).click();
        expect(options()).toEqual([order[3], order[2], order[1]]);
        button('.collage-picker-more').click();
        expect(options()).toEqual([order[3], order[2], order[1], order[0]]);
        button(`.collage-picker-options button[value="${order[0]}"]`).click();
        selectShareLayout('opinion');
        button('.collage-work button').click();
        expect(options()).toEqual([order[5], order[4]]);
        button('.collage-picker-options button').click();
        selectShareLayout('taste');
        expect(covers()).toEqual([order[1], order[2], order[0]]);
    });

    it('восстанавливает оба ряда «Вопреки обществу» без повторного штрафа за франшизу', async () => {
        const scores = [6.8, 6.9, 7, 7.1, 9.1, 8.9, 8.7, 8.6, 8.5, 8.15];
        const order = scores.map((_, i) => String(i + 1));
        const collection = createCollection({
            ...LIST_FIXTURE, profile: store.get('ratings')!.profile,
            works: order.map((id, i) => ({
                ...LIST_FIXTURE.works[0]!, id, communityScore: scores[i]!, releaseDate: '2005',
                franchise: i === 0 || i === 9 ? 'series' : null,
            })),
            entries: order.map(id => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
        }, order, 'ratings');
        const tied = [order.slice(0, 4), order.slice(4)];
        setOrder(collection, tied);
        collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 8), 9: 4 });
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        observePosterText();
        await openShare();
        selectShareLayout('opinion');
        const covers = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-work button'), item => item.value);
        const before = covers();
        expect(before[0]).toBe('1');
        button(`.collage-work button[value="${before[3]}"]`).click();
        button('.collage-picker-more').click();
        button('.collage-picker-options button[value="10"]').click();
        const edited = [...before];
        edited[3] = '10';
        toggleFilter('era', 'old');
        expect(covers()).toEqual(before);
        toggleFilter('era', 'old');
        expect(covers()).toEqual(edited);

        const count = root.querySelector<HTMLSelectElement>('[name="opinion-count"]')!;
        count.value = '5';
        count.dispatchEvent(new Event('input', { bubbles: true }));
        const expanded = covers();
        expect(new Set(expanded).size).toBe(9);
        expect([...expanded.slice(0, 3), ...expanded.slice(4, 7)]).toEqual(edited);
        count.value = '3';
        count.dispatchEvent(new Event('input', { bubbles: true }));
        button('[data-screen="result"]').click();
        await openShare();
        expect(covers()).toEqual(edited);
    });

    it('распределяет по местам независимо от выставленных оценок', async () => {
        const text = observePosterText();
        rateAll(10);
        await openShare();
        text.mockClear();
        selectShareLayout('tiers');
        const levels = () => text.mock.calls.map(([label]) => label).filter(label => /^[SABCDF]$/.test(label));
        expect(levels()).toEqual(['A', 'C', 'D', 'F']);
        button('[data-screen="result"]').click();
        rateAll(5);
        text.mockClear();
        await openShare();
        expect(levels()).toEqual(['A', 'C', 'D', 'F']);
    });

    it('сохраняет обмен и ручной выбор при изменении длины ряда и переходе между вкладками', async () => {
        const order = LIST_FIXTURE.entries.map(entry => entry.workId);
        const works = LIST_FIXTURE.works.map(work => ({ ...work, completedCount: 200000 }));
        const collection = createCollection({ ...LIST_FIXTURE, works, profile: store.get('ratings')!.profile }, order, 'ratings');
        setOrder(collection, order.map(id => [id]));
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        observePosterText();
        await openShare();
        selectShareLayout('tiers');
        const cells = () => [...root.querySelectorAll<HTMLButtonElement>('.collage-work button')].map(cell => cell.value);
        const canvas = root.querySelector('.collage-preview canvas');
        button(`.collage-work button[value="${order[2]}"]`).click();
        button(`.collage-picker-options button[value="${order[3]}"]`).click();
        const swapped = [order[0], order[1], order[3], order[2], ...order.slice(4)];
        expect(cells()).toEqual(swapped);
        expect(root.querySelector('.collage-preview canvas')).toBe(canvas);
        toggleFilter('popularity', 'popular');
        expect(cells()).toEqual(order);
        toggleFilter('popularity', 'popular');
        button('[data-screen="result"]').click();
        await openShare();
        expect(cells()).toEqual(swapped);
        button('[data-tier="C"] button:last-child').click();
        expect(cells()).toEqual(swapped.filter(id => id !== order[2]));
        expect(button('[data-tier="C"] button:last-child').disabled).toBe(true);
        button('[data-tier="C"] button:first-child').click();
        expect(cells()).toEqual(swapped);
        expect(button('[data-tier="C"] button:first-child').disabled).toBe(true);
        const count = root.querySelector<HTMLInputElement>('[name="tier-count"]')!;
        expect([count.type, count.min, count.max]).toEqual(['range', '4', '7']);
        expect(count.value).toBe('5');
        count.value = '4';
        const beforeResize = root.querySelector('.collage-preview canvas');
        count.dispatchEvent(new Event('input', { bubbles: true }));
        expect(root.querySelector('.collage-preview canvas')).toBe(beforeResize);
        expect(cells()).toEqual(swapped);
        button('[data-screen="result"]').click();
        await openShare();
        expect(root.querySelector<HTMLInputElement>('[name="tier-count"]')!.value).toBe('4');
    });

    /** Открывает тир-лист, где ряды C и D можно расширить сверх начального лимита. */
    async function openTierList() {
        const order = Array.from({ length: 22 }, (_, i) => String(i + 1));
        const collection = createCollection({
            ...LIST_FIXTURE, profile: store.get('ratings')!.profile,
            works: order.map(id => ({ ...LIST_FIXTURE.works[0]!, id, completedCount: id === '16' ? 200000 : 0 })),
            entries: order.map(id => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
        }, order, 'ratings');
        setOrder(collection, order.map(id => [id]));
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        observePosterText();
        await openShare();
        selectShareLayout('tiers');
    }

    it('подгоняет ширину тир-листа под самый длинный видимый ряд и сохраняет размер обложек', async () => {
        await openTierList();
        const canvas = root.querySelector<HTMLCanvasElement>('.collage-preview canvas')!;
        const resolution = root.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
        resolution.value = '3';
        const width = canvas.width;
        const height = canvas.height;
        button('[data-tier="C"] button:first-child').click();
        expect(canvas.width).toBeGreaterThan(width);
        expect(resolution.selectedOptions[0]!.textContent).toBe(`${canvas.width * 1.5} × ${height * 1.5} px`);
        expect(canvas.height).toBe(height);
        const cells = root.querySelectorAll<HTMLElement>('.collage-work');
        expect(new Set(Array.from(cells, cell => cell.style.width)).size).toBe(1);
        button('[data-tier="C"] button:last-child').click();
        expect(canvas.width).toBe(width);
        button('[data-tier="D"] button:last-child').click();
        expect(canvas.width).toBe(width);
        button('[data-tier="C"] button:last-child').click();
        expect(canvas.width).toBeLessThan(width);
    });

    it('применяет общий размер ко всем макетам и пересчитывает разрешение при удалении заголовка', async () => {
        observePosterText();
        const sizes: number[][] = [];
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type) {
            sizes.push([this.width, this.height]);
            done(new Blob([], { type: type! }));
        });
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:collage');
        await openShare();
        const resolution = root.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
        const changeSize = (value: string) => {
            resolution.value = value;
            resolution.dispatchEvent(new Event('input', { bubbles: true }));
        };
        const canvas = root.querySelector<HTMLCanvasElement>('.collage-preview canvas')!;
        expect(resolution.value).toBe('2');
        expect(resolution.selectedOptions[0]!.textContent).toBe(`3200 × ${canvas.height} px`);
        changeSize('1');
        button('[data-zoom="in"]').click();
        expect(canvas.width).toBe(3200);
        button('.collage-actions .primary').click();
        await vi.waitFor(() => expect(sizes).toEqual([[1600, canvas.height / 2]]));
        selectShareLayout('list');
        expect(resolution.value).toBe('1');
        expect(resolution.selectedOptions[0]!.textContent).toBe('1080 × 936 px');
        changeSize('3');
        const heading = root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        heading.value = '';
        heading.dispatchEvent(new Event('input', { bubbles: true }));
        expect(resolution.selectedOptions[0]!.textContent).toBe('3240 × 2424 px');
        button('.collage-actions .primary').click();
        await vi.waitFor(() => expect(sizes.slice(1)).toEqual([[3240, 2424]]));
        selectShareLayout('wide');
        expect(resolution.value).toBe('3');
        toggleFilter('kind', 'movie');
        expect(resolution.closest('details')!.hidden).toBe(true);
        button('[data-reset-collage-filters]').click();
        expect(resolution.closest('details')!.hidden).toBe(false);
        expect(resolution.value).toBe('3');
        selectShareLayout('list');
        expect(resolution.value).toBe('3');
    });

    it('начинает со среднего JPG и запоминает выбор без скачивания после перезапуска', async () => {
        observePosterText();
        await openShare();
        const scale = () => root.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
        const format = () => root.querySelector<HTMLInputElement>('[name="export-format"]:checked')!.value;
        expect([format(), scale().value]).toEqual(['jpg', '2']);
        selectShareLayout('list');
        root.querySelector<HTMLInputElement>('[name="export-format"][value="png"]')!.click();
        scale().value = '1';
        scale().dispatchEvent(new Event('input', { bubbles: true }));
        await startApp();
        await openShare();
        for (const layout of ['wide', 'tiers', 'opinion', 'genres', 'taste', 'list']) {
            selectShareLayout(layout);
            expect([format(), scale().value]).toEqual(['png', '1']);
        }
    });

    it('без доступа к хранилищу применяет выбор ко всем макетам до перезагрузки', async () => {
        localStorage.setItem('docchirank.collage-download', '{"format":"bmp","scale":"9"}');
        await startApp();
        observePosterText();
        await openShare();
        const scale = root.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
        expect(scale.value).toBe('2');
        expect(root.querySelector<HTMLInputElement>('[name="export-format"]:checked')!.value).toBe('jpg');
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Недоступно'); });
        scale.value = '3';
        scale.dispatchEvent(new Event('input', { bubbles: true }));
        selectShareLayout('tiers');
        expect(scale.value).toBe('3');
    });

    it('показывает размер и разрешение каждого файла и скачивает только выбранный формат', async () => {
        observePosterText();
        const png = new Blob([new Uint8Array(2 * 1024 ** 2)], { type: 'image/png' });
        const jpg = new Blob([new Uint8Array(240 * 1024)], { type: 'image/jpeg' });
        const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => {
            done(type === 'image/jpeg' ? jpg : png);
        });
        const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:collage');
        await openShare();
        const trigger = button('.collage-actions .primary');
        const section = root.querySelector<HTMLDetailsElement>('.collage-options > .collage-download:last-child')!;
        const format = (value: string) => section.querySelector<HTMLInputElement>(`[name="export-format"][value="${value}"]`)!;
        expect(trigger.textContent).toBe('Скачать');
        expect(trigger.hasAttribute('aria-expanded')).toBe(false);
        expect(format('jpg').checked).toBe(true);
        expect(encode).not.toHaveBeenCalled();
        section.querySelector('summary')!.click();
        const choice = (value: string) => format(value).closest('label')!;
        await vi.waitFor(() => expect(choice('jpg').querySelector('strong')!.textContent).toBe('240 КБ'));
        expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.95);
        expect(choice('png').querySelector('strong')!.textContent).toBe('2 МБ');
        expect(choice('jpg').querySelector('strong')!.textContent).toBe('240 КБ');
        expect(choice('jpg').querySelector('small')!.textContent).toBe('(3200 × 1336 px)');
        expect(download).not.toHaveBeenCalled();
        format('jpg').click();
        expect(download).not.toHaveBeenCalled();
        trigger.click();
        await vi.waitFor(() => expect(url).toHaveBeenCalledWith(jpg));
        expect((download.mock.contexts[0] as HTMLAnchorElement).download).toBe('DocchiRank-top.jpg');
        format('png').click();
        trigger.click();
        await vi.waitFor(() => expect(url).toHaveBeenLastCalledWith(png));
        expect((download.mock.contexts[1] as HTMLAnchorElement).download).toBe('DocchiRank-top.png');
        expect(encode).toHaveBeenCalledTimes(2);
        selectShareLayout('list');
        expect(format('png').checked).toBe(true);
        format('jpg').click();
        selectShareLayout('wide');
        expect(format('jpg').checked).toBe(true);
    });

    it('после изменения заголовка скачивает только свежую версию коллажа', async () => {
        observePosterText();
        const pending: BlobCallback[] = [];
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(done => { pending.push(done); });
        const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:collage');
        await openShare();
        const trigger = button('.collage-actions .primary');
        trigger.click();
        await vi.waitFor(() => expect(pending).toHaveLength(1));
        const heading = root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        heading.value = 'Мой новый топ';
        heading.dispatchEvent(new Event('input', { bubbles: true }));
        trigger.click();
        await vi.waitFor(() => expect(pending).toHaveLength(2));
        const fresh = new Blob(['fresh'], { type: 'image/jpeg' });
        pending[0]!(new Blob(['old'], { type: 'image/jpeg' }));
        pending[1]!(fresh);
        await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
        expect(url).toHaveBeenCalledWith(fresh);
    });

    it('при скачивании одним нажатием не выдаёт PNG за JPG', async () => {
        observePosterText();
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(done => done(new Blob([], { type: 'image/png' })));
        const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        await openShare();
        root.querySelector<HTMLInputElement>('[name="export-format"][value="jpg"]')!.click();
        button('.collage-actions .primary').click();
        await vi.waitFor(() => expect(root.querySelector('.collage-actions [role="status"]')!.textContent).toContain('Не удалось'));
        expect(download).not.toHaveBeenCalled();
    });

    it('возвращает вытесненную обложку, когда при расширении тира автоподбор совпал с ручной заменой', async () => {
        await openTierList();
        const row = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-work button[aria-label*="Тир D"]'),
            cell => cell.value);
        button('[data-tier="D"] button:last-child').click();
        expect(row()).toEqual(['15', '16', '17', '18']);
        button('[data-tier="D"] button:last-child').click();
        button('.collage-work button[value="16"]').click();
        const options = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button'), item => item.value);
        expect(options()).toEqual(['16', '18', '14']);
        button('.collage-picker-more').click();
        expect(options()).toEqual(['16', '18', '14', '15', '17', '19']);
        button('.collage-picker-options button[value="18"]').click();
        expect(row()).toEqual(['15', '18', '17']);
        button('[data-tier="D"] button:first-child').click();
        expect(row()).toEqual(['15', '18', '16', '17']);

        // После расширения вторая ячейка занята вручную, а третья вернулась из автоподбора.
        button('.collage-work button[value="18"]').click();
        button('.collage-picker-more').click();
        button('.collage-picker-options button[value="19"]').click();
        expect(row()).toEqual(['15', '19', '16', '17']);
        selectShareLayout('wide');
        selectShareLayout('tiers');
        expect(row()).toEqual(['15', '19', '16', '17']);
        button('[data-screen="result"]').click();
        await openShare();
        expect(row()).toEqual(['15', '19', '16', '17']);
    });

    it('фильтрует топ по эпохам и возвращает неизвестные даты только для всех эпох', async () => {
        const collection = store.get('ratings')!;
        const fillText = observePosterText();
        collection.works.find(work => work.id === ids[0])!.releaseDate = '1999';
        collection.works.find(work => work.id === ids[1])!.releaseDate = '2000-01-01';
        collection.works.find(work => work.id === ids[2])!.releaseDate = '2021';
        await store.set(collection);
        await startApp();
        await openShare();
        selectShareLayout('list');
        const heading = root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        const selectEra = (value: string) => {
            fillText.mockClear();
            toggleFilter('era', value);
            return fillText.mock.calls.map(([text]) => text).filter(text => /^0\d$/.test(text));
        };
        expect(selectEra('recent')).toEqual([]);
        expect(root.querySelector('#collage-top button')).toBeNull();
        toggleFilter('era', 'recent');
        expect(selectEra('old')).toEqual(['01', '02']);
        expect(heading.value).toBe('Мой топ аниме');
        heading.value = 'Личные фавориты';
        heading.dispatchEvent(new Event('input', { bubbles: true }));
        expect(selectEra('old')).toEqual(['01', '02', '03', '04']);
        expect(fillText.mock.calls.map(([text]) => text)).toContain('Личные фавориты');
        const canvas = root.querySelector('.collage-preview canvas');
        const reset = button('.collage-heading-reset');
        reset.click();
        expect(heading.value).toBe('Мой топ аниме');
        expect(root.querySelector('.collage-preview canvas')).toBe(canvas);
        expect(reset.disabled).toBe(true);
        selectEra('old');
        expect(root.querySelector('.collage-preview canvas')).toBe(canvas);
        expect(heading.value).toBe('Мой топ аниме');
    });

    it('при фильтрации сетки сохраняет заголовок и обновляет только изменившиеся ячейки', async () => {
        const order = Array.from({ length: 11 }, (_, i) => String(i + 1));
        const snapshot = {
            ...LIST_FIXTURE, profile: store.get('ratings')!.profile,
            works: order.map(id => ({ ...LIST_FIXTURE.works[0]!, id, russian: 'Тайтл ' + id, releaseDate: id === '10' ? '2000' : '2022' })),
            entries: order.map(id => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
        };
        const collection = createCollection(snapshot, order, 'ratings');
        setOrder(collection, order.map(id => [id]));
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        const text = observePosterText();
        await openShare();
        const heading = root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        const initial = heading.value;
        text.mockClear();
        toggleFilter('era', 'recent');
        expect(heading.value).toBe(initial);
        expect(text.mock.calls.map(([label]) => label).filter(label => label.startsWith('Тайтл'))).toEqual(['Тайтл 11']);
        text.mockClear();
        toggleFilter('era', 'ancient');
        expect(text).not.toHaveBeenCalled();
    });

    it('сохраняет порядок палитр и выбирает исходную палитру каждого формата', async () => {
        observePosterText();
        await openShare();
        const defaults = { wide: 0, list: 1, tiers: 2, genres: 3, taste: 0, opinion: 2 };
        for (const [layout, selected] of Object.entries(defaults)) {
            selectShareLayout(layout);
            const choices = [...root.querySelectorAll<HTMLInputElement>('[name="palette"]')];
            expect(choices.map(input => input.closest('label')!.lastChild!.textContent!.trim()))
                .toEqual(['Кобальт', 'Бумага', 'Классика', 'Сирень']);
            expect(choices.findIndex(input => input.checked)).toBe(selected);
        }
    });

    it('после перезапуска восстанавливает палитру каждого макета, включая последний выбор без скачивания', async () => {
        observePosterText();
        await openShare();
        const selected = { wide: '1', list: '3', tiers: '0', genres: '2', taste: '3', opinion: '1' };
        for (const [layout, value] of Object.entries(selected)) {
            selectShareLayout(layout);
            root.querySelector<HTMLInputElement>(`[name="palette"][value="${value}"]`)!.click();
        }
        await startApp();
        await openShare();
        const current = () => root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value;
        expect(current()).toBe(selected.wide);
        for (const [layout, value] of Object.entries(selected)) {
            selectShareLayout(layout);
            expect(current()).toBe(value);
        }
    });

    it('игнорирует неизвестную палитру и при ошибке записи запоминает выбор до перезагрузки', async () => {
        localStorage.setItem('docchirank.collage-palette.wide', 'Неизвестная');
        localStorage.setItem('docchirank.collage-palette.list', 'Сирень');
        await startApp();
        observePosterText();
        await openShare();
        const current = () => root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value;
        expect(current()).toBe('0');
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Недоступно'); });
        root.querySelector<HTMLInputElement>('[name="palette"][value="2"]')!.click();
        selectShareLayout('list');
        expect(current()).toBe('3');
        selectShareLayout('wide');
        expect(current()).toBe('2');
    });

    it('меняет палитру на прежнем холсте и при вводе заголовка обновляет только шапку', async () => {
        const collection = store.get('ratings')!;
        collection.works.find(work => work.id === ids[0])!.genres = [{ id: '1', name: 'Драма' }];
        await store.set(collection);
        await startApp();
        const text = observePosterText();
        await openShare();
        const layout = root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
        const heading = root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        for (const format of ['list', 'wide', 'genres', 'tiers']) {
            layout.value = format;
            layout.dispatchEvent(new Event('input', { bubbles: true }));
            const canvas = root.querySelector('.collage-preview canvas');
            expect(canvas).not.toBeNull();
            const preview = root.querySelector<HTMLElement>('.collage-preview')!;
            const initialRatio = Number(preview.style.getPropertyValue('--ratio'));
            const control = root.querySelector('.collage-work button');
            root.querySelector<HTMLInputElement>('[name="palette"]:not(:checked)')!.click();
            expect(root.querySelector('.collage-preview canvas')).toBe(canvas);
            expect(root.querySelector('.collage-work button')).toBe(control);
            for (const value of ['Мои сериалы', 'Мои', '', '  ', 'Новый заголовок']) {
                text.mockClear();
                heading.value = value;
                heading.dispatchEvent(new Event('input', { bubbles: true }));
                expect(root.querySelector('.collage-preview canvas')).toBe(canvas);
                const ratio = Number(preview.style.getPropertyValue('--ratio'));
                if (value.trim()) expect(ratio).toBe(initialRatio);
                else expect(ratio).toBeGreaterThan(initialRatio);
                expect(text.mock.calls.map(([label]) => label)).toEqual([format === 'tiers' ? value.toUpperCase() : value]);
            }
        }
    });

    it('хранит настройки отдельно для каждого формата и показывает год только под горизонтальными обложками', async () => {
        const collection = store.get('ratings')!;
        collection.works.find(work => work.id === ids[0])!.releaseDate = '2009-04';
        await store.set(collection);
        await startApp();
        const text = observePosterText();
        await openShare();
        selectShareLayout('list');
        const heading = root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        heading.value = 'Мои фавориты';
        heading.dispatchEvent(new Event('input', { bubbles: true }));
        const layout = root.querySelector<HTMLSelectElement>('.collage-page [name="collage-layout"]')!;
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
        root.querySelector<HTMLInputElement>('[name="palette"][value="3"]')!.click();
        button('[data-zoom="in"]').click();
        const horizontal = selectLayout('wide');
        expect(horizontal).toContain('Мой топ аниме');
        expect(button('.collage-zoom .text-button').textContent).toBe('100%');
        expect(root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value).toBe('0');
        expect(horizontal).toContain('2009');
        expect(horizontal.filter(label => label === '—')).toHaveLength(3);
        expect(selectLayout('list')).not.toContain('2009');
        expect(heading.value).toBe('Мои фавориты');
        selectLayout('tiers');
        expect(heading.value).toBe('');
        button('.collage-heading-reset').click();
        expect(heading.value).toBe('Мой тир-лист');
        expect(root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value).toBe('3');
        expect(button('.collage-zoom .text-button').textContent).toBe('125%');
        selectLayout('list');
        expect(heading.value).toBe('Мои фавориты');
    });

    it('выбирает лидеров самых частых жанров, меняет жанры местами и учитывает период', async () => {
        const collection = store.get('ratings')!;
        const genres = Array.from({ length: 10 }, (_, i) => ({ id: String(i + 1), name: `Жанр ${i + 1}` }));
        ids.forEach((id, i) => {
            const work = collection.works.find(item => item.id === id)!;
            work.genres = [genres.slice(8), genres.slice(0, 9), genres.slice(8, 9), genres.slice(8)][i]!;
            if (i === 3) work.completedCount = 1000;
            if (i === 2) work.coverUrl = 'https://shikimori.io/uploads/poster/animes/123/main.webp';
            work.russian = `Тайтл ${i}`;
            work.releaseDate = i === 3 ? String(new Date().getFullYear()) : '2000';
        });
        await store.set(collection);
        await startApp();
        const text = observePosterText();
        await openShare();
        text.mockClear();
        selectShareLayout('genres');
        const cells = () => [...root.querySelectorAll<HTMLButtonElement>('.collage-tags button[data-cell]')]
            .sort((a, b) => Number(a.dataset.cell) - Number(b.dataset.cell));
        const canvas = root.querySelector('.collage-preview canvas')!;
        expect(cells().map(cell => cell.value)).toEqual(['genre:9', 'genre:10', 'genre:1']);
        const labels = () => text.mock.calls.map(([label]) => label).filter(label => /^(Тайтл|Жанр) /.test(label));
        expect(labels()).toEqual(['Тайтл 0', 'Жанр 9', 'Тайтл 3', 'Жанр 10', 'Тайтл 1', 'Жанр 1']);
        button('.collage-work button').click();
        root.querySelector('.collage-picker[open]')!.dispatchEvent(new Event('cancel', { cancelable: true }));
        expect(root.querySelector('.collage-picker[open]')).toBeNull();
        expect(cells()[0]!.value).toBe('genre:9');
        button('.collage-work button').click();
        const options = [...root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button')];
        expect(options.map(option => option.value)).toEqual(ids.slice(0, 3));
        expect(options[2]!.textContent).toContain('Тайтл 2');
        expect(options[2]!.querySelector('img')?.src).toBe('https://shikimori.io/uploads/poster/animes/123/main.webp');
        text.mockClear();
        options[2]!.click();
        expect(root.querySelector('.collage-picker[open]')).toBeNull();
        expect(root.querySelector('.collage-preview canvas')).toBe(canvas);
        expect(labels()).toEqual(['Тайтл 2', 'Жанр 9']);
        const changeFirst = (value: string) => {
            cells()[0]!.click();
            text.mockClear();
            button(`.collage-tags button[value="genre:${value}"]`).click();
        };
        changeFirst('1');
        expect(labels()).toEqual(['Тайтл 2', 'Жанр 9', 'Тайтл 1', 'Жанр 1']);
        expect(cells()[2]!.value).toBe('genre:9');
        changeFirst('8');
        expect(labels().slice(0, 2)).toEqual(['Тайтл 1', 'Жанр 8']);
        toggleFilter('popularity', 'niche');
        button('.collage-work button').click();
        expect([...root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button')].map(item => item.value)).toEqual([ids[3]]);
        button('.collage-picker-options button').click();
        toggleFilter('popularity', 'niche');
        button('[data-screen="result"]').click();
        text.mockClear();
        await openShare();
        expect(labels()).toEqual(['Тайтл 1', 'Жанр 8', 'Тайтл 3', 'Жанр 10', 'Тайтл 2', 'Жанр 9']);
        text.mockClear();
        toggleFilter('era', 'recent');
        expect(labels()).toEqual(['Тайтл 3', 'Жанр 9']);
        selectShareLayout('list');
        selectShareLayout('genres');
        expect(cells()).toHaveLength(1);
    });

    it('учитывает франшизу из другой категории только при автоматическом выборе обложек', async () => {
        const works = LIST_FIXTURE.works.map((work, i) => ({
            ...work, communityScore: 8, franchise: i < 2 ? 'series' : null,
            genres: [{ id: '1', name: 'Драма' }],
            themes: i === 0 ? [{ id: '2', name: 'Школа' }] : [],
        }));
        const order = works.map(work => work.id);
        const collection = createCollection({ ...LIST_FIXTURE, works, profile: store.get('ratings')!.profile }, order, 'ratings');
        const tied = [order.slice(0, 3), order.slice(3)];
        setOrder(collection, tied);
        collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 3), 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 });
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        observePosterText();
        await openShare();
        selectShareLayout('genres');

        // «Школа» занимает первый тайтл. Второй из той же франшизы уступает третьему с такой же σ.
        const covers = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-work button'), cell => cell.value);
        expect(covers()).toEqual([order[0], order[2]]);
        button('.collage-work button[aria-label*="Драма"]').click();
        const cards = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button'), card => card.value);
        expect(cards()).toEqual(order.slice(0, 3));
        button('.collage-picker-more').click();
        expect(cards()).toEqual(order);
        button(`.collage-picker-options button[value="${order[1]}"]`).click();
        expect(covers()).toEqual([order[0], order[1]]);
    });

    it('после изменения оценок пересчитывает представителей жанров и сохраняет ручную замену', async () => {
        const order = Array.from({ length: 7 }, (_, i) => String(i + 1));
        const collection = createCollection({
            ...LIST_FIXTURE, profile: store.get('ratings')!.profile,
            works: order.map((id, i) => ({
                ...LIST_FIXTURE.works[0]!, id, communityScore: 8, franchise: i < 3 ? 'series' : null,
                genres: i < 2 ? [] : [{ id: '1', name: 'Драма' }],
                themes: i < 2 ? [{ id: '2', name: 'Школа' }] : [],
            })),
            entries: order.map(id => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
        }, order, 'ratings');
        const tied = [order.slice(0, 4), order.slice(4)];
        setOrder(collection, tied);
        collection.ratings = scaleFromCutoffs(tied, { ...fixedRatingCutoffs(tied, 8), 9: 4 });
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        observePosterText();
        await openShare();
        selectShareLayout('genres');
        const covers = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-work button'), cell => cell.value);
        expect(covers()).toEqual(['1', '4']);
        button('.collage-work button[aria-label*="Школа"]').click();
        button('.collage-picker-options button[value="2"]').click();
        expect(covers()).toEqual(['2', '4']);
        button('[data-screen="result"]').click();
        rateAll(10);
        await openShare();
        expect(covers()).toEqual(['2', '3']);
    });

    it('сохраняет ручной повтор и размер неполной сетки отдельно для каждого фильтра', async () => {
        const collection = store.get('ratings')!;
        const genres = [...ids, '99999'].map(id => ({ id, name: id }));
        for (const work of collection.works) {
            work.genres = genres;
            work.releaseDate = work.id === ids[3] ? '2000' : '2022';
        }
        await store.set(collection);
        await startApp();
        observePosterText();
        await openShare();
        selectShareLayout('genres');
        const cells = () => [...root.querySelectorAll<HTMLButtonElement>('.collage-work button')];
        expect(root.querySelector('.collage-tags details[open]')).toBeNull();
        expect(root.querySelector<HTMLInputElement>('[name="collage-heading"]')!.value).toBe('Лучшие в своём жанре');
        expect(cells().map(cell => cell.value)).toEqual(ids);
        cells()[1]!.click();
        button(`.collage-picker-options button[value="${ids[2]}"]`).click();
        const manual = [ids[0], ids[2], ids[2], ids[3]];
        expect(cells().map(cell => cell.value)).toEqual(manual);
        toggleFilter('era', 'recent');
        expect(cells().map(cell => cell.value)).toEqual(ids.slice(0, 3));
        toggleFilter('era', 'recent');
        selectShareLayout('list');
        selectShareLayout('genres');
        expect(cells().map(cell => cell.value)).toEqual(manual);
        button('[data-screen="result"]').click();
        await openShare();
        expect(cells().map(cell => cell.value)).toEqual(manual);
    });

    it('предлагает тройку лидеров, открывает полный список и сохраняет ручной выбор за пределами тройки', async () => {
        await persisted;
        const order = LIST_FIXTURE.works.map(work => work.id);
        const collection = createCollection({ ...LIST_FIXTURE, profile: store.get('ratings')!.profile }, order, 'ratings');
        setOrder(collection, order.map(id => [id]));
        for (const work of collection.works) work.genres = [{ id: '1', name: 'Драма' }];
        collection.works[0]!.themes = [{ id: '2', name: 'Школа' }];
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        observePosterText();
        await openShare();
        const layout = root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
        layout.value = 'genres';
        layout.dispatchEvent(new Event('input', { bubbles: true }));
        const cells = [...root.querySelectorAll<HTMLButtonElement>('.collage-work button')];
        expect(cells).toHaveLength(2);
        cells[1]!.click();
        expect(root.querySelector('#collage-picker-title')!.textContent).toContain('Драма');
        const cards = [...root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button')];
        expect(cards.map(card => card.value)).toEqual(order.slice(0, 3));
        expect(cards[0]!.querySelector('small')!.textContent).toContain('1');
        expect(cards[1]!.querySelector('small')).toBeNull();
        button('.collage-picker-more').click();
        const all = [...root.querySelectorAll<HTMLButtonElement>('.collage-picker-options button')];
        expect(all.map(card => card.value)).toEqual(order);
        const search = root.querySelector<HTMLInputElement>('.collage-picker input')!;
        search.value = 'ТВОЁ';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        expect(all.filter(card => !card.hidden).map(card => card.value)).toEqual([order[5]]);
        all[5]!.click();
        button('[data-screen="result"]').click();
        await openShare();
        const restored = [...root.querySelectorAll<HTMLButtonElement>('.collage-work button')];
        expect(restored[1]!.value).toBe(order[5]);
        restored[0]!.click();
        expect(root.querySelector('.collage-picker-more')).toBeNull();
        expect(root.querySelector('#collage-picker-title')!.textContent).toContain('Школа');
        expect(root.querySelector('.collage-picker-options small')).toBeNull();
    });

    it('размещает самые частые темы по углам и различает жанр и тему с одинаковым ID', async () => {
        const order = Array.from({ length: 9 }, (_, i) => String(i + 1));
        const tags = Array.from({ length: 6 }, (_, index) => ({ id: String(index + 1), name: String(index + 1) }));
        const collection = createCollection({
            ...LIST_FIXTURE, profile: store.get('ratings')!.profile,
            works: order.map((id, i) => ({
                ...LIST_FIXTURE.works[0]!, id, russian: `Тайтл ${i}`, genres: tags, themes: i === 0 ? [tags[5]!] : tags,
            })),
            entries: order.map(id => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
        }, order, 'ratings');
        setOrder(collection, order.map(id => [id]));
        await store.set(collection);
        await startApp();
        const text = observePosterText();
        await openShare();
        selectShareLayout('genres');
        const cells = [...root.querySelectorAll<HTMLButtonElement>('.collage-tags button[data-cell]')]
            .sort((a, b) => Number(a.dataset.cell) - Number(b.dataset.cell));
        expect(cells.map(cell => cell.value)).toEqual([
            'theme:6', 'genre:1', 'theme:1',
            'genre:2', 'genre:3', 'genre:4',
            'theme:2', 'genre:5', 'theme:3',
        ]);
        cells[1]!.click();
        text.mockClear();
        expect(root.querySelector('.collage-picker')).toBeNull();
        const replacement = button('.collage-tags button[value="theme:4"]');
        replacement.click();
        expect(text.mock.calls.map(([label]) => label)).toEqual(['Тайтл 1', '4']);
        expect(replacement.dataset.cell).toBe('2');
        expect(cells[1]!.dataset.cell).toBeUndefined();
    });

    it('возвращает настройки коллажа и положение обеих вкладок после перехода', async () => {
        observePosterText();
        const table = root.querySelector<HTMLElement>('.result-table-wrap')!;
        table.scrollLeft = 74;
        const fold = button('[data-result-fold]');
        const score = fold.dataset.resultFold;
        fold.click();
        await openShare();
        const layout = root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
        layout.value = 'wide';
        layout.dispatchEvent(new Event('input', { bubbles: true }));
        root.querySelector<HTMLInputElement>('[name="palette"][value="3"]')!.click();
        const heading = root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        heading.value = 'Мой выбор';
        heading.dispatchEvent(new Event('input', { bubbles: true }));
        button('[data-zoom="in"]').click();
        root.querySelector<HTMLElement>('.collage-stage')!.scrollLeft = 90;
        root.querySelector<HTMLElement>('.collage-panel')!.scrollTop = 55;
        button('[data-screen="result"]').click();
        expect(root.querySelector('.result-table-wrap')!.scrollLeft).toBe(74);
        expect(button(`[data-result-fold="${score}"]`).getAttribute('aria-expanded')).toBe('false');
        await openShare();
        expect(root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!.value).toBe('wide');
        expect(root.querySelector<HTMLInputElement>('[name="collage-heading"]')!.value).toBe('Мой выбор');
        expect(root.querySelector<HTMLInputElement>('[name="palette"]:checked')!.value).toBe('3');
        expect(button('.collage-zoom .text-button').textContent).toBe('125%');
        expect(root.querySelector('.collage-stage')!.scrollLeft).toBe(90);
        expect(root.querySelector('.collage-panel')!.scrollTop).toBe(55);
    });

    it('ограничивает увеличение коллажа кнопкой и колёсиком до 200%', async () => {
        observePosterText();
        await openShare();
        const larger = button('[data-zoom="in"]');
        for (let i = 0; i < 4; i++) larger.click();
        expect(larger.disabled).toBe(true);
        root.querySelector('.collage-preview')!.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
        expect(button('.collage-zoom .text-button').textContent).toBe('200%');
    });

    it('меняет названия без перезагрузки обложек и сброса масштаба', async () => {
        const collection = store.get('ratings')!;
        collection.works.find(work => work.id === ids[0])!.coverUrl = 'https://shikimori.io/uploads/poster/animes/123/main.webp';
        await store.set(collection);
        await startApp();
        const fillText = observePosterText();
        await openShare();
        selectShareLayout('list');
        const image = root.querySelector('.collage-sheet img');
        expect(image).not.toBeNull();
        const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
        root.querySelector('.collage-preview')!.dispatchEvent(wheel);
        expect(wheel.defaultPrevented).toBe(true);
        fillText.mockClear();
        root.querySelector<HTMLInputElement>('[name="collage-title"][value="original"]')!.click();
        const work = store.get('ratings')!.works.find(item => item.id === ids[0])!;
        expect(root.querySelector('.collage-sheet img')).toBe(image);
        expect(fillText.mock.calls.map(([text]) => text)).toContain(work.name);
        expect(button('.collage-zoom .text-button').textContent).toBe('125%');
        button('[data-zoom="out"]').click();
        expect(button('.collage-zoom .text-button').textContent).toBe('100%');
    });

    it('загружает свежий список и экспортирует только оценки последнего применённого набора', async () => {
        const collection = store.get('ratings')!;
        collection.ratingSetIds = ids.slice(0, 3);
        collection.selectedIds = [ids[3]!];
        expect(await store.set(collection)).toBe('saved');
        await startApp();
        localStorage.removeItem('docchirank.shikimori-download-notice-seen');
        const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { });
        const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:shikimori-export');
        const row = {
            target_id: Number(ids[0]), target_type: 'Anime', target_title: 'Аниме', score: 0,
            status: 'completed', rewatches: 2, episodes: 12, text: 'Заметка'
        };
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
        expect(added[0]).toEqual({
            target_id: 1, target_type: 'Anime', target_title: 'Cowboy Bebop', target_title_ru: 'Ковбой Бибоп',
            score: grades()['1'], status: 'planned', episodes: 0, rewatches: 0, text: 'DocchiRank: 3;'
        });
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

    it('закрывает окно сохранения в Shikimori крестиком в заголовке', () => {
        button('[data-action="export-shikimori-json"]').click();
        const dialog = document.querySelector<HTMLDialogElement>('.shikimori-export-dialog')!;
        const close = dialog.querySelector<HTMLButtonElement>('header [data-close-export]')!;
        expect(close.getAttribute('aria-label')).toBe('Закрыть');
        expect(close.querySelector('svg')).not.toBeNull();
        expect(dialog.querySelector('footer')).toBeNull();
        close.click();
        expect(dialog.open).toBe(false);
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
        selectStatisticsTop(panel, 'genre');
        expect(counts(panel)).toEqual([5]);
        button(`${panel} [data-panel-group="ratingChart"]`).click();
        button(`${panel} [data-panel-group="moreGenres"]`).click();
        expect(counts(panel)).toEqual([7]);
        button(`${panel} [data-panel-group="statisticsTop"]`).click();
        expect(counts(panel)).toEqual([]);
        button(`${panel} [data-panel-group="statisticsTop"]`).click();
        button('[data-action="open-statistics"]').click();
        expect(root.querySelector(`${mobile} .rating-change-chart`)).toBeNull();
        selectStatisticsTop(mobile, 'theme');
        expect(counts(mobile)).toEqual([5]);
        button(`${mobile} [data-panel-group="moreThemes"]`).click();
        expect(counts(mobile)).toEqual([6]);
        selectStatisticsTop(mobile, 'genre');
        expect(counts(mobile)).toEqual([7]);
        button(`${mobile} [data-panel-group="moreGenres"]`).click();
        button(`${mobile} [data-panel-group="ratingChart"]`).click();
        expect(counts(mobile)).toEqual([5]);
        expect(root.querySelector(`${mobile} .rating-change-chart`)).not.toBeNull();
        const ids = Array.from(root.querySelectorAll('[id]'), node => node.id);
        expect(new Set(ids).size).toBe(ids.length);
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
        const panel = '#panel-statistics-options';
        const rows = () => movers(root.querySelector(panel)!);
        expect(rows()).toEqual(['Врата Штейна 4 → 8 +4']);
        selectStatisticsTop(panel, 'losses');
        expect(rows()).toEqual(['Унесённые призраками 9 → 7 -2']);
        selectStatisticsTop(panel, 'genre');
        expect(rows()).toEqual(['Драма (2) №2 → №1 +1', 'Комедия (1) №1 → №2 -1']);
        selectStatisticsTop(panel, 'theme');
        expect(rows()).toEqual(['Школа (1) №1 → №1 0']);
        selectStatisticsTop(panel, 'gains');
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
        selectStatisticsTop('#mobile-statistics-dialog', 'genre');
        expect(movers(statistics)).toContain('Драма (2) №2 → №1 +1');
        selectStatisticsTop('#mobile-statistics-dialog', 'losses');
        expect(movers(statistics)).toContain('Унесённые призраками 9 → 8 -1');
        const row = root.querySelector<HTMLElement>(`[data-ordered-id="${ids[3]}"]`)!;
        const scroll = vi.spyOn(row, 'scrollIntoView');
        statistics.querySelector<HTMLButtonElement>('.rating-mover-link')!.click();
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

    it('после Escape позволяет вернуться к пересчёту только конфликтующих оценок', async () => {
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
        expect(dialog.querySelectorAll('[data-action="reevaluate-ratings"]')).toHaveLength(1);
        const beforeClose = store.get('ratings');
        // В happy-dom имитируем стандартное закрытие по Escape после события cancel.
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
        expect(dialog.open).toBe(false);
        const reopen = button('[data-action="open-rating-reevaluation"]');
        expect(reopen).not.toBeNull();
        await vi.waitFor(() => expect(document.activeElement === reopen).toBe(true));
        expect(reopen.getAttribute('aria-controls')).toBe(dialog.id);
        button('[data-panel-group="settings"]').click();
        expect(root.querySelector('.rating-reevaluation-dialog[open]')).toBeNull();
        expect(root.querySelector('[name="rating-method"]')).toBeNull();
        expect(button('.nav-step[data-screen="share"]').disabled).toBe(true);
        expect(store.get('ratings')).toEqual(beforeClose);
        expect(store.set).not.toHaveBeenCalled();
        button('[data-action="open-rating-reevaluation"]').click();
        expect(dialog.open).toBe(true);
        expect([...dialog.querySelectorAll('li')].map(item => item.textContent)).toEqual(titles);
        button('[data-close-reevaluation]').click();
        await vi.waitFor(() => expect(document.activeElement === reopen).toBe(true));
        expect(store.set).not.toHaveBeenCalled();
        reopen.click();
        expect(button('[data-action="export-shikimori-json"]').disabled).toBe(true);
        button('[data-action="reevaluate-ratings"]').click();
        await persisted;

        expect(root.querySelector('.rating-reevaluation-dialog')).toBeNull();
        expect(root.querySelector('[data-action="open-rating-reevaluation"]')).toBeNull();
        expect(root.querySelector('[name="rating-method"]')).not.toBeNull();
        expect(button('.nav-step[data-screen="share"]').disabled).toBe(false);
        expect(store.set).toHaveBeenCalledOnce();
        expect(store.get('ratings')!.orderedIds).toEqual(newOrder);
        expect(store.get('ratings')!.ratingTransition).toBeUndefined();
        const confirmed = { [first]: originalGrades[first], [third]: 10, [second]: 10, [last]: originalGrades[last] };
        expect(grades()).toEqual(confirmed);
        expect(button('[data-action="export-shikimori-json"]').disabled).toBe(false);
        await startApp();
        expect(root.querySelector('.rating-reevaluation-dialog')).toBeNull();
        expect(grades()).toEqual(confirmed);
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

    function resize(innerWidth: number): void {
        Object.assign(window, { innerWidth });
        window.dispatchEvent(new Event('resize'));
    }

    it.each([
        ['settings', 'open-settings'], ['statistics', 'open-statistics'], ['distribution', 'open-rating-distribution'],
    ])('закрывает мобильное окно %s при переходе от 900 к 901 пикселю', (name, action) => {
        const width = window.innerWidth;
        try {
            resize(900);
            const toggle = button(`[data-action="${action}"]`);
            const dialog = root.querySelector<HTMLDialogElement>(`#mobile-${name}-dialog`)!;
            const panel = root.querySelector('#app-settings-panel')!;
            toggle.click();
            expect(dialog.open).toBe(true);
            resize(901);
            expect(dialog.open).toBe(false);
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            expect(root.querySelector('.app-shell > #app-settings-panel')).toBe(panel);
        } finally {
            resize(width);
        }
    });

    it('скрывает старую оценку только в узком результате и запоминает ручное включение', () => {
        const width = window.innerWidth;
        const toggle = () => root.querySelector<HTMLInputElement>('[name="display-field"][value="userScore"]')!;
        try {
            resize(900);
            expect(toggle().checked).toBe(false);
            expect(root.querySelector('.result-score-column, .result-table [data-card-field="userScore"]')).toBeNull();
            expect(root.querySelector('.result-new-score-column')).not.toBeNull();
            resize(901);
            expect(root.querySelector('.result-score-column')).not.toBeNull();
            resize(360);
            button('nav [data-screen="selection"]').click();
            expect(toggle().checked).toBe(true);
            button('nav [data-screen="result"]').click();
            expect(toggle().checked).toBe(false);
            button('[data-action="open-settings"]').click();
            toggle().click();
            expect(root.querySelectorAll('.result-table [data-card-field="userScore"]')).toHaveLength(4);
            button('#mobile-settings-dialog [data-close-settings]').click();
            resize(1024);
            toggle().click();
            expect(root.querySelector('.result-score-column')).toBeNull();
            resize(360);
            expect(toggle().checked).toBe(true);
            expect(root.querySelector('.result-score-column')).not.toBeNull();
        } finally {
            resize(width);
        }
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
        await dispose?.();
        document.body.innerHTML = '<div id="app"></div>';
        root = document.querySelector<HTMLElement>('#app')!;
        dispose = mountApp(root, { demo: demoSource, shikimori: { load: vi.fn(), enrich: vi.fn(), lookupProfile, loadExport } }, store);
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
async function startApp(enrich: ListMetadataSource['enrich'] = vi.fn(), share?: ShareScreen): Promise<void> {
    await dispose?.();
    await persisted;
    document.body.innerHTML = '<div id="app"></div>';
    root = document.querySelector<HTMLElement>('#app')!;
    store = await BrowserCollectionStore.open(database);
    const save = store.set.bind(store);
    vi.spyOn(store, 'set').mockImplementation(collection => persisted = save(collection));
    dispose = mountApp(root, { demo: demoSource, shikimori: { load: vi.fn(), enrich, lookupProfile, loadExport } }, store, new BrowserSelectionStore(storage), share);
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

/** Записывает видимые подписи постера в среде без Canvas. */
function observePosterText() {
    const fillText = vi.fn();
    const context = {
        save: vi.fn(), restore: vi.fn(), rect: vi.fn(), clip: vi.fn(), drawImage: vi.fn(),
        fillText, scale: vi.fn(), translate: vi.fn(), arc: vi.fn(), lineTo: vi.fn(), roundRect: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), fill: vi.fn(),
        measureText: () => ({ width: 100 }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        return { ...context, canvas: this } as unknown as CanvasRenderingContext2D;
    });
    return fillText;
}

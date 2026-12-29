import { expect, it } from 'vitest';
import { chooseTitle } from './collage-cells';
import { layouts } from './collage-formats';
import { buildCollage } from './collage-model';
import { ShareDrafts, type FormatDraft } from './share-drafts';
import { sameShareData, type ShareViewData } from './share-view-data';

function rating(): ShareViewData {
    const genres = ['1', '2', '3', '4'].map(id => ({ id, name: 'Жанр ' + id }));
    return {
        id: 'a', media: 'anime', heading: 'Топ', tag: '', author: 'user', groupCount: 1, canRefresh: false,
        ranked: Array.from({ length: 5 }, (_, i) => ({
            id: String(i), place: 0, russian: 'Тайтл ' + i, original: String(i), kind: i ? 'tv' : 'movie',
            year: NaN, cover: null, genres, themes: [], franchise: null, popularity: undefined, popularityIndex: undefined,
            ratings: {
                user: { score: 9, expected: 7, zScore: 2 }, community: { score: 5, expected: 7, zScore: -2 },
                group: 'high-low',
            },
        })),
    };
}

function settings(): FormatDraft {
    return {
        heading: null, filters: { kind: new Set(), era: [], genre: new Set(), theme: new Set(), popularity: new Set() },
        tierLimit: 4, opinionColumns: 3, original: false, expanded: new Map(), zoom: '1.5', left: 30, top: 10,
    };
}

it.each(layouts)('изолирует %s по рейтингу, возвращает настройки и освобождает удалённый черновик', layout => {
    const drafts = new ShareDrafts();
    const draft = drafts.forRating('a');
    draft.layout = layout;
    const saved = settings();
    draft.formats.set(layout, saved);
    expect(buildCollage(rating(), draft, saved).collage?.top.layout).toBe(layout);
    expect(drafts.forRating('b').formats.size).toBe(0);
    expect(drafts.forRating('a').formats.get(layout)).toEqual(saved);
    saved.filters.kind = new Set(['ova']);
    expect(buildCollage(rating(), draft, saved).collage).toBeUndefined();
    drafts.forget('a');
    expect(drafts.forRating('a').formats.size).toBe(0);
});

it('разрешает повтор в категориях, разделяет фильтры и использует новые метаданные при возврате', () => {
    const data = rating();
    const draft = new ShareDrafts().forRating('a');
    draft.layout = 'genres';
    const options = settings();
    const grid = () => buildCollage(data, draft, options).collage!.selection!;
    const ids = () => grid().cells.map(cell => cell.chosen.id);
    const selection = grid();
    expect(chooseTitle(selection, 0, selection.cells[0]!.works[2]!)).toEqual([0]);
    expect(ids()).toEqual(['2', '1', '2', '3']);
    options.filters.kind = new Set(['tv']);
    expect(ids()).toEqual(['1', '2', '3', '4']);
    options.filters.kind = new Set();
    data.ranked[2]!.cover = '/new.webp';
    data.ranked[2]!.russian = 'Новое название';
    data.ranked[2]!.ratings!.user.zScore = -1;
    expect(grid().cells[0]!.chosen).toMatchObject({ id: '2', title: 'Новое название', cover: '/new.webp' });
    data.ranked[2]!.genres = [];
    expect(ids()).not.toContain('2');
});

it('обменивает обложки в одном тире и возвращает скрытую ручную позицию после расширения', () => {
    const data = rating();
    const draft = new ShareDrafts().forRating('a');
    draft.layout = 'tiers';
    const row = () => buildCollage(data, draft, settings()).collage!.selection!;
    const selection = row();
    const ids = selection.cells.map(cell => cell.chosen.id);
    const last = selection.cells.at(-1)!;
    expect(chooseTitle(selection, 0, last.chosen)).toEqual([3, 0]);
    draft.tierCounts.set(last.tier!, 2);
    expect(row().cells).toHaveLength(2);
    draft.tierCounts.set(last.tier!, 4);
    expect(row().cells.map(cell => cell.chosen.id)).toEqual([ids[3], ids[1], ids[2], ids[0]]);
});

it('сравнивает данные по содержимому, включая оценки, метки и путь постера', () => {
    const data = rating();
    expect(sameShareData(data, structuredClone(data))).toBe(true);
    for (const change of [{ cover: '/a.png' }, { genres: [] }, { ratings: null }]) {
        const updated = structuredClone(data);
        Object.assign(updated.ranked[0]!, change);
        expect(sameShareData(data, updated)).toBe(false);
    }
});

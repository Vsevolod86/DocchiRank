import { expect, it } from 'vitest';
import { presetGroup, presetGroups, type ClassifiedTitle } from './collage-presets';

it('проверяет обе σ и не ослабляет минимальный разрыв даже при нехватке обложек', () => {
    const titles = [
        title('edge', 0.7, -0.35, 25), title('new', 0.5, -0.55), title('short', 0.7 - 1e-12, -0.35),
        title('neutral', 2, -0.19), title('weak', 0.49, -2),
        title('reverse', -0.75, 0.5), title('close', -0.5, 0.74), title('mild', -0.39, 2),
    ];
    const rows = presetGroups('opinion', titles, 5, new Map(), 1);
    expect(rows.map(row => row.works.map(item => item.id).sort())).toEqual([['edge', 'new'], ['reverse']]);
    expect(rows.map(row => row.chosen.length)).toEqual([2, 1]);
    expect(presetGroup('taste', titles[0]!)).toBe('high-low');
});

it('сохраняет границы охвата и исключает отрицательную σ Shikimori из популярных фаворитов', () => {
    expect(presetGroup('taste', title('a', 0.5, 0, 80))).toBe('popular');
    expect(presetGroup('taste', title('b', 0.5, 0, 30))).toBe('niche');
    for (const work of [title('c', 1, -0.01, 99), title('d', 1, 1, 79.99), title('e', 1, 1, 30.01),
        title('f', 1, 1), { ...title('g', 1, 1, 90), ratings: null }]) {
        expect(presetGroup('taste', work)).toBeUndefined();
    }
});

it('ценит выраженное расхождение с обеих сторон и отличает неизвестный охват от нулевого', () => {
    const titles = [
        title('one-sided', 3, -0.25, 0), title('zero', 1, -1.05, 0), title('unknown', 1, -1.05),
    ];
    const [row] = presetGroups('opinion', titles, 3, new Map(), 1);
    expect(row!.works.map(item => item.id)).toEqual(['unknown', 'zero', 'one-sided']);
});

it('учитывает редкие ряды и место до фильтрации, оставляя ручную замену на своей позиции', () => {
    const titles = [
        { ...title('a', 1, 0, 7), place: 2, franchise: 'series' },
        { ...title('b', 1, 0, 12), place: 3 },
        { ...title('c', 1, 0, 2), place: 4 },
        { ...title('d', 1, -1), place: 5, franchise: 'series' },
    ];
    const [niche] = presetGroups('taste', titles, 2, new Map(), 100);
    expect(niche!.works.map(item => item.id)).toEqual(['c', 'a', 'b']);
    expect(niche!.chosen.map(item => item.id)).toEqual(['b', 'c']);
    const saved = new Map([['niche:1', 'a']]);
    const [manual] = presetGroups('taste', titles, 2, saved, 100);
    expect(manual!.chosen.map(item => item.id)).toEqual(['c', 'a']);
});

it('снижает балл повторной франшизы только в коллаже и не дублирует прежнюю замену', () => {
    const titles = [1, 2, 1.9, 1.8, 1.5].map((z, i) => ({
        ...title(String(i), -1, z), franchise: i === 1 || i === 2 ? 'series' : null,
    }));
    const [row] = presetGroups('opinion', titles, 3, new Map(), 1);
    expect(row!.works.map(item => item.id)).toEqual(['1', '2', '3', '4', '0']);
    expect(row!.chosen.map(item => item.id)).toEqual(['1', '3', '4']);
    const saved = new Map([['low-high:0', '0'], ['low-high:4', '0']]);
    const [expanded] = presetGroups('opinion', titles, 5, saved, 1);
    expect(expanded!.chosen[0]!.id).toBe('0');
    expect(new Set(expanded!.chosen)).toEqual(new Set(titles));
});

/** Задаёт отклонения напрямую, чтобы проверить допуск независимо от общей группы оценок. */
function title(id: string, user: number, community: number, popularityIndex?: number): ClassifiedTitle {
    return {
        id, place: 0, franchise: null, popularity: undefined, popularityIndex,
        ratings: {
            group: 'normal-normal', user: { score: 7, expected: 6, zScore: user },
            community: { score: 8, expected: 7, zScore: community },
        },
    };
}

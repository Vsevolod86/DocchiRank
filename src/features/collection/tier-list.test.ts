import { expect, it } from 'vitest';
import { tierEnds, tierPositions } from './tier-list';

it('распределяет сотню разных мест по асимметричному колоколу', () => {
    const ranked = Array.from({ length: 100 }, (_, place) => ({ place }));
    expect(tierEnds(ranked)).toEqual([5, 14, 32, 59, 86, 100]);
});

it('сдвигает границу к ближайшему краю группы равных тайтлов', () => {
    const ranked = Array.from({ length: 100 }, (_, i) => ({ place: i >= 13 && i < 17 ? 13 : i }));
    expect(tierEnds(ranked)[1]).toBe(13);
});

it('берёт края рейтинга и середины интервалов в остальных тирах', () => {
    expect(tierPositions('S', 12, 3)).toEqual([0, 1, 2]);
    expect(tierPositions('F', 12, 3)).toEqual([9, 10, 11]);
    for (const tier of ['A', 'B', 'C', 'D']) {
        expect(tierPositions(tier, 15, 3)).toEqual([2, 7, 12]);
    }
});

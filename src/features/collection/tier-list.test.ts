import { expect, it } from 'vitest';
import { tierCoverPositions, tierEnds, tierReplacementOptions } from './tier-list';

it('распределяет сотню разных мест по асимметричному колоколу', () => {
    const ranked = Array.from({ length: 100 }, (_, place) => ({ place }));
    expect(tierEnds(ranked)).toEqual([5, 14, 32, 59, 86, 100]);
});

it('сдвигает границу к ближайшему краю группы равных тайтлов', () => {
    const ranked = Array.from({ length: 100 }, (_, i) => ({ place: i >= 13 && i < 17 ? 13 : i }));
    expect(tierEnds(ranked)[1]).toBe(13);
});

it('при одинаковых или неизвестных показателях берёт края рейтинга и середины интервалов', () => {
    const row = Array.from({ length: 15 }, () => title(undefined, 0));
    expect(tierCoverPositions('S', row, 3)).toEqual([0, 1, 2]);
    expect(tierCoverPositions('F', row, 3)).toEqual([12, 13, 14]);
    for (const tier of ['A', 'B', 'C', 'D'] as const) {
        expect(tierCoverPositions(tier, row, 3)).toEqual([2, 7, 12]);
    }
});

it('закрепляет только первое место S и выбирает все обложки F по популярности и позиции', () => {
    const row = [title(), title(0, 100), title(1, 0), title(3, 20), title(2, 70), title(0, 10)];
    expect(tierCoverPositions('S', row, 2)).toEqual([0, 3]);
    expect(tierCoverPositions('A', row, 1)).toEqual([3]);
    expect(tierCoverPositions('D', row, 1)).toEqual([1]);
    expect(tierCoverPositions('F', row, 1)).toEqual([1]);
    expect(tierCoverPositions('F', row, 2)).toEqual([1, 4]);
});

it('в B и C ограничивает выбор верхней половиной по σ только начиная с 16 тайтлов', () => {
    const row = Array.from({ length: 17 }, (_, i) => title(i, i === 0 ? 100 : i === 8 ? 20 : 0));
    for (const tier of ['B', 'C'] as const) {
        expect(tierCoverPositions(tier, row.slice(0, 15), 1)).toEqual([0]);
        expect(tierCoverPositions(tier, row.slice(0, 16), 1)).toEqual([8]);
        expect(tierCoverPositions(tier, row, 1)).toEqual([8]);
    }
    expect(tierCoverPositions('D', row, 1)).toEqual([0]);
    expect(tierCoverPositions('B', row.map(work => ({ ...work, ratings: null })), 1)).toEqual([0]);
});

it('без популярности делит на интервалы отобранную половину, при равенстве σ оставляет более высокий ранг', () => {
    const row = Array.from({ length: 17 }, (_, i) => title(i === 8 ? 7 : i));
    expect(tierCoverPositions('C', row, 7)).toEqual([7, 9, 11, 12, 13, 15, 16]);
});

it('снижает приоритет повторной франшизы, но допускает её при достаточном преимуществе', () => {
    const row = [title(0, 0), title(0, 100, 'series'), title(0, 100, 'series'), title(0, 90), title(0, 0)];
    expect(tierCoverPositions('D', row, 2)).toEqual([2, 3]);
    expect(tierCoverPositions('D', row, 3)).toEqual([1, 2, 3]);
});

it('при замене в B, C и D учитывает свободные промежутки, сохраняя весь тир без штрафа за франшизу', () => {
    const row = Array.from({ length: 17 }, (_, i) => title(i, 0));
    row[4] = title(4, 100, 'series');
    row[8] = title(8, 0, 'series');
    row[12] = title(12, 90);
    for (const tier of ['B', 'C', 'D'] as const) {
        const options = tierReplacementOptions(tier, row, [8]);
        expect(options).toHaveLength(row.length);
        expect(options.slice(0, 2)).toEqual([row[4], row[12]]);
        expect(tierReplacementOptions(tier, row, [4])[0]).toBe(row[12]);
    }
});

it('при замене в F учитывает близость к концу, ставит неизвестную популярность после нулевой', () => {
    const row = [title(5, 100), title(4, 0), title(3), title(2, 85), title(1)];
    expect(tierReplacementOptions('F', row, [3])).toEqual([row[3], row[0], row[1], row[4], row[2]]);
});

it('при увеличении ряда сохраняет выбранные тайтлы и добирает пропуски после известных значений', () => {
    const row = Array.from({ length: 12 }, (_, i) => i % 3 ? title() : title(i, i * 10));
    for (const tier of ['S', 'A', 'B', 'C', 'D', 'F'] as const) {
        let previous: number[] = [];
        for (let count = 1; count <= 7; count++) {
            const positions = tierCoverPositions(tier, row, count);
            expect(positions).toHaveLength(count);
            expect(positions).toEqual([...new Set(positions)].sort((a, b) => a - b));
            expect(positions).toEqual(expect.arrayContaining(previous));
            if (count === 4) expect(positions).toEqual([0, 3, 6, 9]);
            previous = positions;
        }
    }
});

/** Задаёт независимые показатели одного тайтла для отбора обложек. */
function title(zScore?: number, popularityIndex?: number, franchise: string | null = null) {
    return { ratings: zScore === undefined ? null : { user: { zScore } }, popularityIndex, franchise };
}

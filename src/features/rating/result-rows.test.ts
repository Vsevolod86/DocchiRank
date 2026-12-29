import { expect, it } from 'vitest';
import { indexWorks } from '../../entities/work/work-index';
import { changeCounts, gradeCounts } from './chart-data';
import { resultRows } from './result-rows';

const works = indexWorks(['2015', '2005', '2010'].map((releaseDate, i) => ({
    id: String(i), name: String(i), releaseDate, russian: null, coverUrl: null, communityScore: null, url: '',
})));

it('сортирует равных внутри места и считает границы вместе с пустыми интервалами', () => {
    const groups = [['0', '1'], ['2']];
    const rows = resultRows(works, { groups, editable: true, grades: { 0: 10, 1: 10, 2: 8 } });
    expect(rows.map(row => row.score)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(rows[0]?.ranks[0]).toMatchObject({ ids: ['1', '0'], rank: 1, position: 0 });
    expect(rows[1]).toEqual({ score: 9, ranks: [], boundary: 2 });
    expect(rows[2]?.ranks[0]).toMatchObject({ ids: ['2'], rank: 2, position: 2 });
    expect(groups[0]).toEqual(['0', '1']);
});

it('не объединяет несоседние равные баллы в промежуточном рейтинге', () => {
    const rows = resultRows(works, { groups: [['0'], ['1'], ['2']], editable: false, grades: { 0: 8, 2: 8 } });
    expect(rows.map(row => row.score)).toEqual([8, null, 8]);
    expect(rows.map(row => row.boundary)).toEqual([0, 1, 2]);
});

it('сохраняет пустые столбцы обеих диаграмм', () => {
    expect(gradeCounts({ a: 2, b: 2 }).map(bar => bar.count)).toEqual([0, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(changeCounts(new Map<string, -2 | 'new'>([['a', -2], ['b', 'new']])).map(bar => bar.count)).toEqual([1, 0, 0, 0, 0, 1]);
});

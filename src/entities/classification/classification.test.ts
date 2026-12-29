import { describe, expect, it } from 'vitest';
import { classifyTitles } from './classification';
import type { Score } from '../work/list-entry';
import type { Work } from '../work/model';
import { popularityById } from './popularity';

describe('классификация итоговых оценок', () => {
    it('различает все девять сочетаний на независимых шкалах', () => {
        const works: Work[] = [];
        const grades: Record<string, Score> = {};
        for (const user of [2, 6, 10] as const) {
            for (const communityScore of [6.9, 7.5, 8.1]) {
                const id = String(works.length + 1);
                works.push(work(id, { communityScore }));
                grades[id] = user;
            }
        }
        const classified = classifyTitles({ works, orderedIds: works.map(w => w.id) }, grades);
        expect([...classified.values()].map(item => item.ratings?.group)).toEqual([
            'low-low', 'low-normal', 'low-high',
            'normal-low', 'normal-normal', 'normal-high',
            'high-low', 'high-normal', 'high-high',
        ]);
    });

    it('исключает сам тайтл из тегов и общей средней, сохраняя различие жанра и темы с одним ID', () => {
        const genres = [{ id: '1', name: 'Драма' }];
        const themes = [{ id: '1', name: 'Школа' }];
        const works = [
            work('1', { genres, themes, communityScore: 5.5 }),
            work('2', { genres, communityScore: 7 }),
            work('3', { themes, communityScore: 9 }),
            work('4', { communityScore: 8 }),
            work('5', { genres, communityScore: null }),
            work('6', { themes, communityScore: 1 }),
        ];
        const collection = { works, orderedIds: works.map(w => w.id) };
        const grades = { 1: 10, 2: 9, 3: 6, 4: 3, 5: 1 } as const;
        const result = classifyTitles(collection, grades);
        const first = result.get('1')!.ratings!;
        expect(first.group).toBe('high-low');
        expect(first.user.expected).toBeCloseTo(6.057692, 6);
        expect(result.get('5')?.ratings).toBeNull();
        expect(result.get('6')?.ratings).toBeNull();
        const changed = classifyTitles(collection, { ...grades, 1: 2 });
        expect(changed.get('1')?.ratings?.user.expected).toBe(first.user.expected);
        expect(changed.get('1')?.ratings?.group).toBe('low-low');
    });

    it('берёт разброс Shikimori из каталога, даже если в личном списке все баллы сообщества одинаковы', () => {
        const works = ['1', '2', '3'].map(id => work(id, { communityScore: 7.1 }));
        const result = classifyTitles({ works, orderedIds: ['1', '2', '3'] }, { 1: 9, 2: 6, 3: 3 });
        const first = result.get('1')!.ratings!;
        expect(first.user.zScore).toBeCloseTo(1.837117);
        expect(first.community.zScore).toBeCloseTo(-0.48018, 5);
        expect(first.group).toBe('high-low');
    });

    it('сохраняет ориентир из отчёта при смене личной выборки и обновлении балла тайтла', () => {
        const title = work('21881', {
            communityScore: 6.72, genres: ['1', '2', '10', '22'].map(id => ({ id, name: id })),
            themes: [{ id: '103', name: '103' }],
        });
        const works = [title, work('2', { communityScore: 8 }), work('3', { communityScore: 5 })];
        const grades = { 21881: 8, 2: 6, 3: 3 } as const;
        const first = classifyTitles({ works, orderedIds: ['21881', '2'] }, grades).get('21881')!.ratings!;
        expect(first.community.expected).toBeCloseTo(7.430439, 6);
        expect(first.community.zScore).toBeCloseTo(-0.899309, 6);
        title.communityScore = 8.5;
        const updated = classifyTitles({ works, orderedIds: ['21881', '2', '3'] }, grades).get('21881')!.ratings!;
        expect(updated.community.expected).toBe(first.community.expected);
        expect(updated.group).toBe('high-high');
    });

    it('для манги и ранобэ применяет общую шкалу без вычитания одноимённых ID аниме', () => {
        const works = [work('1', { kind: 'manga', communityScore: 7 }), work('2', { kind: 'light_novel', communityScore: 8 })];
        const result = classifyTitles({ media: 'manga', works, orderedIds: ['1', '2'] }, { 1: 7, 2: 7 });
        const first = result.get('1')!.ratings!;
        const second = result.get('2')!.ratings!;
        expect(first.community.expected).toBe(second.community.expected);
        expect(first.community.expected).toBeCloseTo(7.48, 2);
        expect(first.group).toBe('normal-low');
        expect(second.group).toBe('normal-normal');
    });

    it('определяет популярность даже для единственного тайтла и не подменяет неизвестный охват нулём', () => {
        const works = [work('1', { communityScore: 8, completedCount: 0 }), work('2')];
        const result = classifyTitles({ works, orderedIds: ['1', '2'] }, { 1: 9 });
        expect(result.get('1')).toEqual({ ratings: null, popularity: { index: 0, group: 'niche' } });
        expect(result.get('2')).toEqual({ ratings: null, popularity: null });
    });
});

describe('фиксированные границы популярности', () => {
    it('не выделяет нишевые тайтлы в подборке из одних хитов', () => {
        const hits = [150_000, 180_000, 200_000, 270_000, 310_000].map(n => work(String(n), { completedCount: n }));
        const result = popularityById(hits);
        for (const hit of hits) expect(result.get(hit.id)?.group).toBe('popular');
    });

    it('совпадает с отчётом по обе стороны границ эпох, включая неполные даты', () => {
        const works = ['1999', '2000-01', '2021-12-01', '2022'].map(year =>
            work(year, { completedCount: 20_000, releaseDate: year }));
        const indices = [...popularityById(works).values()];
        expect(indices.map(p => p.group)).toEqual(['medium', 'niche', 'niche', 'medium']);
        expect(indices.map(p => Number(p.index.toFixed(3)))).toEqual([39.655, 29.544, 27.593, 38.584]);
    });

    it('сравнивает неизвестный год со всем каталогом, а год вне снимка со своей эпохой', () => {
        const result = popularityById([
            work('1', { completedCount: 70_000 }),
            work('2', { completedCount: 70_000, releaseDate: '2030' }),
        ]);
        expect(result.get('1')?.index).toBeCloseTo(66.635);
        expect(result.get('2')?.index).toBeCloseTo(83.493);
    });

    it('учитывает совпадающий охват в накопленной доле и применяет порог до округления', () => {
        const result = popularityById([
            work('1', { completedCount: 124_717, releaseDate: '2019' }),
            work('2', { completedCount: 124_718, releaseDate: '2019' }),
        ]);
        expect(result.get('1')?.group).toBe('medium');
        expect(result.get('2')?.group).toBe('popular');
    });
});

/** Собирает метаданные тайтла с явно заданными полями для проверки. */
function work(id: string, fields: Partial<Work> = {}): Work {
    return { id, name: id, russian: null, url: 'https://shikimori.io/animes/' + id, coverUrl: null, communityScore: null, ...fields };
}

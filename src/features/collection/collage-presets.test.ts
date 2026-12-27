import { expect, it } from 'vitest';
import { presetGroups, type ClassifiedTitle } from './collage-presets';

it('выбирает по расхождению шкал, по возможности разводит франшизы и не дублирует прежнюю замену', () => {
    const titles = [1, 4, 3, 2, 1.5].map((z, i): ClassifiedTitle => ({
        id: String(i), franchise: i === 1 || i === 2 ? 'series' : null, popularity: undefined,
        ratings: {
            group: 'low-high', user: { score: 3, expected: 6, zScore: -1 },
            community: { score: 8, expected: 7, zScore: z },
        },
    }));
    const rows = presetGroups('opinion', titles, 3, new Map());
    expect(rows.map(row => row.chosen.map(item => item.id))).toEqual([['1', '3', '4']]);
    const saved = new Map([['low-high:0', '0'], ['low-high:4', '0']]);
    const [expanded] = presetGroups('opinion', titles, 5, saved);
    expect(expanded!.chosen[0]!.id).toBe('0');
    expect(new Set(expanded!.chosen)).toEqual(new Set(titles));
});

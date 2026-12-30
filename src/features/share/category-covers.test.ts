import { expect, it } from 'vitest';
import { categoryCoverOptions } from './category-covers';
import type { ClassifiedTitle } from './collage-presets';

it('учитывает совпадение франшизы только при автоподборе и разрешает ручной повтор', () => {
    const titles: ClassifiedTitle[] = Array.from({ length: 15 }, (_, place) => ({
        id: String(place), place, franchise: place < 2 ? 'series' : null,
        ratings: null, popularity: undefined, popularityIndex: undefined,
    }));
    const selected = titles[0]!;
    expect(categoryCoverOptions(titles, [selected]).find(item => item !== selected)).toBe(titles[2]);
    expect(categoryCoverOptions(titles)).toEqual(titles);
});

import type { Work } from '../../entities/work/model';
import { ERAS } from '../../entities/classification/popularity';
import { matchesPopularity, matchesWork, type KindFilter, type WorkFilters } from '../../entities/classification/filters';
import type { CollagePreset } from './collage-formats';
import { presetGroup, type ClassifiedTitle } from './collage-presets';

export interface FilterableTitle extends ClassifiedTitle, Pick<Work, 'genres' | 'themes'> {
    kind: KindFilter;
    year: number;
}

/** Сохраняет порядок рейтинга. Счётчики относятся к выборке до ограничения по охвату. */
export function filterCollageTitles<T extends FilterableTitle>(
    filters: WorkFilters, ranked: readonly T[], preset?: CollagePreset,
) {
    const hidePopularity = preset === 'taste';
    const counts = new Map<string, number>();
    const filtered = ranked.filter(item => {
        if (!matchesWork(filters, item, item.kind, item.year)) return false;
        if (preset && !presetGroup(preset, item)) return false;
        if (item.popularity) counts.set(item.popularity, (counts.get(item.popularity) ?? 0) + 1);
        return hidePopularity || matchesPopularity(filters, item.popularity);
    });
    const { era, popularity, kind, genre, theme } = filters;
    const allEras = !era.length || era.length === ERAS.length;
    const selectionKey = JSON.stringify([allEras ? [] : era, hidePopularity ? [] : [...popularity], [...kind], [...genre].sort(), [...theme].sort()]);
    return { filtered, selectionKey, counts, hidePopularity, allEras, total: ranked.length };
}

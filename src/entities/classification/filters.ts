import { tagName } from '../../entities/work/tags';
import { i18n } from '../../shared/i18n/i18n';
import { tagOptions, workTags } from '../work/tags';
import { LIST_KINDS, type ListMedia, type Work, type WorkKind, type WorkTagKind } from '../work/model';
import { ERA_LABELS, matchesEra, POPULARITY_LABELS, type Era, type Popularity } from './popularity';

export const ALL_ERAS_LABEL = () => i18n.media.allPeriods;

export type KindFilter = WorkKind | 'unknown' | 'unknown-manga';
export type WorkFilterGroup = 'kind' | 'era' | 'popularity' | WorkTagKind;
type TaggedWork = Pick<Work, 'genres' | 'themes'>;

export function unknownKind(media: ListMedia): 'unknown' | 'unknown-manga' {
    return media === 'manga' ? 'unknown-manga' : 'unknown';
}

export function kindFilters(media: ListMedia): KindFilter[] {
    return [...LIST_KINDS[media], unknownKind(media)];
}

const KIND_LABELS: Record<KindFilter, string> = {
    get tv() { return i18n.media.tvSeries; }, get movie() { return i18n.media.movie; }, ova: 'OVA', ona: 'ONA', get special() { return i18n.media.special; },
    get tv_special() { return i18n.media.tvSpecial; }, get music() { return i18n.media.musicVideo; }, get pv() { return i18n.media.promo; }, get cm() { return i18n.media.commercial; }, get unknown() { return i18n.media.unknown; },
    get manga() { return i18n.media.manga; }, get manhwa() { return i18n.media.manhwa; }, get manhua() { return i18n.media.manhua; }, get one_shot() { return i18n.media.oneShot; },
    get doujin() { return i18n.media.doujinshi; }, get light_novel() { return i18n.media.lightNovel; }, get novel() { return i18n.media.novel; }, get 'unknown-manga'() { return i18n.media.unknown; },
};

/** Общий порядок и подписи типов в наборе и фильтрах коллажа. */
export function kindFilterOptions(media: ListMedia): [KindFilter, string][] {
    return kindFilters(media).map(value => [value, KIND_LABELS[value]]);
}

interface FilterGroup {
    key: WorkFilterGroup;
    label: string;
    options: [string, string][];
}

/** Состав вариантов определяется по списку или по рейтингу, переданному экраном. */
export function workFilterGroups(media: ListMedia, works: readonly TaggedWork[],
    available: { era: boolean; popularity: boolean }): FilterGroup[] {
    return [
        { key: 'kind', label: i18n.media.type, options: kindFilterOptions(media) },
        { key: 'era', label: i18n.media.releasePeriod, options: available.era ? Object.entries(ERA_LABELS) : [] },
        { key: 'popularity', label: i18n.media.popularity, options: available.popularity ? Object.entries(POPULARITY_LABELS) : [] },
        { key: 'genre', label: i18n.media.genres, options: tagOptions(works, 'genre').map(tag => [tag.id, tagName(tag)]) },
        { key: 'theme', label: i18n.media.themes, options: tagOptions(works, 'theme').map(tag => [tag.id, tagName(tag)]) },
    ];
}

export interface WorkFilters {
    kind: ReadonlySet<string>;
    era: readonly Era[];
    genre: ReadonlySet<string>;
    theme: ReadonlySet<string>;
    popularity: ReadonlySet<string>;
}

export function matchesTags(work: TaggedWork | undefined, group: WorkTagKind, ids: ReadonlySet<string>): boolean {
    return !ids.size || workTags(work, group).some(tag => ids.has(tag.id));
}

/** Любой вариант внутри группы, пересечение между группами. Охват проверяем после подсчёта вариантов. */
export function matchesWork(filters: WorkFilters, work: TaggedWork | undefined, kind: KindFilter, year: number): boolean {
    return (!filters.kind.size || filters.kind.has(kind))
        && matchesEra(year, filters.era)
        && matchesTags(work, 'genre', filters.genre)
        && matchesTags(work, 'theme', filters.theme);
}

export function matchesPopularity(filters: WorkFilters, group: Popularity['group'] | undefined): boolean {
    return !filters.popularity.size || group !== undefined && filters.popularity.has(group);
}

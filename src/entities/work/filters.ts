import { tagOptions, workTags } from '../collection/genres';
import { LIST_KINDS, type ListMedia, type Work, type WorkKind, type WorkTagKind } from '../collection/model';
import { ERA_LABELS, matchesEra, POPULARITY_LABELS, type Era, type Popularity } from '../collection/popularity';

export const ALL_ERAS_LABEL = 'Все периоды';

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
    tv: 'Сериал', movie: 'Фильм', ova: 'OVA', ona: 'ONA', special: 'Спецвыпуск',
    tv_special: 'ТВ-спецвыпуск', music: 'Клип', pv: 'Проморолик', cm: 'Реклама', unknown: 'Неизвестно',
    manga: 'Манга', manhwa: 'Манхва', manhua: 'Маньхуа', one_shot: 'Ваншот',
    doujin: 'Додзинси', light_novel: 'Ранобэ', novel: 'Роман', 'unknown-manga': 'Неизвестно',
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
        { key: 'kind', label: 'Тип произведения', options: kindFilterOptions(media) },
        { key: 'era', label: 'Период выпуска', options: available.era ? Object.entries(ERA_LABELS) : [] },
        { key: 'popularity', label: 'Популярность', options: available.popularity ? Object.entries(POPULARITY_LABELS) : [] },
        { key: 'genre', label: 'Жанры', options: tagOptions(works, 'genre').map(tag => [tag.id, tag.name]) },
        { key: 'theme', label: 'Темы', options: tagOptions(works, 'theme').map(tag => [tag.id, tag.name]) },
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

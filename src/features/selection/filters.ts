import { SELECTION_DEFAULTS } from '../../config/selection';
import { tagOptions, workTags } from '../../entities/collection/genres';
import { LIST_KINDS, LIST_STATUSES } from '../../entities/collection/model';
import type { Collection, ListEntry, ListMedia, ListStatus, Score, Work, WorkKind } from '../../entities/collection/model';
import { ERAS, matchesEra, type Era, popularityById, type Popularity } from '../../entities/collection/popularity';

export type FilterMode = 'neutral' | 'include' | 'exclude';
/** Границы личной оценки и независимый режим просмотра тайтлов без оценок. */
export interface ScoreRange {
  min: Score;
  max: Score;
  unratedOnly: boolean;
}
export type KindFilter = WorkKind | 'unknown' | 'unknown-manga';
const allKindFilters = [...kindFilters('anime'), ...kindFilters('manga')];

/** Возвращает варианты фильтра по типу для каталога текущего списка. */
export function kindFilters(media: ListMedia): KindFilter[] {
  return [...LIST_KINDS[media], unknownKind(media)];
}

/** Условия отображения тайтлов без изменения самого набора. */
export interface DisplayFilters {
  status: Record<ListStatus, boolean>;
  score: ScoreRange;
  kind: Record<KindFilter, boolean>;
  era: Record<Era, boolean>;
  popularity: Record<Popularity['group'], boolean>;
  genre: Record<string, boolean>;
  theme: Record<string, boolean>;
  selection: FilterMode;
}

export type BinaryFilterGroup = 'status' | 'kind' | 'era' | 'popularity' | 'genre' | 'theme';

/** Оставляет все группы без ограничений с выключенными флагами. */
export function createDisplayFilters(): DisplayFilters {
  return {
    status: Object.fromEntries(LIST_STATUSES.map(status => [status, false])) as Record<ListStatus, boolean>,
    score: { min: 1, max: 10, unratedOnly: false },
    kind: Object.fromEntries(allKindFilters.map(kind => [kind, false])) as Record<KindFilter, boolean>,
    era: { ancient: false, old: false, recent: false },
    popularity: { niche: false, medium: false, popular: false },
    genre: {},
    theme: {},
    selection: 'neutral',
  };
}

/** Готовит начальный отбор просмотренных или прочитанных произведений. */
export function initialDisplayFilters(media: ListMedia): DisplayFilters {
  const filters = createDisplayFilters();
  for (const status of SELECTION_DEFAULTS.statuses) filters.status[status] = true;
  for (const kind of SELECTION_DEFAULTS.kinds[media]) filters.kind[kind] = true;
  filters.score = { ...SELECTION_DEFAULTS.score };
  filters.selection = SELECTION_DEFAULTS.selection;
  return filters;
}

/** Проверяет условие из DOM и переключает бинарное значение либо тройной флаг отметки. */
export function cycleDisplayFilter(filters: DisplayFilters, group: string | undefined, value: string | undefined,
  works: readonly Work[] = []): boolean {
  if ((group === 'status' || group === 'era' || group === 'popularity') && value !== undefined) {
    const conditions: Record<string, boolean> = filters[group];
    if (group === 'era' && value === 'all') {
      for (const key of Object.keys(conditions)) conditions[key] = false;
      return true;
    }
    if (!Object.hasOwn(conditions, value)) return false;
    conditions[value] = !conditions[value];
    return true;
  }
  if (group === 'selection' && value === 'selected') {
    filters.selection = filters.selection === 'neutral' ? 'include' : filters.selection === 'include' ? 'exclude' : 'neutral';
    return true;
  }
  if (group === 'kind' && allKindFilters.some(kind => kind === value)) {
    const kind = value as KindFilter;
    filters.kind[kind] = !filters.kind[kind];
    return true;
  }
  if ((group === 'genre' || group === 'theme') && value !== undefined
    && works.some(work => workTags(work, group).some(tag => tag.id === value))) {
    filters[group][value] = !filters[group][value];
    return true;
  }
  return false;
}

/** Включает всю группу, а при полностью включённой группе очищает её. */
export function toggleFilterGroup(filters: DisplayFilters, group: string | undefined, media: ListMedia = 'anime',
  works: readonly Work[] = []): boolean {
  if (group !== 'status' && group !== 'kind' && group !== 'era' && group !== 'popularity' && group !== 'genre' && group !== 'theme') return false;
  const conditions: Record<string, boolean> = filters[group];
  const values = group === 'genre' || group === 'theme' ? tagOptions(works, group).map(tag => tag.id)
    : group === 'kind' ? kindFilters(media) : Object.keys(conditions);
  if (values.length === 0) return false;
  const enabled = !values.every(value => conditions[value]);
  for (const value of values) conditions[value] = enabled;
  return true;
}

/** Меняет границу оценки, сохраняя корректный диапазон при встрече бегунков. */
export function withScoreBound(range: ScoreRange, bound: 'min' | 'max', value: number): ScoreRange {
  if (range.unratedOnly || !Number.isInteger(value) || value < 1 || value > 10) return range;
  const score = value as Score;
  return {
    min: bound === 'min' ? (score <= range.max ? score : range.max) : range.min,
    max: bound === 'max' ? (score >= range.min ? score : range.min) : range.max,
    unratedOnly: false,
  };
}

/** Не ограничивает пустые группы; активные группы пересекаются. */
export function visibleEntries(collection: Pick<Collection, 'entries' | 'selectedIds' | 'works' | 'media'>,
  filters: DisplayFilters, popularity = popularityById(collection.works)): ListEntry[] {
  const selected = new Set(collection.selectedIds);
  const statusesActive = Object.values(filters.status).some(Boolean);
  const { min, max, unratedOnly } = filters.score;
  const media = collection.media;
  const kindsActive = kindFilters(media).some(kind => filters.kind[kind]);
  const eras = ERAS.filter(key => filters.era[key]);
  const popularityActive = popularity.size > 0 && Object.values(filters.popularity).some(Boolean);
  const unknown = unknownKind(media);
  const works = new Map(collection.works.map(work => [work.id, work]));
  const activeTagFilters = (['genre', 'theme'] as const)
    .filter(group => Object.values(filters[group]).some(Boolean))
    .map(group => (work: Work | undefined) => workTags(work, group).some(tag => filters[group][tag.id]))
    .filter(matches => collection.works.some(matches));
  return collection.entries.filter(entry => {
    if (popularityActive) {
      const group = popularity.get(entry.workId)?.group;
      if (!group || !filters.popularity[group]) return false;
    }
    const work = works.get(entry.workId);
    if (!matchesEra(Number(work?.releaseDate?.slice(0, 4)), eras)) return false;
    return (!statusesActive || entry.status !== null && filters.status[entry.status])
      && (entry.originalScore === null ? unratedOnly || min === 1 && max === 10
        : !unratedOnly && entry.originalScore >= min && entry.originalScore <= max)
      && (!kindsActive || filters.kind[work?.kind ?? unknown])
      && activeTagFilters.every(matches => matches(work))
      && (filters.selection === 'neutral' || selected.has(entry.workId) === (filters.selection === 'include'));
  });
}

/** Хранит фильтр неизвестного типа отдельно для каждого каталога. */
export function unknownKind(media: ListMedia): 'unknown' | 'unknown-manga' {
  return media === 'manga' ? 'unknown-manga' : 'unknown';
}

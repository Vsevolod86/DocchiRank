import { RATING_STATISTICS_TAG_WEIGHT } from '../../config/classification';
import type { Collection, Work, WorkTag, WorkTagKind } from './model';

const alphabet = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
type TaggedWork = Pick<Work, 'genres' | 'themes'>;

/** Описывает выбранную тему или жанр и исходную коллекцию. */
export interface TagRanking {
  kind: WorkTagKind;
  tag: WorkTag;
  sourceCollectionId: string;
}

/** Определяет категорию отдельного рейтинга. */
export function tagRanking({ genreRanking, themeRanking }: Collection): TagRanking | null {
  if (genreRanking) return { kind: 'genre', tag: genreRanking.genre, sourceCollectionId: genreRanking.sourceCollectionId };
  if (themeRanking) return { kind: 'theme', tag: themeRanking.theme, sourceCollectionId: themeRanking.sourceCollectionId };
  return null;
}

/** Собирает теги одной категории и сортирует по числу тайтлов и названию. */
export function tagOptions(works: readonly TaggedWork[], kind: WorkTagKind): (WorkTag & { count: number })[] {
  const tags = new Map<string, WorkTag & { count: number }>();
  for (const work of works) {
    for (const tag of workTags(work, kind)) {
      const current = tags.get(tag.id);
      if (current) current.count++;
      else tags.set(tag.id, { ...tag, count: 1 });
    }
  }
  return [...tags.values()].sort((a, b) => b.count - a.count || alphabet.compare(a.name, b.name));
}

/** Возвращает тайтлы выбранного жанра или темы. */
export function taggedTitleIds(collection: Collection, { kind, tag }: TagRanking): Set<string> {
  return new Set(collection.works.filter(work => workTags(work, kind).some(item => item.id === tag.id)).map(work => work.id));
}

/** Ограничивает текущие отметки жанром или темой отдельного рейтинга. */
export function selectedRankingIds(collection: Collection): string[] {
  const ranking = tagRanking(collection);
  if (!ranking) return collection.selectedIds;
  const ids = taggedTitleIds(collection, ranking);
  return collection.selectedIds.filter(id => ids.has(id));
}

/** Возвращает теги одной категории, если метаданные уже загружены. */
export function workTags(work: TaggedWork | undefined, kind: WorkTagKind): readonly WorkTag[] {
  return work?.[`${kind}s`] ?? [];
}

/** Сглаживает среднюю тега по общей выборке, в которой есть хотя бы одна оценка. */
export function smoothedTagScore(sum: number, count: number, total: number, size: number,
    weight = RATING_STATISTICS_TAG_WEIGHT): number {
  return (sum + weight * total / size) / (count + weight);
}

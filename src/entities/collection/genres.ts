import type { Collection } from './model';
import type { WorkTag, WorkTagKind } from '../work/model';
import { workTags } from '../work/tags';

/** Описывает выбранную тему или жанр и исходную коллекцию. */
export interface TagRanking {
  kind: WorkTagKind;
  tag: WorkTag;
  sourceCollectionId: string;
}

/** Определяет категорию отдельного рейтинга. */
export function tagRanking({ genreRanking, themeRanking }: Pick<Collection, 'genreRanking' | 'themeRanking'>): TagRanking | null {
  if (genreRanking) return { kind: 'genre', tag: genreRanking.genre, sourceCollectionId: genreRanking.sourceCollectionId };
  if (themeRanking) return { kind: 'theme', tag: themeRanking.theme, sourceCollectionId: themeRanking.sourceCollectionId };
  return null;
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

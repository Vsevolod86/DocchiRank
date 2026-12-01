import type { Collection, Work, WorkGenre } from './model';

const alphabet = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

/** Собирает список жанров с числом тайтлов и сортирует по убыванию числа и названию. */
export function genreOptions(works: readonly Work[]): (WorkGenre & { count: number })[] {
  const genres = new Map<string, WorkGenre & { count: number }>();
  for (const work of works) {
    for (const genre of work.genres ?? []) {
      const current = genres.get(genre.id);
      if (current) current.count++;
      else genres.set(genre.id, { ...genre, count: 1 });
    }
  }
  return [...genres.values()].sort((a, b) => b.count - a.count || alphabet.compare(a.name, b.name));
}

/** Возвращает тайтлы, отнесённые Shikimori к выбранному жанру. */
export function genreTitleIds(collection: Collection, genreId: string): Set<string> {
  return new Set(collection.animes.filter(work => work.genres?.some(genre => genre.id === genreId)).map(work => work.id));
}

/** Ограничивает текущие отметки жанром, если коллекция открыта для жанрового рейтинга. */
export function selectedGenreIds(collection: Collection): string[] {
  if (!collection.genreRanking) return collection.selectedIds;
  const ids = genreTitleIds(collection, collection.genreRanking.genre.id);
  return collection.selectedIds.filter(id => ids.has(id));
}

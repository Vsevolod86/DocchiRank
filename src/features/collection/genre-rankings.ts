import { createCollection } from '../../entities/collection/collection';
import { genreOptions } from '../../entities/collection/genres';
import { listMedia } from '../../entities/collection/model';
import { mergeImportedList } from '../../entities/collection/reimport';
import type { Collection, SourceSnapshot } from '../../entities/collection/model';
import type { CollectionStore } from '../../storage/collection-store';

/** Открывает существующий рейтинг жанра или создаёт его из текущего списка. */
export function openGenreRanking(store: CollectionStore, current: Collection, genreId: string,
  preferredRankingId?: string): Collection | null {
  if (current.genreRanking?.genre.id === genreId) return current;
  const sourceCollectionId = current.genreRanking?.sourceCollectionId ?? current.id;
  const genre = genreOptions(current.animes).find(option => option.id === genreId);
  if (!genre) return null;

  const id = `genre:${genreId}:${sourceCollectionId}`;
  const saved = (preferredRankingId ? store.get(preferredRankingId) : null) ?? store.get(id);
  if (saved && saved.genreRanking?.sourceCollectionId === sourceCollectionId
    && saved.genreRanking.genre.id === genreId && sameList(saved, current)) {
    return current.genreRanking ? saved : mergeImportedList(saved, current);
  }

  const ranking = createCollection(sourceSnapshot(current), current.selectedIds, saved ? `collection:${crypto.randomUUID()}` : id);
  ranking.name = `${store.get(sourceCollectionId)?.name ?? current.profile.nickname} · ${genre.name}`;
  ranking.genreRanking = { sourceCollectionId, genre: { id: genre.id, name: genre.name } };
  return ranking;
}

/** Возвращает общий рейтинг или создаёт его из данных отдельно восстановленной копии жанра. */
export function openGeneralRanking(store: CollectionStore, current: Collection): Collection {
  if (!current.genreRanking) return current;
  const { sourceCollectionId } = current.genreRanking;
  const saved = store.get(sourceCollectionId);
  if (saved && !saved.genreRanking && sameList(saved, current)) return saved;

  return createCollection(sourceSnapshot(current), current.selectedIds, saved ? `collection:${crypto.randomUUID()}` : sourceCollectionId);
}

/** Отделяет исходные данные от состояния рейтинга, чтобы у сохранений были свои оценки и журнал. */
function sourceSnapshot({ profile, media, animes, entries }: Collection): SourceSnapshot {
  return { profile, ...(media ? { media } : {}), animes, entries };
}

/** Сверяет источник и категорию при переходе из восстановленной резервной копии. */
function sameList(left: Collection, right: Collection): boolean {
  return left.profile.id === right.profile.id && left.profile.source === right.profile.source && listMedia(left) === listMedia(right);
}

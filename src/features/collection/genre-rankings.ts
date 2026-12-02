import { createCollection } from '../../entities/collection/collection';
import { tagOptions, tagRanking } from '../../entities/collection/genres';
import { mergeImportedList } from '../../entities/collection/reimport';
import type { Collection, SourceSnapshot, WorkTagKind } from '../../entities/collection/model';
import type { CollectionStore } from '../../storage/collection-store';

/** Открывает существующий рейтинг жанра или темы либо создаёт его из текущего списка. */
export function openTagRanking(store: CollectionStore, current: Collection, kind: WorkTagKind, tagId: string,
  preferredRankingId?: string): Collection | null {
  const active = tagRanking(current);
  if (active?.kind === kind && active.tag.id === tagId) return current;
  const sourceCollectionId = active?.sourceCollectionId ?? current.id;
  const option = tagOptions(current.works, kind).find(tag => tag.id === tagId);
  if (!option) return null;

  const id = `${kind}:${tagId}:${sourceCollectionId}`;
  const saved = (preferredRankingId ? store.get(preferredRankingId) : null) ?? store.get(id);
  const savedTag = saved && tagRanking(saved);
  if (saved && savedTag?.sourceCollectionId === sourceCollectionId
    && savedTag.kind === kind && savedTag.tag.id === tagId && sameList(saved, current)) {
    return active ? saved : mergeImportedList(saved, current);
  }

  const ranking = createCollection(sourceSnapshot(current), current.selectedIds, saved ? `collection:${crypto.randomUUID()}` : id);
  ranking.name = `${store.get(sourceCollectionId)?.name ?? current.profile.nickname} · ${option.name}`;
  const tag = { id: option.id, name: option.name };
  if (kind === 'genre') ranking.genreRanking = { sourceCollectionId, genre: tag };
  else ranking.themeRanking = { sourceCollectionId, theme: tag };
  return ranking;
}

/** Возвращает общий рейтинг или создаёт его при открытии отдельной копии. */
export function openGeneralRanking(store: CollectionStore, current: Collection): Collection {
  const active = tagRanking(current);
  if (!active) return current;
  const { sourceCollectionId } = active;
  const saved = store.get(sourceCollectionId);
  if (saved && !tagRanking(saved) && sameList(saved, current)) return saved;

  return createCollection(sourceSnapshot(current), current.selectedIds, saved ? `collection:${crypto.randomUUID()}` : sourceCollectionId);
}

/** Отделяет исходные данные от состояния рейтинга, чтобы у сохранений были свои оценки и журнал. */
function sourceSnapshot({ profile, media, works, entries }: Collection): SourceSnapshot {
  return { profile, media, works, entries };
}

/** Сверяет источник и категорию при переходе из восстановленной резервной копии. */
function sameList(left: Collection, right: Collection): boolean {
  return left.profile.id === right.profile.id && left.profile.source === right.profile.source && left.media === right.media;
}

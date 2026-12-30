import { createCollection } from '../../entities/collection/collection';
import { tagName, tagOptions } from '../../entities/work/tags';
import { tagRanking } from '../../entities/collection/genres';
import { mergeImportedList } from '../../entities/collection/reimport';
import type { Collection } from '../../entities/collection/model';
import type { SourceSnapshot } from '../../entities/collection/list';
import type { WorkTagKind } from '../../entities/work/model';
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
    return saved;
  }

  const ranking = createCollection(sourceSnapshot(current), current.selectedIds, saved ? `collection:${crypto.randomUUID()}` : id);
  ranking.name = `${store.get(sourceCollectionId)?.name ?? current.profile.nickname} · ${tagName(option)}`;
  const tag = { id: option.id, name: option.name, ...(option.russian !== undefined && { russian: option.russian }) };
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

/** Объединяет свежие исходные записи связанных рейтингов, возвращая исходный рейтинг при совпадении. */
export function mergeRankingSource(ranking: Collection, current: Collection): Collection {
  const rankingSourceId = tagRanking(ranking)?.sourceCollectionId ?? ranking.id;
  const currentSourceId = tagRanking(current)?.sourceCollectionId ?? current.id;
  if (ranking.id === current.id || rankingSourceId !== currentSourceId || !sameList(ranking, current)) return ranking;

  const savedEntries = new Map(ranking.entries.map(entry => [entry.workId, entry]));
  const staleIds = new Set(current.entries.filter(entry => {
    const saved = savedEntries.get(entry.workId);
    return saved && Date.parse(entry.importedAt) < Date.parse(saved.importedAt);
  }).map(entry => entry.workId));
  const savedWorks = new Map(ranking.works.map(work => [work.id, work]));
  const entries = current.entries.filter(entry => !staleIds.has(entry.workId));
  const works = current.works.filter(work => !staleIds.has(work.id)).map(work => ({ ...savedWorks.get(work.id), ...work }));
  const unchanged = entries.every(entry => JSON.stringify(entry) === JSON.stringify(savedEntries.get(entry.workId)))
    && works.every(work => JSON.stringify(work) === JSON.stringify(savedWorks.get(work.id)));

  return unchanged ? ranking : mergeImportedList(ranking, { profile: ranking.profile, media: ranking.media, entries, works });
}

/** Отделяет исходные данные от состояния рейтинга, чтобы у сохранений были свои оценки и журнал. */
function sourceSnapshot({ profile, media, works, entries }: Collection): SourceSnapshot {
  return { profile, media, works, entries };
}

/** Сверяет источник и категорию при переходе из восстановленной резервной копии. */
function sameList(left: Collection, right: Collection): boolean {
  return left.profile.id === right.profile.id && left.profile.source === right.profile.source && left.media === right.media;
}

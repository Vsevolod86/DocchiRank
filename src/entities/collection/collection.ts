import { i18n } from '../../shared/i18n/i18n';
import type { WorkId } from '../work/model';
import type { Collection } from './model';
import type { SourceSnapshot } from './list';

/** Создаёт независимую коллекцию, отклоняя повторные ID и несогласованные ссылки. */
export function createCollection(source: SourceSnapshot, selectedIds: readonly WorkId[], id: string): Collection {
  if (!id.trim()) throw new Error('У коллекции должен быть идентификатор.');
  validateSourceSnapshot(source, selectedIds);

  return {
    ...structuredClone(source),
    id,
    name: source.profile.source === 'demo' ? i18n.import.demoCollection : source.profile.nickname,
    selectedIds: [...selectedIds],
    orderedIds: [],
    session: null,
    comparisonSelection: null,
    ratingSetIds: [],
    ratings: { topScore: null, boundaries: [] },
  };
}

/** Проверяет связи записей и выборку, возвращает ID произведений из списка. */
export function validateSourceSnapshot(source: SourceSnapshot, selectedIds?: readonly WorkId[]): Set<WorkId> {
  if (source.media !== 'anime' && source.media !== 'manga') throw new Error('Неизвестный каталог списка.');
  const workIds = new Set(source.works.map(work => work.id));
  const entryIds = new Set(source.entries.map(entry => entry.id));
  const listedIds = new Set(source.entries.map(entry => entry.workId));
  if (workIds.size !== source.works.length || entryIds.size !== source.entries.length || listedIds.size !== source.entries.length) {
    throw new Error('Исходный список содержит повторные идентификаторы.');
  }
  if (source.entries.some(entry => !workIds.has(entry.workId))) {
    throw new Error('Для записи списка отсутствуют данные произведения.');
  }
  if (selectedIds && (new Set(selectedIds).size !== selectedIds.length || selectedIds.some(id => !listedIds.has(id)))) {
    throw new Error('Выборка содержит повторное или отсутствующее в списке произведение.');
  }
  return listedIds;
}

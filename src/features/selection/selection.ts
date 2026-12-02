import { genreTitleIds } from '../../entities/collection/genres';
import type { Collection } from '../../entities/collection/model';
import type { ComparisonScenario } from '../collection/comparison-scenarios';
import { visibleEntries } from './filters';
import type { DisplayFilters } from './filters';

/** Готовит видимые записи и состояние выборки для счётчика и массового действия. */
export function selectionDetails(collection: Collection, filters: DisplayFilters, scenario: ComparisonScenario) {
  const visible = visibleEntries(collection, filters);
  const genre = collection.genreRanking?.genre;
  const useGenre = scenario === 'genre' || scenario === 'resume' && genre !== undefined;
  const candidates = useGenre ? genre ? genreTitleIds(collection, genre.id) : new Set<string>() : null;
  const entries = candidates ? visible.filter(entry => candidates.has(entry.workId)) : visible;
  const eligibleCount = candidates?.size ?? collection.entries.length;
  const selected = new Set(collection.selectedIds);
  const visibleSelected = entries.filter(entry => selected.has(entry.workId)).length;
  const selectedCount = candidates ? collection.selectedIds.filter(id => candidates.has(id)).length : selected.size;
  const hidden = selectedCount - visibleSelected;
  const allSelected = entries.length > 0 && visibleSelected === entries.length;
  return {
    entries, eligibleCount, selected, allSelected,
    countLabel: `Выбрано: ${selectedCount}${hidden ? ` (вне фильтра: ${hidden})` : ''}`,
    actionLabel: allSelected ? 'Снять видимые отметки' : 'Отметить видимые',
  };
}

/** Меняет отметку произведения из исходного списка активной коллекции. */
export function selectAnime(collection: Collection, id: string, checked: boolean): boolean {
  if (!collection.entries.some(entry => entry.workId === id)) return false;
  const selected = new Set(collection.selectedIds);
  if (checked) selected.add(id);
  else selected.delete(id);
  collection.selectedIds = [...selected];
  return true;
}

/** Переключает видимые отметки, сохраняя выбор скрытых произведений. */
export function toggleVisibleSelection(collection: Collection, filters: DisplayFilters, scenario: ComparisonScenario): boolean {
  const { entries, selected, allSelected } = selectionDetails(collection, filters, scenario);
  if (entries.length === 0) return false;
  for (const { workId } of entries) {
    if (allSelected) selected.delete(workId);
    else selected.add(workId);
  }
  collection.selectedIds = [...selected];
  return true;
}

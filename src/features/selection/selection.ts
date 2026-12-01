import { comparisonSelection } from '../../entities/collection/comparison';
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
  const entries = candidates ? visible.filter(entry => candidates.has(entry.animeId)) : visible;
  const eligibleCount = candidates?.size ?? collection.entries.length;
  const selected = new Set(collection.selectedIds);
  const visibleSelected = entries.filter(entry => selected.has(entry.animeId)).length;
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
  if (!collection.entries.some(entry => entry.animeId === id)) return false;
  const selected = new Set(collection.selectedIds);
  if (checked) selected.add(id);
  else selected.delete(id);
  setSelection(collection, selected);
  return true;
}

/** Переключает видимые отметки, сохраняя выбор скрытых произведений. */
export function toggleVisibleSelection(collection: Collection, filters: DisplayFilters, scenario: ComparisonScenario): boolean {
  const { entries, selected, allSelected } = selectionDetails(collection, filters, scenario);
  if (entries.length === 0) return false;
  for (const { animeId } of entries) {
    if (allSelected) selected.delete(animeId);
    else selected.add(animeId);
  }
  setSelection(collection, selected);
  return true;
}

/** Запоминает исходные отметки сессии перед первой правкой набора. */
function setSelection(collection: Collection, selected: Set<string>): void {
  if (collection.session && !collection.comparisonSelection) {
    const snapshot = comparisonSelection(collection);
    collection.comparisonSelection = { ...snapshot, ids: [...snapshot.ids] };
  }
  collection.selectedIds = [...selected];
}

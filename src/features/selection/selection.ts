import { i18n, format } from '../../shared/i18n/i18n';
import { indexWorks } from '../../entities/work/work-index';
import { forecastComparisons } from '../../entities/sorting/contracts';
import { sessionAnswers } from '../../entities/sorting/checkpoint';
import { isRelation } from '../../entities/sorting/journal';
import { selectedRankingIds, taggedTitleIds, tagRanking } from '../../entities/collection/genres';
import type { Collection } from '../../entities/collection/model';
import type { PopularityById } from '../../entities/classification/popularity';
import type { ComparisonScenario } from './comparison-scenarios';
import { visibleEntries } from './filters';
import type { DisplayFilters } from './filters';

/** Готовит видимые записи и состояние выборки для счётчика и массового действия. */
export function selectionDetails(collection: Collection, filters: DisplayFilters, scenario: ComparisonScenario, popularity: PopularityById) {
  const worksById = indexWorks(collection.works);
  const visible = visibleEntries(collection, filters, popularity, worksById);
  const ranking = tagRanking(collection);
  const candidates = ranking ? taggedTitleIds(collection, ranking) : scenario === 'tag' ? new Set<string>() : null;
  const entries = candidates ? visible.filter(entry => candidates.has(entry.workId)) : visible;
  const eligibleCount = candidates?.size ?? collection.entries.length;
  const selected = new Set(collection.selectedIds);
  const visibleSelected = entries.filter(entry => selected.has(entry.workId)).length;
  const selectedCount = candidates ? collection.selectedIds.filter(id => candidates.has(id)).length : selected.size;
  const hidden = selectedCount - visibleSelected;
  const allSelected = entries.length > 0 && visibleSelected === entries.length;
  return {
    worksById, entries, eligibleCount, selected, selectedCount, allSelected,
    countLabel: format(i18n.selection.selected, { count: selectedCount, extra: hidden ? ` ${format(i18n.selection.outsideFilters, { count: hidden })}` : '' }),
    actionLabel: allSelected ? i18n.selection.deselectVisible : i18n.selection.selectVisible,
  };
}

/** Оценивает оставшиеся вопросы без запуска новой случайной очереди при каждом клике. */
export function selectionEstimate(collection: Collection, scenario: ComparisonScenario, count: number, remaining?: number): number {
  const { session, comparisonSelection } = collection;
  const pairs = count * (count - 1) / 2;
  const initial = Math.min(pairs, forecastComparisons(0, count));
  if (!session || !comparisonSelection || scenario === 'new' || scenario === 'tag' && !session.progress.current) return initial;

  const selected = new Set(selectedRankingIds(collection));
  if (remaining !== undefined && comparisonSelection.ids.every(id => selected.has(id))) {
    const added = count - comparisonSelection.ids.length;
    return Math.min(pairs, remaining + forecastComparisons(count - added, added));
  }

  // После удаления тайтлов сохраняются только прямые ответы между оставшимися участниками.
  const known = session.input.known.flat().filter(id => selected.has(id)).length;
  let retained = 0;
  for (const { leftId, rightId, answer } of sessionAnswers(session)) {
    if (isRelation(answer) && leftId && rightId && selected.has(leftId) && selected.has(rightId)) retained++;
  }
  const available = pairs - known * (known - 1) / 2 - retained;
  return Math.min(available, Math.max(1, forecastComparisons(known, count - known) - retained));
}

/** Меняет отметку произведения из исходного списка активной коллекции. */
export function selectWork(collection: Collection, id: string, checked: boolean): boolean {
  if (!collection.entries.some(entry => entry.workId === id)) return false;
  const selected = new Set(collection.selectedIds);
  if (checked) selected.add(id);
  else selected.delete(id);
  collection.selectedIds = [...selected];
  return true;
}

/** Переключает видимые отметки, сохраняя выбор скрытых произведений. */
export function toggleVisibleSelection(collection: Collection, filters: DisplayFilters, scenario: ComparisonScenario, popularity: PopularityById): boolean {
  const { entries, selected, allSelected } = selectionDetails(collection, filters, scenario, popularity);
  if (entries.length === 0) return false;
  for (const { workId } of entries) {
    if (allSelected) selected.delete(workId);
    else selected.add(workId);
  }
  collection.selectedIds = [...selected];
  return true;
}

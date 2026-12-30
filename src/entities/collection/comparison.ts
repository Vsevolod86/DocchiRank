import { LocalizedError, i18n, format } from '../../shared/i18n/i18n';
import { title } from '../work/presentation';
import { createWorkIndex } from '../work/work-index';
import type { Collection } from './model';
import { taggedTitleIds, selectedRankingIds, tagRanking } from './genres';
import { ratingAssignments } from '../rating/ratings';
import { PairwiseSorterEngine } from '../sorting/engine';
import type { EngineView, Item, SortingSession } from '../sorting/session';
import { MIN_COMPARISON_TITLES } from '../../config/selection';
import { SORTING_SETTINGS } from '../../config/sorting';

export const COMPARISON_MINIMUM_HINT = () => format(i18n.errors.selectAtLeastTitles, { count: MIN_COMPARISON_TITLES });

/** Проверяет доступность сценария и минимальный размер его набора. */
export function canStartComparison(collection: Collection, scenario: 'new' | 'tag' | 'resume'): boolean {
  if (scenario === 'resume' && !collection.session) return false;
  const rankedByTag = tagRanking(collection) !== null;
  if (scenario === 'new' && rankedByTag || scenario === 'tag' && !rankedByTag) return false;
  return selectedRankingIds(collection).length >= MIN_COMPARISON_TITLES;
}

/** Отбирает однозначные места только для общей коллекции без локального порядка. */
function importedRanking(collection: Collection) {
  if (collection.session || collection.orderedIds.length || tagRanking(collection)) return [];
  const counts = new Map<number, number>();
  for (const { originalRank: rank } of collection.entries) {
    if (rank !== undefined) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  }
  return collection.entries.filter(entry => entry.originalRank !== undefined && counts.get(entry.originalRank) === 1)
    .sort((a, b) => a.originalRank! - b.originalRank!);
}

/** Восстанавливает сессию по комментариям, если есть однозначные места и нет локального рейтинга. */
export function restoreImportedRanking(collection: Collection): Collection | null {
  const entries = importedRanking(collection);
  if (!entries.length) return null;
  const ids = entries.map(entry => entry.workId);
  const item = comparisonItemLookup(collection);
  const engine = new PairwiseSorterEngine({ known: ids.map(id => [item(id)]), pending: [] });
  // При обновлении списка сохраняем отметки для следующего сравнения вне готового рейтинга.
  const selectedIds = [...new Set([...ids, ...collection.selectedIds])];
  return {
    ...collection, session: engine.getState(), orderedIds: ids, selectedIds, ratingSetIds: [...ids],
    comparisonSelection: { ids: [...ids], scenario: 'new' },
    ratingTransition: {
      scores: Object.fromEntries(entries.filter(entry => entry.originalScore !== null)
        .map(entry => [entry.workId, entry.originalScore!])),
      changedIds: [],
    },
  };
}

/** Начинает новый цикл сравнения, сохраняя готовую базу. */
export function beginComparison(collection: Collection, scenario: 'new' | 'review',
  chosenIds = selectedRankingIds(collection)): Collection {
  const listed = new Set(collection.entries.map(entry => entry.workId));
  if (new Set(chosenIds).size !== chosenIds.length || chosenIds.some(id => !listed.has(id))) {
    throw new LocalizedError(() => i18n.errors.differentTitles);
  }
  if (scenario === 'new' && chosenIds.length < MIN_COMPARISON_TITLES) throw new LocalizedError(COMPARISON_MINIMUM_HINT);
  const previousGroups = collection.session
    ? comparisonView(PairwiseSorterEngine.restore(collection.session)).orderedGroups
    : collection.orderedIds.map(id => [id]);
  if (scenario === 'review' && (chosenIds.length !== 1 || !previousGroups.some(group => group.includes(chosenIds[0]!)))) {
    throw new LocalizedError(() => i18n.errors.singleTitle);
  }
  const ranking = tagRanking(collection);
  if (scenario === 'new' && ranking) {
    const eligible = taggedTitleIds(collection, ranking);
    if (chosenIds.some(id => !eligible.has(id))) throw new LocalizedError(() => i18n.errors.tagRequired);
  }
  const pendingIds = chosenIds;
  const pendingSet = new Set(pendingIds);
  const knownIds = scenario === 'new' ? [] : previousGroups
    .map(group => group.filter(id => !pendingSet.has(id))).filter(group => group.length > 0);
  const item = comparisonItemLookup(collection);
  const engine = new PairwiseSorterEngine({
    known: knownIds.map(group => group.map(item)),
    pending: pendingIds.map(item),
    ...(scenario === 'review' && knownIds.length > 0
      ? { initialOpponents: reviewOpponents(previousGroups.flat(), pendingSet) } : {}),
  });
  const ratingTransition = collection.ratingTransition
    ? { ...structuredClone(collection.ratingTransition), changedIds: [...new Set([...collection.ratingTransition.changedIds, ...pendingIds])] }
    : collection.ratings.topScore !== null && previousGroups.length > 0
      ? { scores: ratingAssignments(previousGroups, collection.ratings), changedIds: [...pendingIds] }
      : null;
  const session = engine.getState();
  return {
    ...structuredClone(collection),
    session, orderedIds: engine.getView().orderedGroups.flat(),
    comparisonSelection: { ids: [...(scenario === 'new' ? pendingIds : selectedRankingIds(collection))], scenario },
    ratingSetIds: [...(scenario === 'new' ? pendingIds : collection.ratingSetIds)],
    archivedSessions: trimComparisonArchive(
      [...(collection.archivedSessions ?? []), ...(collection.session ? [collection.session] : [])],
      session.history.length,
    ),
    ...(ratingTransition ? { ratingTransition } : {}),
  };
}

/** Разделяет итоговые места, сохраняя исходные группы в движке для повтора и отмены ответов. */
export function comparisonView(engine: PairwiseSorterEngine): EngineView {
  const view = engine.getView();
  if (view.status === 'complete') view.orderedGroups = view.orderedGroups.flat().map(id => [id]);
  return view;
}

/** Применяет правки набора с сохранением ответов по оставшимся тайтлам. */
export function updateComparisonSelection(collection: Collection): Collection {
  const session = collection.session;
  const previousSelection = collection.comparisonSelection;
  if (!session || !previousSelection) return collection;
  const before = new Set(previousSelection.ids);
  const selected = new Set(selectedRankingIds(collection));
  if (selected.size < MIN_COMPARISON_TITLES) throw new LocalizedError(COMPARISON_MINIMUM_HINT);
  if (before.size === selected.size && [...before].every(id => selected.has(id))) return collection;

  const storedKnown = session.input.known.flat();
  const known = new Set(storedKnown.filter(id => selected.has(id)));
  const pending = [...selected].filter(id => !known.has(id));
  const pendingIds = new Set(pending);
  const updated = structuredClone(collection);
  updated.comparisonSelection = { ...previousSelection, ids: [...selected] };
  updated.ratingSetIds = [...selected];
  if (known.size === storedKnown.length && pending.length === session.input.pending.length
    && session.input.pending.every(id => pendingIds.has(id))) return updated;

  const item = comparisonItemLookup(collection);
  const previous = PairwiseSorterEngine.restore(session);
  const engine = previous.withPending(pending.map(item), [...known].map(item));
  updated.session = engine.getState();
  if (updated.archivedSessions) updated.archivedSessions = trimComparisonArchive(updated.archivedSessions, updated.session.history.length);
  updated.orderedIds = updated.session.progress.orderedIds;

  if (!updated.ratingTransition && !session.progress.current && collection.ratings.topScore !== null) {
    updated.ratingTransition = {
      scores: ratingAssignments(comparisonView(previous).orderedGroups, collection.ratings),
      changedIds: [],
    };
  }
  if (updated.ratingTransition) {
    const { scores, changedIds } = updated.ratingTransition;
    updated.ratingTransition.changedIds = [...new Set([
      ...changedIds.filter(id => selected.has(id)), ...pending.filter(id => scores[id] === undefined),
    ])];
  }
  return updated;
}

/** Оставляет наиболее свежие архивные действия в общем бюджете коллекции. */
export function trimComparisonArchive(archive: readonly SortingSession[], currentSize: number): SortingSession[] {
  let budget = SORTING_SETTINGS.historyLimit - currentSize;
  const recent: SortingSession[] = [];
  for (let index = archive.length - 1; index >= 0 && budget > 0; index -= 1) {
    const session = archive[index]!;
    recent.push(session.history.length > budget
      ? PairwiseSorterEngine.restore(session).getState(budget) : structuredClone(session));
    budget -= Math.max(1, session.history.length);
  }
  return recent.reverse();
}

/** Выбирает ближайшего оставшегося соседа ниже старого места или выше у конца рейтинга. */
function reviewOpponents(previousOrder: readonly string[], pending: ReadonlySet<string>): Record<string, string> {
  const opponents = new Map<string, string>();
  let neighbor: string | undefined;
  for (const id of previousOrder) {
    if (!pending.has(id)) neighbor = id;
    else if (neighbor !== undefined) opponents.set(id, neighbor);
  }
  neighbor = undefined;
  for (let index = previousOrder.length - 1; index >= 0; index--) {
    const id = previousOrder[index]!;
    if (!pending.has(id)) neighbor = id;
    else if (neighbor !== undefined) opponents.set(id, neighbor);
  }
  return Object.fromEntries(opponents);
}

/** Готовит неизменяемый снимок тайтла для движка по данным текущей коллекции. */
function comparisonItemLookup(collection: Collection): (id: string) => Item {
  const { worksById, entriesByWorkId } = createWorkIndex(collection);
  return id => {
    const anime = worksById.get(id);
    const entry = entriesByWorkId.get(id);
    if (!anime || !entry) throw new LocalizedError(() => i18n.errors.missingTitle);
    const tagIds = [
      ...(anime.genres ?? []).map(genre => genre.id),
      ...(anime.themes ?? []).map(theme => 'theme:' + theme.id),
    ];
    return {
      id, title: title(anime), userScore: entry.originalScore, communityScore: anime.communityScore,
      franchise: anime.franchise ?? null,
      ...(tagIds.length ? { tagIds } : {}),
    };
  };
}

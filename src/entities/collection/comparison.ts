import type { Collection } from './model';
import { genreTitleIds, selectedGenreIds } from './genres';
import { ratingAssignments } from './ratings';
import { PairwiseSorterEngine } from '../sorting/engine';
import type { EngineView, Item, SortingSession } from '../sorting/session';
import { MIN_COMPARISON_TITLES } from '../../config/selection';
import { SORTING_SETTINGS } from '../../config/sorting';

export const COMPARISON_MINIMUM_HINT = `Отметь хотя бы ${MIN_COMPARISON_TITLES} тайтла.`;

/** Проверяет доступность сценария и минимальный размер его набора. */
export function canStartComparison(collection: Collection, scenario: 'new' | 'genre' | 'resume'): boolean {
  if (scenario === 'resume' && !collection.session) return false;
  if (scenario === 'new' && collection.genreRanking || scenario === 'genre' && !collection.genreRanking) return false;
  return selectedGenreIds(collection).length >= MIN_COMPARISON_TITLES;
}

/** Восстанавливает набор для экспорта в сохранениях, созданных до явного снимка. */
export function appliedRatingSetIds(collection: Collection): readonly string[] {
  if (collection.ratingSetIds) return collection.ratingSetIds;
  const input = collection.session?.input;
  if (!input?.pending.length) return collection.orderedIds;
  return input.pending;
}

/** Начинает новый цикл сравнения, сохраняя готовую базу. */
export function beginComparison(collection: Collection, scenario: 'new' | 'review',
  chosenIds = selectedGenreIds(collection)): Collection {
  const listed = new Set(collection.entries.map(entry => entry.animeId));
  if (new Set(chosenIds).size !== chosenIds.length || chosenIds.some(id => !listed.has(id))) {
    throw new Error('Отметь разные тайтлы из своего списка.');
  }
  if (scenario === 'new' && chosenIds.length < MIN_COMPARISON_TITLES) throw new Error(COMPARISON_MINIMUM_HINT);
  const previousGroups = collection.session
    ? comparisonView(PairwiseSorterEngine.restore(collection.session)).orderedGroups
    : collection.orderedIds.map(id => [id]);
  if (scenario === 'review' && (chosenIds.length !== 1 || !previousGroups.some(group => group.includes(chosenIds[0]!)))) {
    throw new Error('Для пересмотра выбери один тайтл из рейтинга.');
  }
  if (scenario === 'new' && collection.genreRanking) {
    const eligible = genreTitleIds(collection, collection.genreRanking.genre.id);
    if (chosenIds.some(id => !eligible.has(id))) throw new Error('Отметь тайтлы выбранного жанра.');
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
    comparisonSelection: { ids: [...(scenario === 'new' ? pendingIds : selectedGenreIds(collection))], scenario },
    ratingSetIds: [...(scenario === 'new' ? pendingIds : appliedRatingSetIds(collection))],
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

/** Возвращает отметки, соответствующие текущей сессии, включая сохранения без этого поля. */
export function comparisonSelection(collection: Collection): NonNullable<Collection['comparisonSelection']> {
  return collection.comparisonSelection ?? (collection.session?.input.known.length === 0
    ? { ids: collection.session.input.pending, scenario: 'new' }
    : { ids: collection.selectedIds });
}

/** Применяет правки набора с сохранением ответов по оставшимся тайтлам. */
export function updateComparisonSelection(collection: Collection): Collection {
  const session = collection.session;
  if (!session) return collection;
  const previousSelection = comparisonSelection(collection);
  const before = new Set(previousSelection.ids);
  const selected = new Set(selectedGenreIds(collection));
  if (selected.size < MIN_COMPARISON_TITLES) throw new Error(COMPARISON_MINIMUM_HINT);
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
    const { scores, changedIds, choices } = updated.ratingTransition;
    updated.ratingTransition.changedIds = [...new Set([
      ...changedIds.filter(id => selected.has(id)), ...pending.filter(id => scores[id] === undefined),
    ])];
    if (choices) updated.ratingTransition.choices = Object.fromEntries(Object.entries(choices).filter(([id]) => selected.has(id)));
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
  const items = new Map(collection.animes.map(anime => [anime.id, anime]));
  const entries = new Map(collection.entries.map(entry => [entry.animeId, entry]));
  return id => {
    const anime = items.get(id);
    const entry = entries.get(id);
    if (!anime || !entry) throw new Error('В коллекции отсутствуют данные произведения.');
    return {
      id, title: anime.russian || anime.name, userScore: entry.originalScore, communityScore: anime.communityScore,
      franchise: anime.franchise ?? null,
      ...(anime.genres?.length ? { genreIds: anime.genres.map(genre => genre.id) } : {}),
    };
  };
}

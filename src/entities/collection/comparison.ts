import type { Collection, ComparisonMode, WorkId } from './model';
import { ratingAssignments } from './ratings';
import { PairwiseSorterEngine } from '../sorting/engine';
import { comparisonActionCount } from '../sorting/journal';
import type { EngineView, Item, SortingSession } from '../sorting/session';
import { SORTING_SETTINGS } from '../../config/sorting';

/** Проверяет доступность сценария независимо от текущих отметок и фильтров. */
export function canChooseComparisonMode(collection: Collection, scenario: ComparisonMode): boolean {
  return scenario === 'new' || collection.orderedIds.length > 0 && comparisonCandidates(collection, scenario).size > 0;
}

/** Проверяет, что среди отмеченных тайтлов есть кандидаты для запуска сценария. */
export function canStartComparison(collection: Collection, scenario: ComparisonMode): boolean {
  if (scenario === 'new') return collection.selectedIds.length > 0;
  if (collection.orderedIds.length === 0) return false;
  const candidates = comparisonCandidates(collection, scenario);
  return collection.selectedIds.some(id => candidates.has(id));
}

/** Определяет кандидатов на пересмотр или дополнение по их наличию в рейтинге. */
export function comparisonCandidates(collection: Collection, scenario: 'review' | 'add', orderedIds: Iterable<string> = collection.orderedIds): Set<string> {
  const ordered = new Set(orderedIds);
  if (scenario === 'review') return ordered;
  return new Set(collection.entries.filter(entry => !ordered.has(entry.animeId)).map(entry => entry.animeId));
}

/** Тайтлы одного каталога Shikimori, участвующие в новом цикле сравнения. */
export interface FranchiseGroup { key: string; ids: WorkId[] }

/** Ищет серии только среди тайтлов, которым предстоит определить место. */
export function comparisonFranchises(collection: Collection, scenario: ComparisonMode): FranchiseGroup[] {
  const candidates = scenario === 'new' ? null : comparisonCandidates(collection, scenario);
  return franchisesForTitles(collection, collection.selectedIds.filter(id => !candidates || candidates.has(id)));
}

/** Возвращает серии из очереди текущей сессии до первого ответа, включая правки набора. */
export function regroupingFranchises(collection: Collection): FranchiseGroup[] {
  const session = collection.session;
  if (!session?.progress.current || !canRegroup(session)) return [];
  return franchisesForTitles(collection, comparisonPendingIds(collection, session));
}

/** Начинает новый цикл, сохраняя готовую базу и подтверждённые группы новых тайтлов. */
export function beginComparison(collection: Collection, scenario: ComparisonMode, chosenIds = collection.selectedIds,
  pendingGroups?: string[][]): Collection {
  const listed = new Set(collection.entries.map(entry => entry.animeId));
  if (chosenIds.length === 0 || new Set(chosenIds).size !== chosenIds.length || chosenIds.some(id => !listed.has(id))) {
    throw new Error('Выбери хотя бы одно произведение из списка.');
  }
  const previousGroups = collection.session
    ? comparisonView(PairwiseSorterEngine.restore(collection.session)).orderedGroups
    : collection.orderedIds.map(id => [id]);
  if (scenario !== 'new' && previousGroups.length === 0) throw new Error('Сначала построй исходный порядок.');
  const candidates = scenario === 'new' ? null : comparisonCandidates(collection, scenario, previousGroups.flat());
  const pendingIds = chosenIds.filter(id => !candidates || candidates.has(id));
  if (pendingIds.length === 0) {
    throw new Error(scenario === 'review' ? 'Отметь тайтлы, у которых уже есть место в рейтинге.'
      : 'Отметь тайтлы вне рейтинга.');
  }
  const pendingSet = new Set(pendingIds);
  const knownIds = scenario === 'new' ? [] : previousGroups
    .map(group => group.filter(id => !pendingSet.has(id))).filter(group => group.length > 0);
  const item = comparisonItemLookup(collection);
  const engine = new PairwiseSorterEngine({
    known: knownIds.map(group => group.map(item)),
    pending: pendingIds.map(item),
    ...(pendingGroups?.length ? { pendingGroups } : {}),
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
    comparisonSelection: { ids: [...collection.selectedIds], scenario },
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

/** Применяет правки набора и подтверждённые до первого ответа группы. */
export function updateComparisonSelection(collection: Collection, pendingGroups?: string[][]): Collection {
  const session = collection.session;
  if (!session?.progress.current) return collection;
  if (pendingGroups !== undefined && !canRegroup(session)) {
    throw new Error('Группы можно изменить до первого ответа.');
  }
  const groupsChanged = pendingGroups !== undefined && JSON.stringify(pendingGroups) !== JSON.stringify(session.input.pendingGroups ?? []);
  const previousSelection = comparisonSelection(collection);
  const before = new Set(previousSelection.ids);
  const selected = new Set(collection.selectedIds);
  if (!groupsChanged && before.size === selected.size && [...before].every(id => selected.has(id))) return collection;

  const known = new Set(session.input.known.flat());
  const pending = new Set(comparisonPendingIds(collection, session));
  if (known.size + pending.size === 0) throw new Error('Выбери хотя бы один тайтл.');

  const updated = structuredClone(collection);
  updated.comparisonSelection = { ...previousSelection, ids: [...selected] };
  if (!groupsChanged && pending.size === session.input.pending.length && session.input.pending.every(id => pending.has(id))) return updated;

  const item = comparisonItemLookup(collection);
  const engine = PairwiseSorterEngine.restore(session).withPending([...pending].map(item), pendingGroups);
  updated.session = engine.getState();
  if (updated.archivedSessions) updated.archivedSessions = trimComparisonArchive(updated.archivedSessions, updated.session.history.length);
  updated.orderedIds = updated.session.progress.orderedIds;
  if (updated.ratingTransition) {
    const { changedIds, choices } = updated.ratingTransition;
    updated.ratingTransition.changedIds = [...new Set([...changedIds.filter(id => known.has(id) || pending.has(id)), ...pending])];
    if (choices) updated.ratingTransition.choices = Object.fromEntries(
      Object.entries(choices).filter(([id]) => known.has(id) || pending.has(id)));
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

/** Считает возможность слияния по ответам всей сессии, включая свёрнутый журнал. */
function canRegroup(session: SortingSession): boolean {
  return (session.checkpoint?.comparisonCount ?? 0) + comparisonActionCount(session.history) === 0;
}

/** Определяет очередь текущей сессии с учётом ещё не применённых отметок. */
function comparisonPendingIds(collection: Collection, session: SortingSession): string[] {
  const previous = comparisonSelection(collection);
  const before = new Set(previous.ids);
  const selected = new Set(collection.selectedIds);
  const known = new Set(session.input.known.flat());
  const pending = new Set(session.input.pending.filter(id => !before.has(id) || selected.has(id)));
  const scenario = previous.scenario;
  const candidates = scenario === 'add' ? comparisonCandidates(collection, scenario, known)
    : scenario === 'review' ? comparisonCandidates(collection, scenario) : null;
  for (const id of selected) {
    if (!before.has(id) && !known.has(id) && (!candidates || candidates.has(id))) pending.add(id);
  }
  return [...pending];
}

/** Собирает только серии с двумя или более тайтлами из переданной очереди. */
function franchisesForTitles(collection: Collection, ids: readonly string[]): FranchiseGroup[] {
  const selected = new Set(ids);
  const groups = new Map<string, FranchiseGroup>();
  for (const work of collection.animes) {
    if (!work.franchise || !selected.has(work.id)) continue;
    const group = groups.get(work.franchise);
    if (group) group.ids.push(work.id);
    else groups.set(work.franchise, { key: work.franchise, ids: [work.id] });
  }
  return [...groups.values()].filter(group => group.ids.length > 1);
}

/** Готовит неизменяемый снимок тайтла для движка по данным текущей коллекции. */
function comparisonItemLookup(collection: Collection): (id: string) => Item {
  const items = new Map(collection.animes.map(anime => [anime.id, anime]));
  const entries = new Map(collection.entries.map(entry => [entry.animeId, entry]));
  return id => {
    const anime = items.get(id);
    const entry = entries.get(id);
    if (!anime || !entry) throw new Error('В коллекции отсутствуют данные произведения.');
    return { id, title: anime.russian || anime.name, userScore: entry.originalScore, communityScore: anime.communityScore };
  };
}

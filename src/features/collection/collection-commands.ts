import { selectWork, toggleVisibleSelection } from '../selection/selection';
import type { DisplayFilters } from '../selection/filters';
import type { ComparisonScenario } from './comparison-scenarios';
import { RATING_DEFAULTS } from '../../config/ratings';
import { beginComparison, comparisonView, trimComparisonArchive, updateComparisonSelection } from '../../entities/collection/comparison';
import type { Collection, Score } from '../../entities/collection/model';
import { popularityById, type PopularityById } from '../../entities/collection/popularity';
import { fixedRatingCutoffs, moveRatingCutoff, presetRatingCutoffs, ratingAssignments, reconcileRatings, scaleFromCutoffs, scaleToCutoffs } from '../../entities/collection/ratings';
import type { RatingCutoffs, RatingThreshold } from '../../entities/collection/ratings';
import { PairwiseSorterEngine } from '../../entities/sorting/engine';
import { isRelation } from '../../entities/sorting/journal';
import type { Relation } from '../../entities/sorting/relations';
import type { Answer, CurrentPair, EngineView, MutationResult } from '../../entities/sorting/session';

/** Снимок текущего сравнения, пересмотра и команд оценивания. */
export interface CollectionView {
  popularity: PopularityById;
  sorting: EngineView | null;
  comparisonError: string | null;
  comparisonRevision: { eventId: string; leftId: string; rightId: string; previousAnswer: Relation } | null;
  comparisonConflict: { answer: Relation; eventIds: string[]; message: string } | null;
  ratingEditor: { center: number; method: 'manual' | 'uniform' | 'bell'; error: string | null };
}

export type CommandResult = 'data' | 'view' | 'none' | 'error';

export type RatingChange =
  | { type: 'method'; method: CollectionView['ratingEditor']['method'] }
  | { type: 'center'; center: number };

/** Управляет активной коллекцией, сессией и оценками независимо от DOM. */
export class CollectionCommands {
  private active: Collection | null = null;
  private engine: PairwiseSorterEngine | null = null;
  private readonly openedResults = new Set<string>();
  private readonly state: CollectionView = {
    popularity: new Map(),
    sorting: null, comparisonError: null, comparisonRevision: null, comparisonConflict: null,
    ratingEditor: { center: RATING_DEFAULTS.center, method: 'manual', error: null },
  };

  /** Текущая коллекция для отображения, выбора произведений и импорта. */
  get collection(): Collection | null { return this.active; }

  /** Возвращает данные сравнения и оценивания для отображения. */
  get view(): Readonly<CollectionView> { return this.state; }

  /** Передаёт ошибку операции с активной коллекцией на экран. */
  reportError(message: string): void { this.state.comparisonError = message; }

  /** Принимает обновлённый снимок коллекции и подготавливает представление её сессии. */
  replaceCollection(collection: Collection): void {
    const popularity = popularityById(collection.works);
    if (this.active?.id !== collection.id) {
      this.state.ratingEditor = { center: RATING_DEFAULTS.center, method: 'manual', error: null };
    }
    if (this.active?.session !== collection.session) {
      this.engine = collection.session ? PairwiseSorterEngine.restore(collection.session) : null;
    }
    this.active = collection;
    this.state.popularity = popularity;
    this.state.sorting = this.engine ? comparisonView(this.engine) : null;
  }

  /** Открывает сохранённую коллекцию и сообщает, изменились ли оценки. */
  open(collection: Collection): boolean {
    this.replaceCollection(collection);
    this.clearRevision();
    this.state.ratingEditor.error = null;
    this.state.ratingEditor.method = 'manual';
    return this.settleRatings();
  }

  /** Закрывает удалённую коллекцию и очищает состояние её сессии. */
  forgetCollection(id: string): void {
    this.openedResults.delete(id);
    if (this.active?.id !== id) return;
    this.active = null;
    this.state.popularity = new Map();
    this.engine = null;
    this.state.sorting = null;
    this.clearRevision();
  }

  /** Назначает стартовые оценки при первом открытии завершённого результата. */
  initializeRatings(): boolean {
    const view = this.state.sorting;
    const collection = this.active;
    if (view?.status !== 'complete' || !collection || this.openedResults.has(collection.id)) return false;
    this.openedResults.add(collection.id);
    if (collection.ratings.topScore !== null || collection.ratingTransition) return false;
    const { center, preset } = RATING_DEFAULTS;
    this.state.ratingEditor.center = center;
    this.state.ratingEditor.method = preset;
    collection.ratings = scaleFromCutoffs(view.orderedGroups, presetRatingCutoffs(view.orderedGroups, preset, center));
    return true;
  }

  setSelected(id: string, selected: boolean): CommandResult {
    if (!this.active || this.active.selectedIds.includes(id) === selected) return 'none';
    return selectWork(this.active, id, selected) ? 'data' : 'none';
  }

  toggleVisible(filters: DisplayFilters, scenario: ComparisonScenario): CommandResult {
    return this.active && toggleVisibleSelection(this.active, filters, scenario, this.state.popularity) ? 'data' : 'none';
  }

  /** Запускает сравнение с нуля или пересмотр выбранного места. */
  startComparison(reviewId?: string): CommandResult {
    const collection = this.active;
    if (!collection || reviewId && !collection.orderedIds.includes(reviewId)) return 'none';

    try {
      this.applyComparison(beginComparison(collection, reviewId ? 'review' : 'new', reviewId ? [reviewId] : undefined));
      return 'data';
    } catch (error) {
      this.state.comparisonError = error instanceof Error ? error.message : 'Не удалось начать сравнение.';
      return 'error';
    }
  }

  /** Применяет изменённый набор при продолжении, возвращая none, если применять нечего. */
  resumeComparison(): CommandResult {
    if (!this.active) return 'none';
    try {
      const updated = updateComparisonSelection(this.active);
      if (updated === this.active) return 'none';
      this.applyComparison(updated);
      return 'data';
    } catch (error) {
      this.state.comparisonError = error instanceof Error ? error.message : 'Не удалось применить набор.';
      return 'error';
    }
  }

  /** Открывает пару из текущего журнала, оставляя текущий вопрос за пределами пересмотра. */
  openRevision(eventId: string): boolean {
    if (this.state.comparisonRevision) return false;
    const event = this.state.sorting?.activeAnswers.find(answer => answer.id === eventId);
    if (!event?.leftId || !event.rightId || !isRelation(event.answer)) return false;
    this.state.comparisonError = null;
    this.state.comparisonRevision = { eventId, leftId: event.leftId, rightId: event.rightId, previousAnswer: event.answer };
    return true;
  }

  /** Закрывает пересмотр и убирает связанные сообщения. */
  cancelRevision(): void {
    if (this.state.comparisonRevision) this.clearRevision();
  }

  /** Применяет ответ к текущему вопросу или предлагает согласовать пересмотр. */
  answer(side: Answer): CommandResult {
    const revision = this.state.comparisonRevision;
    if (!revision) return this.changeComparison(engine => engine.answer(side));

    const { swapped } = displayedComparison(this.state);
    const answer = swapped ? oppositeAnswer(side) : side;
    if (isRelation(answer) && answer !== revision.previousAnswer && !this.state.comparisonConflict) {
      return this.changeComparison(engine => {
        const result = engine.revise(revision.eventId, answer);
        if (result.conflict) this.state.comparisonConflict = { answer, ...result.conflict };
        return result;
      });
    }
    return 'none';
  }

  /** После подтверждения применяет ответ вместе с пересмотром связанных решений. */
  confirmRevision(): CommandResult {
    const revision = this.state.comparisonRevision;
    const conflict = this.state.comparisonConflict;
    return revision && conflict ? this.changeComparison(engine => engine.revise(revision.eventId, conflict.answer, true)) : 'none';
  }

  /** Отменяет последнее действие текущего цикла. */
  undo(): CommandResult { return this.changeComparison(engine => engine.undo()); }

  /** Изменяет способ распределения оценок или центр колокола. */
  changeRating(change: RatingChange): CommandResult {
    const view = this.state.sorting;
    if (!this.active || this.active.ratingTransition || view?.status !== 'complete') return 'none';
    const editor = this.state.ratingEditor;
    const wasError = editor.error !== null;
    editor.error = null;
    try {
      if (change.type === 'method') {
        if (change.method === editor.method) return wasError ? 'view' : 'none';
        if (change.method !== 'manual') {
          return this.applyRatings(presetRatingCutoffs(view.orderedGroups, change.method, editor.center), change.method);
        }
        editor.method = 'manual';
      } else {
        const { center } = change;
        if (!Number.isFinite(center) || center < 1 || center > 10) throw new Error('Центр распределения должен быть от 1 до 10.');
        if (center === editor.center) return wasError ? 'view' : 'none';
        editor.center = center;
        if (editor.method === 'bell') return this.applyRatings(presetRatingCutoffs(view.orderedGroups, 'bell', center), 'bell');
      }
      return 'view';
    } catch (error) {
      editor.error = error instanceof Error ? error.message : 'Не удалось изменить оценку.';
      return 'error';
    }
  }

  /** Переносит начало оценки к границе между группами, включая пустые диапазоны. */
  moveRatingBoundary(score: number, position: number): CommandResult {
    const collection = this.active;
    const view = this.state.sorting;
    if (!collection || view?.status !== 'complete' || collection.ratingTransition || !validRating(score) || score === 10) return 'none';

    const groups = view.orderedGroups;
    const threshold = (score + 1) as RatingThreshold;
    this.state.ratingEditor.error = null;
    try {
      const existing = scaleToCutoffs(groups, collection.ratings);
      if (existing?.[threshold] === position) return 'none';
      const cutoffs = existing ?? fixedRatingCutoffs(groups, score);
      return this.applyRatings(moveRatingCutoff(groups, cutoffs, threshold, position), 'manual');
    } catch (error) {
      this.state.ratingEditor.error = error instanceof Error ? error.message : 'Не удалось переместить границу оценки.';
      return 'error';
    }
  }

  /** Переназначает оценки тайтлов из предупреждения, сохраняя остальные баллы. */
  reevaluateRatings(): CommandResult {
    const collection = this.active;
    const view = this.state.sorting;
    const transition = collection?.ratingTransition;
    if (!collection || !transition || view?.status !== 'complete') return 'none';

    const { conflict, affectedIds } = reconcileRatings(view.orderedGroups, collection.ratings, transition);
    if (!conflict) return 'none';
    return this.settleRatings({ scores: transition.scores, changedIds: affectedIds }) ? 'data' : 'none';
  }

  /** Открывает изменённое сравнение и согласовывает оценки с новым порядком. */
  private applyComparison(collection: Collection): void {
    this.replaceCollection(collection);
    this.clearRevision();
    this.state.ratingEditor.error = null;
    this.state.ratingEditor.method = 'manual';
    this.settleRatings();
  }

  /** Применяет результат команды движка вместе с согласованным порядком и оценками. */
  private changeComparison(change: (engine: PairwiseSorterEngine) => MutationResult): CommandResult {
    const collection = this.active;
    const view = this.state.sorting;
    if (!collection || !this.engine || !view) return 'none';
    try {
      const previousGrades = !collection.ratingTransition && collection.ratings.topScore !== null && view.status === 'complete'
        ? ratingAssignments(view.orderedGroups, collection.ratings) : null;
      const result = change(this.engine);
      if (!result.ok) {
        this.state.comparisonError = result.conflict?.message ?? 'Это действие сейчас недоступно.';
        return result.conflict ? 'view' : 'error';
      }
      collection.session = this.engine.getState();
      if (collection.archivedSessions) {
        collection.archivedSessions = trimComparisonArchive(collection.archivedSessions, collection.session.history.length);
      }
      this.state.sorting = comparisonView(this.engine);
      collection.orderedIds = this.state.sorting.orderedGroups.flat();
      if (previousGrades) {
        const placed = new Set(collection.orderedIds);
        collection.ratingTransition = { scores: previousGrades, changedIds: Object.keys(previousGrades).filter(id => !placed.has(id)) };
      }
      this.clearRevision();
      this.state.ratingEditor.method = 'manual';
      this.settleRatings();
      return 'data';
    } catch (error) {
      this.state.comparisonError = error instanceof Error ? error.message : 'Не удалось применить ответ.';
      return 'error';
    }
  }

  /** Применяет шкалу по стабильным опорам и задаёт способ её отображения. */
  private applyRatings(cutoffs: RatingCutoffs, method: CollectionView['ratingEditor']['method']): CommandResult {
    if (!this.active || !this.state.sorting || this.active.ratingTransition) return 'none';
    this.active.ratings = scaleFromCutoffs(this.state.sorting.orderedGroups, cutoffs);
    this.state.ratingEditor.method = method;
    return 'data';
  }

  /** Завершает перенос оценок после сортировки, после назначения новых оценок. */
  private settleRatings(transition = this.active?.ratingTransition): boolean {
    const view = this.state.sorting;
    if (!this.active || !transition || view?.status !== 'complete') return false;
    const resolved = reconcileRatings(view.orderedGroups, this.active.ratings, transition);
    if (resolved.conflict) return false;
    this.active.ratings = resolved.scale;
    delete this.active.ratingTransition;
    if (resolved.usedDefaultPreset) {
      this.state.ratingEditor.method = RATING_DEFAULTS.preset;
      this.state.ratingEditor.center = RATING_DEFAULTS.center;
    }
    return true;
  }

  /** Убирает выбранную для пересмотра пару и связанное с ней сообщение. */
  private clearRevision(): void {
    this.state.comparisonRevision = null;
    this.state.comparisonConflict = null;
    this.state.comparisonError = null;
  }
}

/** При пересмотре ответа ставит ещё не размещённый тайтл слева, сохраняя порядок пары в журнале. */
export function displayedComparison({ sorting, comparisonRevision }: Pick<CollectionView, 'sorting' | 'comparisonRevision'>):
  { pair: CurrentPair | null; swapped: boolean } {
  if (comparisonRevision && sorting?.pendingIds.includes(comparisonRevision.rightId)
    && !sorting.pendingIds.includes(comparisonRevision.leftId)) {
    return { pair: { leftId: comparisonRevision.rightId, rightId: comparisonRevision.leftId }, swapped: true };
  }
  return { pair: comparisonRevision ?? sorting?.current ?? null, swapped: false };
}

/** Меняет направление ответа при перестановке сторон, сохраняя равенство и пропуск. */
export function oppositeAnswer(answer: Answer): Answer {
  if (answer === 'left') return 'right';
  if (answer === 'right') return 'left';
  return answer;
}

/** Принимает только целые оценки шкалы 1–10. */
function validRating(value: number): value is Score {
  return Number.isInteger(value) && value >= 1 && value <= 10;
}

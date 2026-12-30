import { userMessage, i18n } from '../../shared/i18n/i18n';
import { selectWork, toggleVisibleSelection } from '../selection/selection';
import type { DisplayFilters } from '../selection/filters';
import type { ComparisonScenario } from '../selection/comparison-scenarios';
import { RATING_DEFAULTS } from '../../config/ratings';
import { beginComparison, comparisonView, trimComparisonArchive, updateComparisonSelection } from '../../entities/collection/comparison';
import type { Collection } from '../../entities/collection/model';
import type { CommandResult } from '../command-result';
import { RatingCommands, type RatingChange, type RatingEditor } from '../rating/rating-commands';
import { popularityById, type PopularityById } from '../../entities/classification/popularity';
import { ratingAssignments } from '../../entities/rating/ratings';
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
  ratingEditor: RatingEditor;
}

/** Управляет активной коллекцией, сессией и оценками независимо от DOM. */
export class CollectionCommands {
  private active: Collection | null = null;
  private engine: PairwiseSorterEngine | null = null;
  private readonly openedResults = new Set<string>();
  private error: (() => string) | null = null;
  private readonly state: Omit<CollectionView, 'comparisonError'> = {
    popularity: new Map(),
    sorting: null, comparisonRevision: null, comparisonConflict: null,
    ratingEditor: { center: RATING_DEFAULTS.center, method: 'manual', error: null },
  };

  /** Текущая коллекция для отображения, выбора произведений и импорта. */
  get collection(): Collection | null { return this.active; }

  /** Возвращает данные сравнения и оценивания для отображения. */
  get view(): Readonly<CollectionView> { return { ...this.state, comparisonError: this.error?.() ?? null }; }

  /** Передаёт ошибку операции с активной коллекцией на экран. */
  reportError(message: (() => string) | null): void { this.error = message; }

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
    return this.ratings()?.settleRatings() ?? false;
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
    return this.ratings()?.initialize() ?? false;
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
      this.error = userMessage(error, () => i18n.comparison.startFailed);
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
      this.error = userMessage(error, () => i18n.comparison.selectionFailed);
      return 'error';
    }
  }

  /** Открывает пару из текущего журнала, оставляя текущий вопрос за пределами пересмотра. */
  openRevision(eventId: string): boolean {
    if (this.state.comparisonRevision) return false;
    const event = this.state.sorting?.activeAnswers.find(answer => answer.id === eventId);
    if (!event?.leftId || !event.rightId || !isRelation(event.answer)) return false;
    this.error = null;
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
        if (result.conflict) this.state.comparisonConflict = { answer, eventIds: result.conflict.eventIds, get message() { return i18n.errors.conflictingAnswer; } };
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

  private ratings(): RatingCommands | null {
    return this.active && this.state.sorting
      ? new RatingCommands(this.active, this.state.sorting, this.state.ratingEditor) : null;
  }

  changeRating(change: RatingChange): CommandResult {
    return this.ratings()?.changeRating(change) ?? 'none';
  }

  moveRatingBoundary(score: number, position: number): CommandResult {
    return this.ratings()?.moveRatingBoundary(score, position) ?? 'none';
  }

  reevaluateRatings(): CommandResult {
    return this.ratings()?.reevaluateRatings() ?? 'none';
  }

  /** Открывает изменённое сравнение и согласовывает оценки с новым порядком. */
  private applyComparison(collection: Collection): void {
    this.replaceCollection(collection);
    this.clearRevision();
    this.state.ratingEditor.error = null;
    this.state.ratingEditor.method = 'manual';
    this.ratings()?.settleRatings();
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
        this.error = result.conflict ? () => i18n.errors.conflictingAnswer : () => i18n.comparison.unavailable;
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
      this.ratings()?.settleRatings();
      return 'data';
    } catch (error) {
      this.error = userMessage(error, () => i18n.comparison.couldNotApplyYourAnswer);
      return 'error';
    }
  }

  /** Убирает выбранную для пересмотра пару и связанное с ней сообщение. */
  private clearRevision(): void {
    this.state.comparisonRevision = null;
    this.state.comparisonConflict = null;
    this.error = null;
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

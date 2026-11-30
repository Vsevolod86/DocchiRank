import { RATING_DEFAULTS } from '../../config/ratings';
import { beginComparison, comparisonFranchises, comparisonSelection, regroupingFranchises, trimComparisonArchive, updateComparisonSelection } from '../../entities/collection/comparison';
import type { FranchiseGroup } from '../../entities/collection/comparison';
import type { Collection, ComparisonMode, Score } from '../../entities/collection/model';
import { presetRatingCutoffs, ratingAssignments, reconcileRatings, scaleFromCutoffs, scaleToCutoffs, setGroupRating } from '../../entities/collection/ratings';
import type { RatingCutoffs } from '../../entities/collection/ratings';
import { PairwiseSorterEngine } from '../../entities/sorting/engine';
import { isRelation } from '../../entities/sorting/journal';
import type { Relation } from '../../entities/sorting/relations';
import type { Answer, EngineView, MutationResult } from '../../entities/sorting/session';

/** Снимок текущего сравнения, пересмотра и команд оценивания. */
export interface CollectionView {
  sorting: EngineView | null;
  franchiseSetup: FranchiseChoice[] | null;
  comparisonError: string | null;
  comparisonRevision: { eventId: string; leftId: string; rightId: string; previousAnswer: Relation } | null;
  comparisonConflict: { answer: Relation; eventIds: string[]; message: string } | null;
  ratingEditor: { center: number; method: 'manual' | 'uniform' | 'bell'; error: string | null };
}

/** Стартовая группа серии с отметкой, действующей до подтверждения. */
export interface FranchiseChoice extends FranchiseGroup { checked: boolean; excludedIds: Set<string> }

export const MIN_EDITABLE_FRANCHISE_SIZE = 3;

/** Возвращает подтверждаемые группы как отдельные блоки из двух или более произведений. */
export function selectedFranchiseGroups(groups: readonly FranchiseChoice[]): string[][] {
  return groups.filter(group => group.checked)
    .map(group => group.ids.filter(id => !group.excludedIds.has(id)))
    .filter(ids => ids.length > 1);
}

/** Управляет активной коллекцией, сессией и оценками независимо от DOM. */
export class CollectionCommands {
  private active: Collection | null = null;
  private engine: PairwiseSorterEngine | null = null;
  private regrouping = false;
  private readonly openedResults = new Set<string>();
  private readonly state: CollectionView = {
    sorting: null, franchiseSetup: null, comparisonError: null, comparisonRevision: null, comparisonConflict: null,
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
    if (this.active?.id !== collection.id) {
      this.cancelFranchiseSetup();
      this.state.ratingEditor = { center: RATING_DEFAULTS.center, method: 'manual', error: null };
    }
    if (this.active?.session !== collection.session) {
      this.engine = collection.session ? PairwiseSorterEngine.restore(collection.session) : null;
    }
    this.active = collection;
    this.state.sorting = this.engine?.getView() ?? null;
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
    this.engine = null;
    this.state.sorting = null;
    this.cancelFranchiseSetup();
    this.clearRevision();
  }

  /** Назначает стартовые оценки при первом открытии завершённого результата. */
  initializeRatings(): boolean {
    const view = this.state.sorting;
    const collection = this.active;
    if (view?.status !== 'complete' || !collection || this.openedResults.has(collection.id)) return false;
    this.openedResults.add(collection.id);
    if (collection.ratings.topScore !== null || collection.ratings.manualStart || collection.ratingTransition) return false;
    const { center, preset } = RATING_DEFAULTS;
    this.state.ratingEditor.center = center;
    this.state.ratingEditor.method = preset;
    collection.ratings = scaleFromCutoffs(view.orderedGroups, presetRatingCutoffs(view.orderedGroups, preset, center));
    return true;
  }

  /** Продолжает текущий набор или предлагает подтвердить серии перед новой сессией. */
  startComparison(scenario: ComparisonMode, reviewId?: string, confirmed = false): 'started' | 'grouping' | 'error' {
    const collection = this.active;
    if (!collection || (confirmed && !this.state.franchiseSetup)) return 'error';

    try {
      if (confirmed && this.regrouping && this.state.franchiseSetup) {
        const groups = selectedFranchiseGroups(this.state.franchiseSetup);
        this.applyComparison(updateComparisonSelection(collection, groups));
        return 'started';
      }

      const updated = !reviewId && comparisonSelection(collection).scenario === scenario
        ? updateComparisonSelection(collection) : collection;
      if (updated !== collection) {
        this.applyComparison(updated);
        return 'started';
      }

      const groups = !reviewId && !confirmed ? comparisonFranchises(collection, scenario) : [];
      if (groups.length) {
        this.state.franchiseSetup = groups.map(group => ({ ...group, checked: true, excludedIds: new Set<string>() }));
        this.state.comparisonError = null;
        return 'grouping';
      }

      const pendingGroups = confirmed ? selectedFranchiseGroups(this.state.franchiseSetup ?? []) : undefined;
      this.applyComparison(beginComparison(collection, reviewId ? 'review' : scenario,
        reviewId ? [reviewId] : collection.selectedIds, pendingGroups));
      return 'started';
    } catch (error) {
      this.state.comparisonError = error instanceof Error ? error.message : 'Не удалось начать сравнение.';
      return 'error';
    }
  }

  /** Открывает слияние для текущей сессии и подставляет уже подтверждённый состав групп. */
  prepareRegrouping(): boolean {
    const collection = this.active;
    const session = collection?.session;
    if (!collection || !session) return false;
    const groups = regroupingFranchises(collection);
    if (!groups.length) return false;

    const previous = new Set(session.input.pending);
    const grouped = new Set(session.input.pendingGroups?.flat());
    this.state.franchiseSetup = groups.map(group => {
      const newGroup = group.ids.filter(id => previous.has(id)).length < 2;
      const included = group.ids.filter(id => grouped.has(id));
      return {
        ...group,
        checked: newGroup || included.length >= 2,
        excludedIds: new Set(newGroup || included.length === 0 ? [] : group.ids.filter(id => !grouped.has(id))),
      };
    });
    this.state.comparisonError = null;
    this.regrouping = true;
    return true;
  }

  /** Меняет одну отметку серии или задаёт одно состояние всем группам. */
  setFranchiseGroups(checked: boolean, key?: string): void {
    for (const group of this.state.franchiseSetup ?? []) {
      if (key === undefined || group.key === key) group.checked = checked;
    }
  }

  /** Меняет состав включённой группы, сохраняя исключённый тайтл в общем наборе сравнения. */
  setFranchiseTitle(id: string, checked: boolean): void {
    const group = this.state.franchiseSetup?.find(choice => choice.ids.includes(id));
    if (!group?.checked || group.ids.length < MIN_EDITABLE_FRANCHISE_SIZE) return;
    if (checked) group.excludedIds.delete(id);
    else group.excludedIds.add(id);
  }

  /** Отбрасывает неподтверждённый выбор при выходе из подготовки. */
  cancelFranchiseSetup(): void {
    this.state.franchiseSetup = null;
    this.regrouping = false;
  }

  /** Применяет изменённый набор при продолжении, возвращая null, если применять нечего. */
  resumeComparison(): boolean | null {
    if (!this.active) return null;
    try {
      const updated = updateComparisonSelection(this.active);
      if (updated === this.active) return null;
      this.applyComparison(updated);
      return true;
    } catch (error) {
      this.state.comparisonError = error instanceof Error ? error.message : 'Не удалось применить набор.';
      return false;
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
  answer(answer: Answer): boolean {
    const revision = this.state.comparisonRevision;
    if (!revision) {
      return this.changeComparison(engine => engine.answer(answer));
    } else if (isRelation(answer) && answer !== revision.previousAnswer && !this.state.comparisonConflict) {
      return this.changeComparison(engine => {
        const result = engine.revise(revision.eventId, answer);
        if (result.conflict) this.state.comparisonConflict = { answer, ...result.conflict };
        return result;
      });
    }
    return false;
  }

  /** После подтверждения применяет ответ вместе с пересмотром связанных решений. */
  confirmRevision(): boolean {
    const revision = this.state.comparisonRevision;
    const conflict = this.state.comparisonConflict;
    return Boolean(revision && conflict && this.changeComparison(engine => engine.revise(revision.eventId, conflict.answer, true)));
  }

  /** Отменяет последнее действие текущего цикла. */
  undo(): boolean { return this.changeComparison(engine => engine.undo()); }

  /** Изменяет способ распределения, центр колокола или оценку целого класса. */
  changeRating(field: string, input: string, id?: string): boolean {
    const collection = this.active;
    const view = this.state.sorting;
    if (!collection || view?.status !== 'complete') return false;

    const groups = view.orderedGroups;
    const editor = this.state.ratingEditor;
    editor.error = null;
    try {
      if (field === 'rating-method') {
        if (input === 'manual') editor.method = 'manual';
        else if (input === 'uniform' || input === 'bell') {
          return this.applyRatings(presetRatingCutoffs(groups, input, editor.center), input);
        }
      } else if (field === 'rating-center') {
        const center = Number(input);
        if (!Number.isFinite(center) || center < 1 || center > 10) throw new Error('Центр распределения должен быть от 1 до 10.');
        editor.center = center;
        if (editor.method === 'bell') return this.applyRatings(presetRatingCutoffs(groups, 'bell', center), 'bell');
      } else {
        const score = Number(input);
        if (!validRating(score)) return false;
        if (field === 'rating-score' && id && !collection.ratingTransition) {
          // Первая оценка задаёт начальный интервал, пока пользователь не расставил границы.
          const scale = collection.ratings.topScore === null ? { topScore: score, boundaries: [] } : collection.ratings;
          const cutoffs = scaleToCutoffs(groups, scale)!;
          return this.applyRatings(setGroupRating(groups, cutoffs, id, score), 'manual');
        } else if (field === 'rating-placement' && id && collection.ratingTransition) {
          collection.ratingTransition.choices = { ...collection.ratingTransition.choices, [id]: score };
          this.settleRatings();
          return true;
        }
      }
    } catch (error) {
      editor.error = error instanceof Error ? error.message : 'Не удалось изменить оценку.';
    }
    return false;
  }

  /** Сбрасывает выбор интервалов на стыках или шкалу оценок целиком. */
  resetRatings(choicesOnly: boolean): boolean {
    const collection = this.active;
    if (!collection || this.state.sorting?.status !== 'complete') return false;
    this.state.ratingEditor.error = null;
    try {
      if (choicesOnly) {
        if (!collection.ratingTransition) return false;
        delete collection.ratingTransition.choices;
      } else {
        collection.ratings = { topScore: null, boundaries: [], manualStart: true };
        delete collection.ratingTransition;
        this.state.ratingEditor.method = 'manual';
      }
      return true;
    } catch (error) {
      this.state.ratingEditor.error = error instanceof Error ? error.message : 'Не удалось изменить распределение.';
      return false;
    }
  }

  /** Открывает изменённое сравнение и согласовывает оценки с новым порядком. */
  private applyComparison(collection: Collection): void {
    this.cancelFranchiseSetup();
    this.replaceCollection(collection);
    this.clearRevision();
    this.state.ratingEditor.error = null;
    this.state.ratingEditor.method = 'manual';
    this.settleRatings();
  }

  /** Применяет результат команды движка вместе с согласованным порядком и оценками. */
  private changeComparison(change: (engine: PairwiseSorterEngine) => MutationResult): boolean {
    const collection = this.active;
    const view = this.state.sorting;
    if (!collection || !this.engine || !view) return false;
    try {
      const previousGrades = !collection.ratingTransition && collection.ratings.topScore !== null && view.status === 'complete'
        ? ratingAssignments(view.orderedGroups, collection.ratings) : null;
      const result = change(this.engine);
      if (!result.ok) {
        this.state.comparisonError = result.conflict?.message ?? 'Это действие сейчас недоступно.';
        return false;
      }
      collection.session = this.engine.getState();
      if (collection.archivedSessions) {
        collection.archivedSessions = trimComparisonArchive(collection.archivedSessions, collection.session.history.length);
      }
      this.state.sorting = this.engine.getView();
      collection.orderedIds = this.state.sorting.orderedGroups.flat();
      if (previousGrades) {
        const placed = new Set(collection.orderedIds);
        collection.ratingTransition = { scores: previousGrades, changedIds: Object.keys(previousGrades).filter(id => !placed.has(id)) };
      }
      this.clearRevision();
      this.state.ratingEditor.method = 'manual';
      this.settleRatings();
      return true;
    } catch (error) {
      this.state.comparisonError = error instanceof Error ? error.message : 'Не удалось применить ответ.';
      return false;
    }
  }

  /** Применяет шкалу по стабильным опорам и задаёт способ её отображения. */
  private applyRatings(cutoffs: RatingCutoffs, method: CollectionView['ratingEditor']['method']): boolean {
    if (!this.active || !this.state.sorting || this.active.ratingTransition) return false;
    this.active.ratings = scaleFromCutoffs(this.state.sorting.orderedGroups, cutoffs);
    this.state.ratingEditor.method = method;
    return true;
  }

  /** Завершает перенос оценок после сортировки, когда все стыки разрешены. */
  private settleRatings(): boolean {
    const transition = this.active?.ratingTransition;
    const view = this.state.sorting;
    if (!this.active || !transition || view?.status !== 'complete') return false;
    const resolved = reconcileRatings(view.orderedGroups, this.active.ratings, transition, transition.choices);
    if (resolved.conflict || resolved.pending.length) return false;
    this.active.ratings = resolved.scale;
    delete this.active.ratingTransition;
    return true;
  }

  /** Убирает выбранную для пересмотра пару и связанное с ней сообщение. */
  private clearRevision(): void {
    this.state.comparisonRevision = null;
    this.state.comparisonConflict = null;
    this.state.comparisonError = null;
  }
}

/** Принимает только целые оценки шкалы 1–10. */
function validRating(value: number): value is Score {
  return Number.isInteger(value) && value >= 1 && value <= 10;
}

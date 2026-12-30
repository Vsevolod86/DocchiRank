import { userMessage, i18n } from '../../shared/i18n/i18n';
import { RATING_DEFAULTS } from '../../config/ratings';
import type { Collection } from '../../entities/collection/model';
import type { Score } from '../../entities/work/list-entry';
import { fixedRatingCutoffs, moveRatingCutoff, presetRatingCutoffs, reconcileRatings, scaleFromCutoffs, scaleToCutoffs } from '../../entities/rating/ratings';
import type { RatingCutoffs, RatingThreshold } from '../../entities/rating/ratings';
import type { EngineView } from '../../entities/sorting/session';
import type { CommandResult } from '../command-result';

export interface RatingEditor {
  center: number;
  method: 'manual' | 'uniform' | 'bell';
  error: (() => string) | null;
}

export type RatingChange =
  | { type: 'method'; method: RatingEditor['method'] }
  | { type: 'center'; center: number };

/** Операции над шкалой текущего порядка. Не хранят ссылку на предыдущую сессию. */
export class RatingCommands {
  constructor(
    private readonly collection: Pick<Collection, 'ratings' | 'ratingTransition'>,
    private readonly view: Pick<EngineView, 'status' | 'orderedGroups'>,
    private readonly editor: RatingEditor,
  ) {}

  initialize(): boolean {
    const { collection, view, editor } = this;
    if (view.status !== 'complete' || collection.ratings.topScore !== null || collection.ratingTransition) return false;
    const { center, preset } = RATING_DEFAULTS;
    editor.center = center;
    editor.method = preset;
    collection.ratings = scaleFromCutoffs(view.orderedGroups, presetRatingCutoffs(view.orderedGroups, preset, center));
    return true;
  }

  /** Изменяет способ распределения оценок или центр колокола. */
  changeRating(change: RatingChange): CommandResult {
    const view = this.view;
    if (this.collection.ratingTransition || view.status !== 'complete') return 'none';
    const editor = this.editor;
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
      editor.error = userMessage(error, () => i18n.result.couldNotChangeTheScore);
      return 'error';
    }
  }

  /** Переносит начало оценки к границе между группами, включая пустые диапазоны. */
  moveRatingBoundary(score: number, position: number): CommandResult {
    const collection = this.collection;
    const view = this.view;
    if (view.status !== 'complete' || collection.ratingTransition || !validRating(score) || score === 10) return 'none';

    const groups = view.orderedGroups;
    const threshold = (score + 1) as RatingThreshold;
    this.editor.error = null;
    try {
      const existing = scaleToCutoffs(groups, collection.ratings);
      if (existing?.[threshold] === position) return 'none';
      const cutoffs = existing ?? fixedRatingCutoffs(groups, score);
      return this.applyRatings(moveRatingCutoff(groups, cutoffs, threshold, position), 'manual');
    } catch (error) {
      this.editor.error = userMessage(error, () => i18n.result.boundaryFailed);
      return 'error';
    }
  }

  /** Переназначает оценки тайтлов из предупреждения, сохраняя остальные баллы. */
  reevaluateRatings(): CommandResult {
    const collection = this.collection;
    const view = this.view;
    const transition = collection.ratingTransition;
    if (!transition || view.status !== 'complete') return 'none';

    const { conflict, affectedIds } = reconcileRatings(view.orderedGroups, collection.ratings, transition);
    if (!conflict) return 'none';
    return this.settleRatings({ scores: transition.scores, changedIds: affectedIds }) ? 'data' : 'none';
  }

  /** Применяет шкалу по стабильным опорам и задаёт способ её отображения. */
  private applyRatings(cutoffs: RatingCutoffs, method: RatingEditor['method']): CommandResult {
    this.collection.ratings = scaleFromCutoffs(this.view.orderedGroups, cutoffs);
    this.editor.method = method;
    return 'data';
  }

  /** Завершает перенос оценок после сортировки, после назначения новых оценок. */
  settleRatings(transition = this.collection.ratingTransition): boolean {
    const view = this.view;
    if (!transition || view.status !== 'complete') return false;
    const resolved = reconcileRatings(view.orderedGroups, this.collection.ratings, transition);
    if (resolved.conflict) return false;
    this.collection.ratings = resolved.scale;
    delete this.collection.ratingTransition;
    if (resolved.usedDefaultPreset) {
      this.editor.method = RATING_DEFAULTS.preset;
      this.editor.center = RATING_DEFAULTS.center;
    }
    return true;
  }

}

/** Принимает только целые оценки шкалы 1–10. */
function validRating(value: number): value is Score {
  return Number.isInteger(value) && value >= 1 && value <= 10;
}

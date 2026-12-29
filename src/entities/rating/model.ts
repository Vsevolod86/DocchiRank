import type { Score } from '../work/list-entry';
import type { WorkId } from '../work/model';

/** Разделитель с соседними произведениями и оценкой интервала ниже него. */
export interface RatingBoundary {
    aboveId: WorkId | null;
    belowId: WorkId | null;
    scoreBelow: Score;
}

/** Девять разделителей полной шкалы; null означает, что оценки ещё не назначены. */
export interface RatingScale {
    topScore: 10 | null;
    boundaries: RatingBoundary[];
}

/** Оценки до изменения порядка и произведения, которым заново определяется интервал. */
export interface RatingTransition {
    scores: Record<WorkId, Score>;
    changedIds: WorkId[];
}

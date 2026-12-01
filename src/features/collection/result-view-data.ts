import { appliedRatingSetIds } from '../../entities/collection/comparison';
import type { Collection, Score } from '../../entities/collection/model';
import { ratingAssignments, reconcileRatings } from '../../entities/collection/ratings';
import type { ReconciledRatings } from '../../entities/collection/ratings';
import type { EngineView } from '../../entities/sorting/session';

/** Изменение до трёх баллов или первая оценка тайтла. */
export type RatingChange = -2 | -1 | 0 | 1 | 2 | 'new';

/** Общий результат расчёта оценок для таблицы и боковой панели. */
export interface ResultViewData {
    groups: string[][];
    complete: boolean;
    editable: boolean;
    grades: Record<string, Score>;
    changes: ReadonlyMap<string, RatingChange>;
    exportGrades: ReadonlyMap<string, Score>;
    transition: ReconciledRatings | null;
}

/** Вычисляет оценки по текущему порядку или подставляет прежние оценки на время сравнения. */
export function resultViewData(collection: Collection, sorting: EngineView | null): ResultViewData {
    const groups = sorting?.orderedGroups ?? collection.orderedIds.map(id => [id]);
    const complete = sorting?.status === 'complete';
    const transition = complete && collection.ratingTransition
        ? reconcileRatings(groups, collection.ratings, collection.ratingTransition) : null;
    const editable = complete && !collection.ratingTransition;
    const grades = transition?.assignments
        ?? (editable ? ratingAssignments(groups, collection.ratings) : collection.ratingTransition?.scores ?? {});
    const exportIds = new Set(complete && !transition?.conflict && collection.profile.source !== 'demo'
        ? appliedRatingSetIds(collection) : []);
    const exportGrades = new Map(Object.entries(grades).filter(([id]) => exportIds.has(id)));
    return { groups, complete, editable, grades, transition, exportGrades, changes: ratingChanges(collection, groups, grades) };
}

/** Проверяет наличие итоговых баллов после распределения всех тайтлов. */
export function canExportShikimori(collection: Collection, data: ResultViewData): boolean {
    return collection.profile.source !== 'demo' && data.complete && !data.transition?.conflict
        && data.exportGrades.size > 0;
}

/** Сопоставляет новые и исходные оценки только для тайтлов в текущем результате. */
function ratingChanges(collection: Collection, groups: string[][], grades: Record<string, Score>): ReadonlyMap<string, RatingChange> {
    const placed = new Set(groups.flat());
    const changes = new Map<string, RatingChange>();
    for (const { animeId, originalScore } of collection.entries) {
        const grade = grades[animeId];
        if (grade === undefined || !placed.has(animeId)) continue;
        const change = originalScore === null ? 'new' : Math.max(-2, Math.min(2, grade - originalScore)) as RatingChange;
        changes.set(animeId, change);
    }
    return changes;
}

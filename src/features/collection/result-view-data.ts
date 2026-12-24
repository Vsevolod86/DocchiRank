import type { Collection, Score, Work, WorkTagKind } from '../../entities/collection/model';
import { workTags } from '../../entities/collection/genres';
import { ratingAssignments, reconcileRatings } from '../../entities/collection/ratings';
import type { ReconciledRatings } from '../../entities/collection/ratings';
import type { EngineView } from '../../entities/sorting/session';

/** Категория диаграммы с объединёнными изменениями от двух баллов. */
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
        ? collection.ratingSetIds : []);
    const exportGrades = new Map(Object.entries(grades).filter(([id]) => exportIds.has(id)));
    return { groups, complete, editable, grades, transition, exportGrades, changes: ratingChanges(collection, groups, grades) };
}

/** Проверяет наличие итоговых баллов после распределения всех тайтлов. */
export function canExportShikimori(collection: Collection, data: ResultViewData): boolean {
    return collection.profile.source !== 'demo' && data.complete && !data.transition?.conflict
        && data.exportGrades.size > 0;
}

/** Пара оценок одного тайтла для сравнения на одинаковой выборке. */
interface ScorePair {
    work: Work;
    before: Score;
    after: Score;
    delta: number;
}

/** Собирает точные изменения в порядке итоговых мест, включая неизменившиеся оценки. */
export function scorePairs(collection: Collection, data: ResultViewData): ScorePair[] {
    const works = new Map(collection.works.map(work => [work.id, work]));
    const scores = new Map(collection.entries.map(entry => [entry.workId, entry.originalScore]));
    return data.groups.flat().flatMap(id => {
        const before = scores.get(id);
        const after = data.grades[id];
        if (!before || !after) return [];
        return [{ work: works.get(id)!, before, after, delta: after - before }];
    });
}

/** Определяет оба места по скорректированным средним до отбора новой пятёрки. */
export function topRatedTags(pairs: readonly ScorePair[], kind: WorkTagKind) {
    if (!pairs.length) return [];
    const weight = 5;
    const totals = new Map<string, { name: string; count: number; before: number; after: number }>();
    let beforeSum = 0;
    let afterSum = 0;
    for (const { work, before, after } of pairs) {
        beforeSum += before;
        afterSum += after;
        for (const tag of workTags(work, kind)) {
            const group = totals.get(tag.id) ?? { name: tag.name, count: 0, before: 0, after: 0 };
            group.count++;
            group.before += before;
            group.after += after;
            totals.set(tag.id, group);
        }
    }
    const groups = [...totals.values()].map(({ name, count, before, after }) => ({
        name, count,
        before: (before + weight * beforeSum / pairs.length) / (count + weight),
        after: (after + weight * afterSum / pairs.length) / (count + weight),
    }));

    /** При равных баллах отдаёт приоритет большей выборке, затем названию. */
    function rankedBy(key: 'before' | 'after') {
        return [...groups].sort((a, b) => b[key] - a[key] || b.count - a.count || a.name.localeCompare(b.name, 'ru'));
    }

    const previous = new Map(rankedBy('before').map((group, index) => [group, index + 1]));
    return rankedBy('after').slice(0, 5).map((group, index) => ({
        name: group.name, count: group.count, before: previous.get(group)!, after: index + 1,
    }));
}

/** Сопоставляет новые и исходные оценки только для тайтлов в текущем результате. */
function ratingChanges(collection: Collection, groups: string[][], grades: Record<string, Score>): ReadonlyMap<string, RatingChange> {
    const placed = new Set(groups.flat());
    const changes = new Map<string, RatingChange>();
    for (const { workId, originalScore } of collection.entries) {
        const grade = grades[workId];
        if (grade === undefined || !placed.has(workId)) continue;
        const change = originalScore === null ? 'new' : Math.max(-2, Math.min(2, grade - originalScore)) as RatingChange;
        changes.set(workId, change);
    }
    return changes;
}

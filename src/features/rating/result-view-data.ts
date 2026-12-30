import { locale } from '../../shared/i18n/i18n';
import type { WorkIndex } from '../../entities/work/work-index';
import type { Collection } from '../../entities/collection/model';
import type { Score } from '../../entities/work/list-entry';
import type { Work, WorkTag, WorkTagKind } from '../../entities/work/model';
import { smoothedTagScore } from '../../entities/classification/tag-score';
import { preferredTag, tagName, workTags } from '../../entities/work/tags';
import { ratingAssignments, reconcileRatings } from '../../entities/rating/ratings';
import type { ReconciledRatings } from '../../entities/rating/ratings';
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
export function scorePairs({ worksById, entriesByWorkId }: WorkIndex, data: ResultViewData): ScorePair[] {
    return data.groups.flat().flatMap(id => {
        const before = entriesByWorkId.get(id)?.originalScore;
        const after = data.grades[id];
        if (!before || !after) return [];
        return [{ work: worksById.get(id)!, before, after, delta: after - before }];
    });
}

/** Определяет прежнее и новое места всех жанров или тем по скорректированным средним. */
export function topRatedTags(pairs: readonly ScorePair[], kind: WorkTagKind) {
    if (!pairs.length) return [];
    const totals = new Map<string, { tag: WorkTag; count: number; before: number; after: number }>();
    let beforeSum = 0;
    let afterSum = 0;
    for (const { work, before, after } of pairs) {
        beforeSum += before;
        afterSum += after;
        for (const tag of workTags(work, kind)) {
            const group = totals.get(tag.id) ?? { tag, count: 0, before: 0, after: 0 };
            group.tag = preferredTag(group.tag, tag);
            group.count++;
            group.before += before;
            group.after += after;
            totals.set(tag.id, group);
        }
    }
    const groups = [...totals.values()].map(({ tag, count, before, after }) => ({
        name: tagName(tag), count,
        before: smoothedTagScore(before, count, beforeSum, pairs.length),
        after: smoothedTagScore(after, count, afterSum, pairs.length),
    }));

    /** При равных баллах отдаёт приоритет большей выборке, затем названию. */
    function rankedBy(key: 'before' | 'after') {
        return [...groups].sort((a, b) => b[key] - a[key] || b.count - a.count || a.name.localeCompare(b.name, locale));
    }

    const previous = new Map(rankedBy('before').map((group, index) => [group, index + 1]));
    return rankedBy('after').map((group, index) => ({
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

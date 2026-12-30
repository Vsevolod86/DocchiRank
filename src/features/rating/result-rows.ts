import type { Score } from '../../entities/work/list-entry';
import { RATING_THRESHOLDS } from '../../entities/rating/ratings';
import { compareReleaseDates } from '../../entities/work/metadata';
import type { WorksById } from '../../entities/work/work-index';
import type { ResultViewData } from './result-view-data';

interface ResultRank {
    ids: string[];
    rank: number;
    position: number;
    score: Score | null;
}

interface ResultSection { score: Score | null; ranks: ResultRank[] }

/** Позиции границ считаются по тайтлам, место — по группам равных. */
export function resultRows(works: WorksById, { groups, grades, editable }: Pick<ResultViewData, 'groups' | 'grades' | 'editable'>) {
    let position = 0;
    const ranks = groups.map((ids, index) => {
        const ordered = ids.length > 1 ? [...ids].sort((left, right) => compareReleaseDates(works.get(left)!, works.get(right)!)) : ids;
        const row = { ids: ordered, rank: index + 1, position, score: grades[ids[0]!] ?? null };
        position += ids.length;
        return row;
    });
    let boundary = 0;
    return resultSections(ranks, editable).map(section => {
        const start = boundary;
        for (const rank of section.ranks) boundary += rank.ids.length;
        return { ...section, boundary: start };
    });
}

/** Добавляет пустые оценки на завершённом рейтинге и сохраняет порядок промежуточных строк. */
function resultSections(ranks: ResultRank[], editable: boolean): ResultSection[] {
    const sections: ResultSection[] = editable ? [...RATING_THRESHOLDS, 1 as const].map(score => ({ score, ranks: [] })) : [];
    for (const rank of ranks) {
        const section = editable ? sections.find(item => item.score === rank.score) : sections.at(-1);
        if (section?.score === rank.score) section.ranks.push(rank);
        else sections.push({ score: rank.score, ranks: [rank] });
    }
    return sections;
}

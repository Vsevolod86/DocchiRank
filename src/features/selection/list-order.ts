import { i18n } from '../../shared/i18n/i18n';
import { compareWorkTitles } from '../../entities/work/metadata';
import { LIST_STATUSES, type ListEntry } from '../../entities/work/list-entry';
import type { WorksById } from '../../entities/work/work-index';

export const LIST_SORTS = [
  { key: 'my-score', get label() { return i18n.animeCard.myScore; } },
  { key: 'community-score', get label() { return i18n.selection.shikimoriScore; } },
  { key: 'alphabet', get label() { return i18n.selection.alphabetical; } },
  { key: 'status', get label() { return i18n.animeCard.status; } },
] as const;

/** Порядок карточек, независимый от установленного порядка попарного сравнения. */
export interface ListSort {
  key: typeof LIST_SORTS[number]['key'];
  reversed: boolean;
}

/** Сортирует копию записей; пустые оценки всегда в конце, равные ключи — по алфавиту. */
export function sortEntries(works: WorksById, entries: readonly ListEntry[], sort: ListSort): ListEntry[] {
  const direction = sort.reversed ? -1 : 1;
  return [...entries].sort((left, right) => {
    const leftWork = works.get(left.workId)!;
    const rightWork = works.get(right.workId)!;
    const byName = compareWorkTitles(leftWork, rightWork);
    if (sort.key === 'alphabet') return byName * direction;
    if (sort.key === 'status') {
      if (left.status === null || right.status === null) {
        return left.status === right.status ? byName : left.status === null ? 1 : -1;
      }
      return (LIST_STATUSES.indexOf(left.status) - LIST_STATUSES.indexOf(right.status)) * direction || byName;
    }
    const leftScore = sort.key === 'my-score' ? left.originalScore : leftWork.communityScore;
    const rightScore = sort.key === 'my-score' ? right.originalScore : rightWork.communityScore;
    if (leftScore === null || rightScore === null) {
      return leftScore === rightScore ? byName : leftScore === null ? 1 : -1;
    }
    return (rightScore - leftScore) * direction || byName;
  });
}

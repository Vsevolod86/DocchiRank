import { compareWorkTitles } from '../../entities/collection/anime-metadata';
import { LIST_STATUSES } from '../../entities/collection/model';
import type { ListEntry } from '../../entities/collection/model';
import type { WorksById } from '../../entities/work/work-index';

export const LIST_SORTS = [
  { key: 'my-score', label: 'Моя оценка' },
  { key: 'community-score', label: 'Оценка Shikimori' },
  { key: 'alphabet', label: 'Алфавит' },
  { key: 'status', label: 'Статус' },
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

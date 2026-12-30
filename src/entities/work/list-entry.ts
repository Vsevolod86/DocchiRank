import type { WorkId } from './model';

export type Score = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export const LIST_STATUSES = ['planned', 'watching', 'rewatching', 'completed', 'on_hold', 'dropped'] as const;
export type ListStatus = typeof LIST_STATUSES[number];

/** Запись исходного списка. Статус и личная оценка могут отсутствовать. */
export interface ListEntry {
    id: string;
    workId: WorkId;
    status: ListStatus | null;
    originalScore: Score | null;
    originalRank?: number;
    importedAt: string;
}

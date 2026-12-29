import type { ListEntry, SourceSnapshot, Work, WorkId } from '../collection/model';

export type WorksById = ReadonlyMap<WorkId, Work>;

export interface WorkIndex {
  worksById: WorksById;
  entriesByWorkId: ReadonlyMap<WorkId, ListEntry>;
}

export function indexWorks(works: readonly Work[]): WorksById {
  return new Map(works.map(work => [work.id, work]));
}

/** Действует только на время подготовки экрана. ID разных каталогов могут совпадать. */
export function createWorkIndex({ works, entries }: Pick<SourceSnapshot, 'works' | 'entries'>): WorkIndex {
  return {
    worksById: indexWorks(works),
    entriesByWorkId: new Map(entries.map(entry => [entry.workId, entry])),
  };
}

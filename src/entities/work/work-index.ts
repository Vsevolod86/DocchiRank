import type { ListEntry } from './list-entry';
import type { Work, WorkId } from './model';

export type WorksById = ReadonlyMap<WorkId, Work>;

export interface WorkIndex {
  worksById: WorksById;
  entriesByWorkId: ReadonlyMap<WorkId, ListEntry>;
}

export function indexWorks(works: readonly Work[]): WorksById {
  return new Map(works.map(work => [work.id, work]));
}

/** Действует только на время подготовки экрана. ID разных каталогов могут совпадать. */
export function createWorkIndex({ works, entries }: { works: readonly Work[]; entries: readonly ListEntry[] }): WorkIndex {
  return {
    worksById: indexWorks(works),
    entriesByWorkId: new Map(entries.map(entry => [entry.workId, entry])),
  };
}

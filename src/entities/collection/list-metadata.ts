import { mergeWorkMetadata } from '../work/metadata';
import type { Work } from '../work/model';
import { indexWorks } from '../work/work-index';
import type { SourceSnapshot } from './list';

/** Дополняет список по ID, сохраняя названия, статусы и личные оценки из файла. */
export function mergeListMetadata(source: SourceSnapshot, metadata: readonly Work[]): SourceSnapshot {
  const byId = indexWorks(metadata);
  const replaceTitle = source.profile.source === 'saved-selection';
  const result = structuredClone(source);
  result.works = result.works.map(work => {
    const details = byId.get(work.id);
    return details ? mergeWorkMetadata(work, details, replaceTitle) : work;
  });
  return result;
}

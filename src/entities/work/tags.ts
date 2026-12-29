import type { Work, WorkTag, WorkTagKind } from './model';

const alphabet = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
type TaggedWork = Pick<Work, 'genres' | 'themes'>;

/** Собирает теги одной категории и сортирует по числу тайтлов и названию. */
export function tagOptions(works: readonly TaggedWork[], kind: WorkTagKind): (WorkTag & { count: number })[] {
  const tags = new Map<string, WorkTag & { count: number }>();
  for (const work of works) {
    for (const tag of workTags(work, kind)) {
      const current = tags.get(tag.id);
      if (current) current.count++;
      else tags.set(tag.id, { ...tag, count: 1 });
    }
  }
  return [...tags.values()].sort((a, b) => b.count - a.count || alphabet.compare(a.name, b.name));
}

/** Возвращает теги одной категории, если метаданные уже загружены. */
export function workTags(work: TaggedWork | undefined, kind: WorkTagKind): readonly WorkTag[] {
  return work?.[`${kind}s`] ?? [];
}

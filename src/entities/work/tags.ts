import { locale } from '../../shared/i18n/i18n';
import type { Work, WorkTag, WorkTagKind } from './model';

export function tagName(tag: WorkTag): string {
  return locale === 'ru' ? tag.russian?.trim() || tag.name : tag.name;
}

/** В частично обновлённом списке старые записи содержат только одно название. */
export function preferredTag(current: WorkTag, next: WorkTag): WorkTag {
  if (current.russian?.trim() && !next.russian?.trim()) return current;
  return current.russian !== undefined && next.russian === undefined ? current : next;
}

type TaggedWork = Pick<Work, 'genres' | 'themes'>;

/** Собирает теги одной категории и сортирует по числу тайтлов и названию. */
export function tagOptions(works: readonly TaggedWork[], kind: WorkTagKind): (WorkTag & { count: number })[] {
  const tags = new Map<string, WorkTag & { count: number }>();
  for (const work of works) {
    for (const tag of workTags(work, kind)) {
      const current = tags.get(tag.id);
      if (current) {
        if (preferredTag(current, tag) === tag) Object.assign(current, tag);
        current.count++;
      }
      else tags.set(tag.id, { ...tag, count: 1 });
    }
  }
  const alphabet = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  return [...tags.values()].sort((a, b) => b.count - a.count || alphabet.compare(tagName(a), tagName(b)));
}

/** Возвращает теги одной категории, если метаданные уже загружены. */
export function workTags(work: TaggedWork | undefined, kind: WorkTagKind): readonly WorkTag[] {
  return work?.[`${kind}s`] ?? [];
}

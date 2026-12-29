import { validateSourceSnapshot } from './collection';
import type { Collection } from './model';
import type { SourceSnapshot } from './list';

/** Обновляет профиль и исходный список, сохраняя пользовательское имя коллекции и её прогресс. */
export function mergeImportedList(existing: Collection, incoming: SourceSnapshot): Collection {
  if (existing.profile.source !== incoming.profile.source || existing.profile.id !== incoming.profile.id) {
    throw new Error('Нельзя объединить списки разных профилей.');
  }
  if (existing.media !== incoming.media) throw new Error('Нельзя объединить списки из разных каталогов Shikimori.');
  validateSourceSnapshot(incoming);
  const result = structuredClone(existing);
  const works = new Map(result.works.map(anime => [anime.id, anime]));
  const entries = new Map(result.entries.map(entry => [entry.workId, entry]));
  for (const anime of incoming.works) works.set(anime.id, structuredClone(anime));
  for (const entry of incoming.entries) entries.set(entry.workId, structuredClone(entry));
  result.profile = structuredClone(incoming.profile);
  if (existing.name === existing.profile.nickname) result.name = incoming.profile.nickname;
  result.works = [...works.values()];
  result.entries = [...entries.values()];
  validateSourceSnapshot(result);
  return result;
}

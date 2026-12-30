import { LocalizedError, i18n } from '../../shared/i18n/i18n';
import { preferredTag } from '../work/tags';
import { validateSourceSnapshot } from './collection';
import type { Collection } from './model';
import type { SourceSnapshot } from './list';

/** Обновляет профиль и исходный список, сохраняя пользовательское имя коллекции и её прогресс. */
export function mergeImportedList(existing: Collection, incoming: SourceSnapshot): Collection {
  if (existing.profile.source !== incoming.profile.source || existing.profile.id !== incoming.profile.id) {
    throw new LocalizedError(() => i18n.errors.profileMismatch);
  }
  if (existing.media !== incoming.media) throw new LocalizedError(() => i18n.errors.catalogMismatch);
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
  for (const work of incoming.works) {
    const genre = work.genres?.find(tag => tag.id === result.genreRanking?.genre.id);
    const theme = work.themes?.find(tag => tag.id === result.themeRanking?.theme.id);
    if (result.genreRanking && genre) result.genreRanking.genre = { ...preferredTag(result.genreRanking.genre, genre) };
    if (result.themeRanking && theme) result.themeRanking.theme = { ...preferredTag(result.themeRanking.theme, theme) };
  }
  validateSourceSnapshot(result);
  return result;
}

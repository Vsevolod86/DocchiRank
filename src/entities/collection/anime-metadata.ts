import { title } from '../work/presentation';
import { indexWorks } from '../work/work-index';
import type { Work, SourceSnapshot } from './model';

const alphabet = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

/** Дополняет снимок публичными полями по ID, сохраняя названия, статусы и оценки из файла. */
export function mergeAnimeMetadata(source: SourceSnapshot, metadata: readonly Work[]): SourceSnapshot {
  const byId = indexWorks(metadata);
  const result = structuredClone(source);
  result.works = result.works.map(anime => {
    const details = byId.get(anime.id);
    return details ? {
      ...anime, name: source.profile.source === 'saved-selection' ? details.name : anime.name,
      russian: anime.russian ?? details.russian, coverUrl: details.coverUrl,
      communityScore: details.communityScore, kind: details.kind ?? anime.kind ?? null, url: details.url,
      ...(details.completedCount !== undefined ? { completedCount: details.completedCount } : {}),
      ...(details.franchise !== undefined ? { franchise: details.franchise } : {}),
      ...(details.releaseDate !== undefined ? { releaseDate: details.releaseDate } : {}),
      ...(details.genres !== undefined ? { genres: structuredClone(details.genres) } : {}),
      ...(details.themes !== undefined ? { themes: structuredClone(details.themes) } : {}),
    } : anime;
  });
  return result;
}

/** Сравнивает русские названия, используя оригинальные при отсутствии перевода. */
export function compareWorkTitles(left: Work, right: Work): number {
  return alphabet.compare(title(left), title(right));
}

/** Упорядочивает тайтлы по началу выпуска, а без даты и при равных датах — по названию. */
export function compareReleaseDates(left: Work, right: Work): number {
  if (left.releaseDate === right.releaseDate) return compareWorkTitles(left, right);
  if (!left.releaseDate) return 1;
  if (!right.releaseDate) return -1;
  return left.releaseDate < right.releaseDate ? -1 : 1;
}

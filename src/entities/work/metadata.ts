import { title } from './presentation';
import type { Work } from './model';

const alphabet = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

/** Обновляет публичные поля произведения, сохраняя пользовательский перевод. */
export function mergeWorkMetadata(work: Work, details: Work, replaceTitle: boolean): Work {
  return {
    ...work, name: replaceTitle ? details.name : work.name,
    russian: work.russian ?? details.russian, coverUrl: details.coverUrl,
    communityScore: details.communityScore, kind: details.kind ?? work.kind ?? null, url: details.url,
    ...(details.completedCount !== undefined ? { completedCount: details.completedCount } : {}),
    ...(details.franchise !== undefined ? { franchise: details.franchise } : {}),
    ...(details.releaseDate !== undefined ? { releaseDate: details.releaseDate } : {}),
    ...(details.genres !== undefined ? { genres: structuredClone(details.genres) } : {}),
    ...(details.themes !== undefined ? { themes: structuredClone(details.themes) } : {}),
  };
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

import { isWorkKind, type WorkTag } from '../entities/work/model';
import { LIST_STATUSES } from '../entities/work/list-entry';
import type { SourceSnapshot } from '../entities/collection/list';

/** Копирует текстовые поля снимка, оставляя только сетевые ссылки на изображения. */
export function cacheSnapshot(source: SourceSnapshot): SourceSnapshot {
  const { id, nickname, url, source: origin } = source.profile;
  return {
    media: source.media,
    profile: { id, nickname, url, source: origin },
    works: source.works.map(anime => ({
      id: anime.id, name: anime.name, russian: anime.russian, url: anime.url,
      communityScore: anime.communityScore, kind: anime.kind ?? null, coverUrl: httpUrl(anime.coverUrl) ? anime.coverUrl : null,
      ...(anime.completedCount !== undefined ? { completedCount: anime.completedCount } : {}),
      ...(anime.franchise !== undefined ? { franchise: anime.franchise } : {}),
      ...(anime.releaseDate !== undefined ? { releaseDate: anime.releaseDate } : {}),
      ...(anime.genres !== undefined ? { genres: anime.genres.map(({ id, name, russian }) => ({ id, name, ...(russian !== undefined && { russian }) })) } : {}),
      ...(anime.themes !== undefined ? { themes: anime.themes.map(({ id, name, russian }) => ({ id, name, ...(russian !== undefined && { russian }) })) } : {}),
    })),
    entries: source.entries.map(entry => ({
      id: entry.id, workId: entry.workId, status: entry.status,
      ...(entry.originalRank !== undefined ? { originalRank: entry.originalRank } : {}),
      originalScore: entry.originalScore, importedAt: entry.importedAt,
    })),
  };
}

/** Проверяет поля исходного списка перед восстановлением коллекции. */
export function validSnapshot(value: unknown): value is SourceSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { profile, works, entries, media } = value as SourceSnapshot;
  return (media === 'anime' || media === 'manga')
    && !!profile && typeof profile.id === 'string' && !!profile.id.trim()
    && typeof profile.nickname === 'string' && !!profile.nickname.trim()
    && ['shikimori', 'shikimori-json', 'saved-selection', 'demo'].includes(profile.source)
    && (profile.url === null || httpUrl(profile.url))
    && Array.isArray(works) && works.every(anime => anime && typeof anime.id === 'string' && /^[1-9]\d*$/.test(anime.id)
      && typeof anime.name === 'string' && !!anime.name.trim() && (anime.russian === null || typeof anime.russian === 'string')
      && httpUrl(anime.url) && (anime.coverUrl === null || httpUrl(anime.coverUrl))
      && (anime.kind === null || isWorkKind(anime.kind, media))
      && (anime.completedCount === undefined || Number.isSafeInteger(anime.completedCount) && anime.completedCount >= 0)
      && (anime.franchise === undefined || anime.franchise === null || typeof anime.franchise === 'string' && !!anime.franchise.trim())
      && (anime.releaseDate === undefined || typeof anime.releaseDate === 'string' && /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/.test(anime.releaseDate))
      && validWorkTags(anime.genres) && validWorkTags(anime.themes)
      && (anime.communityScore === null || typeof anime.communityScore === 'number' && Number.isFinite(anime.communityScore) && anime.communityScore >= 0 && anime.communityScore <= 10))
    && Array.isArray(entries) && entries.every(entry => entry && typeof entry.id === 'string' && !!entry.id.trim()
      && typeof entry.workId === 'string' && (entry.status === null || LIST_STATUSES.includes(entry.status))
      && (entry.originalRank === undefined || Number.isSafeInteger(entry.originalRank) && entry.originalRank > 0)
      && (entry.originalScore === null || Number.isInteger(entry.originalScore) && entry.originalScore >= 1 && entry.originalScore <= 10)
      && typeof entry.importedAt === 'string' && Number.isFinite(Date.parse(entry.importedAt)));
}

/** Проверяет уникальность жанров или тем, если каталог вернул их список. */
function validWorkTags(value: unknown): boolean {
  return value === undefined || Array.isArray(value) && [...value].every(validWorkTag)
    && new Set(value.map(tag => tag.id)).size === value.length;
}

/** Проверяет ссылку на тег и его название. */
export function validWorkTag(value: unknown): value is WorkTag {
  if (!value || typeof value !== 'object') return false;
  const { id, name, russian } = value as WorkTag;
  if (russian != null && typeof russian !== 'string') return false;
  return typeof id === 'string' && /^[1-9]\d*$/.test(id) && typeof name === 'string' && !!name.trim();
}

/** Принимает обычные HTTP(S)-ссылки и отклоняет встроенные или выполняемые URL. */
function httpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

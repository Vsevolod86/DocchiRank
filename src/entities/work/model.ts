import { i18n } from '../../shared/i18n/i18n';
export type WorkId = string;

export const LIST_KINDS = {
    anime: ['tv', 'movie', 'ona', 'ova', 'special', 'tv_special', 'music', 'pv', 'cm'],
    manga: ['manga', 'manhwa', 'manhua', 'one_shot', 'doujin', 'light_novel', 'novel'],
} as const;
export type ListMedia = keyof typeof LIST_KINDS;
export type WorkKind = typeof LIST_KINDS[ListMedia][number];

export const LIST_MEDIA_LABELS: Record<ListMedia, string> = { get anime() { return i18n.media.anime; }, get manga() { return i18n.media.mangaAndLightNovels; } };

/** Сверяет тип произведения с каталогом списка Shikimori. */
export function isWorkKind(value: unknown, media: ListMedia): value is WorkKind {
    return LIST_KINDS[media].some(kind => kind === value);
}

export type WorkTagKind = 'genre' | 'theme';

/** Жанр или тема из каталога Shikimori. */
export interface WorkTag {
    russian?: string | null;
    id: string;
    name: string;
}

/** Метаданные произведения с ID в пределах каталога Shikimori. */
export interface Work {
    id: WorkId;
    name: string;
    russian: string | null;
    coverUrl: string | null;
    communityScore: number | null;
    /** Число пользователей Shikimori со статусом completed. */
    completedCount?: number;
    kind?: WorkKind | null;
    genres?: WorkTag[];
    themes?: WorkTag[];
    /** Ключ серии в каталоге Shikimori; null означает отсутствие серии. */
    franchise?: string | null;
    /** Дата начала выпуска в формате YYYY, YYYY-MM или YYYY-MM-DD. */
    releaseDate?: string;
    url: string;
}

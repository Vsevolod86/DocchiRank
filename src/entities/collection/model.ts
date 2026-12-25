import type { SortingSession } from '../sorting/session';

export type WorkId = string;
export type Score = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export const LIST_STATUSES = ['planned', 'watching', 'rewatching', 'completed', 'on_hold', 'dropped'] as const;
export type ListStatus = typeof LIST_STATUSES[number];
export const LIST_KINDS = {
    anime: ['tv', 'movie', 'ona', 'ova', 'special', 'tv_special', 'music', 'pv', 'cm'],
    manga: ['manga', 'manhwa', 'manhua', 'one_shot', 'doujin', 'light_novel', 'novel'],
} as const;
export type ListMedia = keyof typeof LIST_KINDS;
export type WorkKind = typeof LIST_KINDS[ListMedia][number];

export const LIST_MEDIA_LABELS: Record<ListMedia, string> = { anime: 'Аниме', manga: 'Манга и ранобэ' };

/** Сверяет тип произведения с каталогом списка Shikimori. */
export function isWorkKind(value: unknown, media: ListMedia): value is WorkKind {
    return LIST_KINDS[media].some(kind => kind === value);
}

/** Источник списка: профиль, JSON-выгрузка, восстановленная демонстрация или демоданные. */
export interface Profile {
    id: string;
    nickname: string;
    url: string | null;
    source: 'shikimori' | 'shikimori-json' | 'saved-selection' | 'demo';
}

export type WorkTagKind = 'genre' | 'theme';

/** Жанр или тема из каталога Shikimori. */
export interface WorkTag {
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

/** Запись исходного списка. Статус и личная оценка могут отсутствовать. */
export interface ListEntry {
    id: string;
    workId: WorkId;
    status: ListStatus | null;
    originalScore: Score | null;
    originalRank?: number;
    importedAt: string;
}

/** Снимок одного исходного списка до выбора произведений для коллекции. */
export interface SourceSnapshot {
    media: ListMedia;
    profile: Profile;
    works: Work[];
    entries: ListEntry[];
}

/** Ссылка на коллекцию для быстрого продолжения. */
export interface SavedSelection {
    collectionId: string;
}

/** Разделитель с соседними произведениями и оценкой интервала ниже него. */
export interface RatingBoundary {
    aboveId: WorkId | null;
    belowId: WorkId | null;
    scoreBelow: Score;
}

/** Девять разделителей полной шкалы; null означает, что оценки ещё не назначены. */
export interface RatingScale {
    topScore: 10 | null;
    boundaries: RatingBoundary[];
}

/** Оценки до изменения порядка и произведения, которым заново определяется интервал. */
export interface RatingTransition {
    scores: Record<WorkId, Score>;
    changedIds: WorkId[];
}

/** Независимая коллекция одного профиля с выборкой, порядком и состоянием сортировки. */
export interface Collection extends SourceSnapshot {
    id: string;
    name: string;
    selectedIds: WorkId[];
    orderedIds: WorkId[];
    session: SortingSession | null;
    /** Отметки при последнем применении набора к сессии. */
    comparisonSelection: { ids: WorkId[]; scenario: 'new' | 'review' } | null;
    /** Набор, по которому назначены экспортируемые оценки. */
    ratingSetIds: WorkId[];
    /** Связывает отдельный рейтинг жанра или темы с общей коллекцией. */
    genreRanking?: { sourceCollectionId: string; genre: WorkTag };
    themeRanking?: { sourceCollectionId: string; theme: WorkTag };
    archivedSessions?: SortingSession[];
    ratings: RatingScale;
    ratingTransition?: RatingTransition;
}

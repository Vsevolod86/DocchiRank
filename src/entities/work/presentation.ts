import type { ListMedia, Work } from './model';
import type { ListStatus, Score } from './list-entry';

export const WORK_DISPLAY_FIELDS = [
    ['russianTitle', 'Название (RU)'], ['originalTitle', 'Название (ориг.)'],
    ['status', 'Статус'], ['userScore', 'Моя оценка'],
    ['communityScore', 'Оценка сообщества'], ['shikimoriLink', 'Ссылка на Shikimori'],
] as const;

type WorkDisplayField = typeof WORK_DISPLAY_FIELDS[number][0];
export type WorkDisplayFields = Record<WorkDisplayField, boolean>;

export function isWorkDisplayField(value: string): value is WorkDisplayField {
    return WORK_DISPLAY_FIELDS.some(([key]) => key === value);
}

const ANIME_STATUS_LABELS: Record<ListStatus, string> = {
    planned: 'Запланировано', watching: 'Смотрю', rewatching: 'Пересматриваю',
    completed: 'Просмотрено', on_hold: 'Отложено', dropped: 'Брошено',
};

const MANGA_STATUS_LABELS: Record<ListStatus, string> = {
    ...ANIME_STATUS_LABELS, watching: 'Читаю', rewatching: 'Перечитываю', completed: 'Прочитано',
};

/** Возвращает подписи статусов просмотра или чтения. */
export function statusLabels(media: ListMedia): Readonly<Record<ListStatus, string>> {
    return media === 'manga' ? MANGA_STATUS_LABELS : ANIME_STATUS_LABELS;
}

export function statusText(media: ListMedia, status: ListStatus | null, fallback = 'Статус неизвестен'): string {
    return status === null ? fallback : statusLabels(media)[status];
}

export function title(work: Work): string {
    return work.russian || work.name;
}

export function titleById(works: ReadonlyMap<string, Work>, id: string | null): string {
    const work = id && works.get(id);
    return work ? title(work) : id ? `Тайтл #${id}` : '—';
}

/** Если перевода нет, даже в режиме «только RU» оставляем исходное название. */
export function displayTitles(work: Work, fields: Pick<WorkDisplayFields, 'russianTitle' | 'originalTitle'>) {
    const translated = fields.russianTitle && !!work.russian;
    const primary = fields.russianTitle ? title(work) : fields.originalTitle ? work.name : null;
    const secondary = fields.originalTitle && work.name !== primary ? work.name : null;
    return { primary, secondary, translated };
}

export function scoreText(score: number | null): string {
    return score === null ? '—' : String(score);
}

/** Отображает отсутствие исходной оценки отдельно от числовых оценок. */
export function scoreLabel(score: Score | null): string {
    return score === null ? 'Без оценки' : `${score} / 10`;
}

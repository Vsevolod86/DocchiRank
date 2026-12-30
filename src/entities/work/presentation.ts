import { i18n, format, formatNumber } from '../../shared/i18n/i18n';
import type { ListMedia, Work } from './model';
import type { ListStatus, Score } from './list-entry';

export const WORK_DISPLAY_FIELDS = () => [
    ['russianTitle', i18n.animeCard.russianTitle], ['originalTitle', i18n.animeCard.originalTitle],
    ['status', i18n.animeCard.status], ['userScore', i18n.animeCard.myScore],
    ['communityScore', i18n.animeCard.communityScore], ['shikimoriLink', i18n.animeCard.shikimoriLink],
] as const;

type WorkDisplayField = ReturnType<typeof WORK_DISPLAY_FIELDS>[number][0];
export type WorkDisplayFields = Record<WorkDisplayField, boolean>;

export function isWorkDisplayField(value: string): value is WorkDisplayField {
    return WORK_DISPLAY_FIELDS().some(([key]) => key === value);
}

const ANIME_STATUS_LABELS: Record<ListStatus, string> = {
    get planned() { return i18n.animeCard.planned; }, get watching() { return i18n.animeCard.watching; }, get rewatching() { return i18n.animeCard.rewatching; },
    get completed() { return i18n.animeCard.watched; }, get on_hold() { return i18n.animeCard.onHold; }, get dropped() { return i18n.animeCard.dropped; },
};

const MANGA_STATUS_LABELS: Record<ListStatus, string> = {
    get planned() { return ANIME_STATUS_LABELS.planned; }, get dropped() { return ANIME_STATUS_LABELS.dropped; }, get on_hold() { return ANIME_STATUS_LABELS.on_hold; }, get watching() { return i18n.animeCard.reading; }, get rewatching() { return i18n.animeCard.rereading; }, get completed() { return i18n.animeCard.read; },
};

/** Возвращает подписи статусов просмотра или чтения. */
export function statusLabels(media: ListMedia): Readonly<Record<ListStatus, string>> {
    return media === 'manga' ? MANGA_STATUS_LABELS : ANIME_STATUS_LABELS;
}

export function statusText(media: ListMedia, status: ListStatus | null, fallback = i18n.animeCard.unknownStatus): string {
    return status === null ? fallback : statusLabels(media)[status];
}

export function title(work: Work): string {
    return work.russian || work.name;
}

export function titleById(works: ReadonlyMap<string, Work>, id: string | null): string {
    const work = id && works.get(id);
    return work ? title(work) : id ? format(i18n.animeCard.title, { id }) : '—';
}

/** Если перевода нет, даже в режиме «только RU» оставляем исходное название. */
export function displayTitles(work: Work, fields: Pick<WorkDisplayFields, 'russianTitle' | 'originalTitle'>) {
    const translated = fields.russianTitle && !!work.russian;
    const primary = fields.russianTitle ? title(work) : fields.originalTitle ? work.name : null;
    const secondary = fields.originalTitle && work.name !== primary ? work.name : null;
    return { primary, secondary, translated };
}

export function scoreText(score: number | null): string {
    return score === null ? '—' : formatNumber(score);
}

/** Отображает отсутствие исходной оценки отдельно от числовых оценок. */
export function scoreLabel(score: Score | null): string {
    return score === null ? i18n.animeCard.unrated : `${score} / 10`;
}

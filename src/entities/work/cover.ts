import { i18n, format } from '../../shared/i18n/i18n';
import type { Work } from './model';
import { escapeHtml } from '../../shared/lib/escape-html';
import { title } from './presentation';

export const COVER_PLACEHOLDER = () => `<div class="cover-placeholder" role="img" aria-label="${i18n.animeCard.noCover}">${i18n.animeCard.noCover}</div>`;

/** Для незагруженного изображения и произведения без обложки используем одну заглушку. */
export function cover(work: Work | undefined): string {
    return work?.coverUrl ? `<img src="${escapeHtml(work.coverUrl)}" alt="${format(i18n.animeCard.cover, { title: escapeHtml(title(work)) })}" loading="lazy" referrerpolicy="no-referrer" draggable="false">`
        : COVER_PLACEHOLDER();
}

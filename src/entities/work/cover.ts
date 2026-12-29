import type { Work } from '../collection/model';
import { escapeHtml } from '../../shared/lib/escape-html';
import { title } from './presentation';

export const COVER_PLACEHOLDER = '<div class="cover-placeholder" role="img" aria-label="Нет обложки">Нет обложки</div>';

/** Для незагруженного изображения и произведения без обложки используем одну заглушку. */
export function cover(work: Work | undefined): string {
    return work?.coverUrl ? `<img src="${escapeHtml(work.coverUrl)}" alt="Обложка: ${escapeHtml(title(work))}" loading="lazy" referrerpolicy="no-referrer" draggable="false">`
        : COVER_PLACEHOLDER;
}

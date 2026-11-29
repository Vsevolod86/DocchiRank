import { cover, title } from '../entities/anime/anime-card';
import type { AnimeDisplayFields } from '../entities/anime/anime-card';
import type { ListEntry, ListStatus, Work } from '../entities/collection/model';
import { escapeHtml } from '../shared/lib/escape-html';

/** Оформляет общие столбцы обложки, названий, статуса и исходных оценок. */
export function workTableCells(work: Work, entry: ListEntry, fields: Readonly<AnimeDisplayFields>,
  statuses: Readonly<Record<ListStatus, string>>): string {
  const hasRussian = fields.russianTitle && Boolean(work.russian);
  const primary = hasRussian ? escapeHtml(title(work)) : fields.originalTitle || fields.russianTitle ? escapeHtml(work.name) : null;
  const heading = primary === null ? '' : fields.shikimoriLink
    ? `<a href="${escapeHtml(work.url)}" target="_blank" rel="noopener noreferrer">${primary}</a>` : `<span>${primary}</span>`;
  return `<td class="result-cover">${cover(work)}</td>
    ${fields.russianTitle || fields.originalTitle || fields.status ? `<td class="result-names">
      ${primary === null ? '' : `<span class="result-primary-title" data-card-field="${hasRussian ? 'russianTitle' : 'originalTitle'}" ${hasRussian ? '' : 'lang="en"'}>${heading}</span>`}
      ${hasRussian && fields.originalTitle && work.name !== work.russian ? `<span class="result-secondary-title" lang="en" data-card-field="originalTitle">${escapeHtml(work.name)}</span>` : ''}
      ${fields.status ? `<small data-card-field="status">${entry.status ? statuses[entry.status] : 'Статус неизвестен'}</small>` : ''}</td>` : ''}
    ${fields.communityScore ? `<td class="result-numeric" data-card-field="communityScore">${work.communityScore ?? '—'}</td>` : ''}
    ${fields.userScore ? `<td class="result-numeric" data-card-field="userScore">${entry.originalScore ?? '—'}</td>` : ''}`;
}

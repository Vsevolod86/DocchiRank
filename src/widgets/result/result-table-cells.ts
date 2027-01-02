import { cover } from '../../entities/work/cover';
import { displayTitles, scoreText, statusText, type WorkDisplayFields } from '../../entities/work/presentation';
import type { ListEntry } from '../../entities/work/list-entry';
import type { ListMedia, Work } from '../../entities/work/model';
import { escapeHtml } from '../../shared/lib/escape-html';

/** Ячейки результата со ссылкой в заголовке и отдельным столбцом старой оценки. */
export function resultTableCells(work: Work, entry: ListEntry, fields: Readonly<WorkDisplayFields>, media: ListMedia): string {
  const { primary, secondary, translated } = displayTitles(work, fields);
  const heading = primary === null ? '' : fields.shikimoriLink
    ? `<a href="${escapeHtml(work.url)}" target="_blank" rel="noopener noreferrer"><span>${escapeHtml(primary)}</span></a>` : `<span>${escapeHtml(primary)}</span>`;
  return `<td class="result-cover">${cover(work)}</td>
    ${fields.russianTitle || fields.originalTitle || fields.status ? `<td class="result-names">
      ${primary === null ? '' : `<span class="result-primary-title" data-card-field="${translated ? 'russianTitle' : 'originalTitle'}" ${translated ? 'lang="ru"' : 'lang="und"'}>${heading}</span>`}
      ${secondary ? `<span class="result-secondary-title" lang="und" data-card-field="originalTitle">${escapeHtml(secondary)}</span>` : ''}
      ${fields.status ? `<small data-card-field="status">${statusText(media, entry.status)}</small>` : ''}</td>` : ''}
    ${fields.userScore ? `<td class="result-numeric" data-card-field="userScore">${scoreText(entry.originalScore)}</td>` : ''}`;
}

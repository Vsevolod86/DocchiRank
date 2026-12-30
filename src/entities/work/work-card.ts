import { i18n, format } from '../../shared/i18n/i18n';
import type { ListEntry } from './list-entry';
import type { ListMedia, Work } from './model';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderCard } from '../../shared/ui/card';
import type { ElementAttributes } from '../../shared/ui/attributes';
import { cover } from './cover';
import { displayTitles, scoreLabel, scoreText, statusText, title, type WorkDisplayFields } from './presentation';

/** Даёт ссылке собственную область нажатия, не смешивая её с выбором тайтла. */
export function cardLink(work: Work): string {
    return `<a class="card-link" data-card-field="shikimoriLink" href="${escapeHtml(work.url)}" target="_blank" rel="noopener noreferrer" title="${i18n.animeCard.shikimoriPage}" aria-label="${format(i18n.animeCard.shikimoriPageLabel, { title: escapeHtml(title(work)) })}"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3h6v6m0-6-8 8M8 4H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4"/></svg></a>`;
}

/** Оформление карточки и готовые элементы управления от вызывающего виджета. */
interface WorkCardOptions {
    tag: 'label' | 'article';
    fields: Readonly<WorkDisplayFields>;
    media?: ListMedia;
    selected?: boolean;
    comparison?: boolean;
    attributes: ElementAttributes;
    coverControl?: string;
    action?: string;
}

/** Собирает карточку из обложки, данных произведения и элементов вызывающего виджета. */
export function renderWorkCard(work: Work, entry: ListEntry, options: WorkCardOptions): string {
    const { tag, fields, media = 'anime', selected, comparison, attributes, coverControl = '', action = '' } = options;
    const className = ['anime-choice', selected ? 'selected' : '', comparison ? 'comparison-choice' : ''].filter(Boolean).join(' ');
    return renderCard({
        tag, padded: false, className,
        attributes,
        contentMarkup: `
          <div class="cover-wrap">${cover(work)}${coverControl}</div>
          ${action}
          <div class="choice-description">${cardTitles(work, fields)}<div class="card-meta">
            ${fields.status ? `<span class="card-status" data-card-field="status">${statusText(media, entry.status)}</span>` : ''}
            ${fields.userScore ? `<span class="source-score" data-card-field="userScore" title="${format(i18n.animeCard.myScoreLabel, { score: scoreLabel(entry.originalScore) })}">${format(i18n.animeCard.mine, { score: scoreText(entry.originalScore) })}</span>` : ''}
            ${fields.communityScore ? `<span class="source-score" data-card-field="communityScore" title="${i18n.animeCard.shikimoriCommunityScore}">Shiki: ${scoreText(work.communityScore)}</span>` : ''}
            ${fields.shikimoriLink ? cardLink(work) : ''}
          </div></div>`,
    });
}

/** Показывает выбранные варианты названия без повторения одного и того же текста. */
function cardTitles(work: Work, fields: Readonly<WorkDisplayFields>): string {
    const { primary, secondary, translated } = displayTitles(work, fields);
    const russian = translated || !fields.originalTitle;
    return `<div class="choice-titles">${primary ? `<h2 class="card-title" data-card-field="${russian ? 'russianTitle' : 'originalTitle'}" ${translated ? 'lang="ru"' : 'lang="und"'}>${escapeHtml(primary)}</h2>` : ''}
    ${secondary ? `<p class="original-title card-title" data-card-field="originalTitle" lang="und">${escapeHtml(secondary)}</p>` : ''}</div>`;
}

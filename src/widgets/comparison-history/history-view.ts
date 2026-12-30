import { i18n, format } from '../../shared/i18n/i18n';
import type { Work } from '../../entities/work/model';
import type { Collection } from '../../entities/collection/model';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { sessionAnswers, recentAnswers } from '../../entities/sorting/checkpoint';
import { isRelation } from '../../entities/sorting/journal';
import type { SortingEvent } from '../../entities/sorting/session';
import { cover } from '../../entities/work/cover';
import type { WorksById } from '../../entities/work/work-index';
import { titleById } from '../../entities/work/presentation';
import { exportCollectionButton } from '../../features/backup/export-button';
import { panelSection } from '../panel/group-toggle';

/** Параметры истории, подготовленные для её отдельного участка. */
export interface HistoryPanelOptions {
    collapsed: boolean;
    answers: readonly SortingEvent[];
    revisionOpen: boolean;
}

/** Сохраняет одинаковые заголовок, сворачивание и содержимое истории на двух этапах. */
export function historyPanel(collection: Collection, { collapsed, answers, revisionOpen }: HistoryPanelOptions, works: WorksById): string {
    return panelSection({
        group: 'history', label: i18n.history.comparisonHistory, headingId: 'comparison-history-heading',
        className: 'panel-section comparison-panel-history', collapsed, actionsMarkup: exportCollectionButton(),
        contentMarkup: collapsed ? '' : comparisonHistory(collection, answers, revisionOpen, works),
    });
}

/** Показывает действующие решения всех сессий коллекции от новых к старым. */
function comparisonHistory(collection: Collection, answers: readonly SortingEvent[], revisionOpen: boolean, works: WorksById): string {
    const archived = (collection.archivedSessions ?? []).map(session =>
        recentAnswers(sessionAnswers(session), session.checkpoint));
    const sessions = [answers, ...archived.reverse()];
    return sessions.map((answers, index) => {
        const current = index === 0;
        const events = answers.filter(event => isRelation(event.answer)).reverse();
        if (!current && events.length === 0) return '';
        const heading = sessions.length > 1 ? `<h3 class="small muted">${format(i18n.history.session, { number: sessions.length - index, current: current ? i18n.history.current : '' })}</h3>` : '';
        const list = events.length === 0 ? `<p class="small muted">${i18n.history.noAnswersYet}</p>`
            : `<ol class="comparison-history-list">${events.map(event => historyEntry(event, works, current, revisionOpen)).join('')}</ol>`;
        return `<section class="comparison-history-session">${heading}${list}</section>`;
    }).join('');
}

/** Оформляет пару и добавляет редактирование только для ответа текущей сессии. */
function historyEntry(event: SortingEvent, works: WorksById, current: boolean, revisionOpen: boolean): string {
    const left = works.get(event.leftId ?? '');
    const right = works.get(event.rightId ?? '');
    const leftTitle = titleById(works, event.leftId);
    const rightTitle = titleById(works, event.rightId);
    const pair = `<span class="history-sequence">${event.sequence}</span><span class="history-pair">${historyPoster(left, leftTitle, event.answer === 'right')}<span class="history-relation" aria-label="${event.answer === 'tie' ? i18n.history.tie : i18n.history.recordedPreference}">${event.answer === 'tie' ? '=' : '/'}</span>${historyPoster(right, rightTitle, event.answer === 'left')}</span>`;
    const revise = current ? renderButton({
        label: format(i18n.history.reviewAnswer, { number: event.sequence, left: leftTitle, right: rightTitle }),
        variant: 'icon', className: 'history-revise-button', disabled: revisionOpen,
        attributes: { 'data-action': 'revise-pair', 'data-event-id': event.id, title: i18n.history.reviewAnswerLabel },
        iconPaths: '<path d="m14 6 4 4M5 19l4-.8L20 7l-4-4L5 14z"/>',
    }) : '';
    return `<li class="history-row">${pair}${revise}</li>`;
}

/** Подписывает миниатюру и отмечает проигравшую сторону независимо от обложки. */
function historyPoster(anime: Work | undefined, caption: string, loser: boolean): string {
    return `<span class="history-poster ${loser ? 'history-loser' : ''}" title="${escapeHtml(caption)}" ${loser ? `aria-label="${format(i18n.history.losingTitle, { title: escapeHtml(caption) })}"` : ''}>${cover(anime)}</span>`;
}

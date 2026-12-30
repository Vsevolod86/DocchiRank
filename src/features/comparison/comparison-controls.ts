import { i18n, format } from '../../shared/i18n/i18n';
import type { WorksById } from '../../entities/work/work-index';
import { titleById } from '../../entities/work/presentation';
import type { Collection } from '../../entities/collection/model';
import { checkpointAnswers } from '../../entities/sorting/checkpoint';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import type { CollectionView } from './collection-commands';

/** Объясняет отказ или просит явно пересмотреть связанные конфликтующие решения. */
export function comparisonFeedback(collection: Collection, state: Pick<CollectionView, 'comparisonError' | 'comparisonConflict'>, works: WorksById): string {
    const conflict = state.comparisonConflict;
    const session = collection.session;
    const events = conflict && session
        ? new Map([...checkpointAnswers(session.sessionId, session.checkpoint), ...session.history].map(event => [event.id, event]))
        : new Map();
    return `${state.comparisonError && !conflict ? `<p class="import-error" role="alert">${escapeHtml(state.comparisonError)}</p>` : ''}
    ${conflict ? `<section class="comparison-conflict" role="alert" aria-labelledby="conflict-heading"><h2 id="conflict-heading" tabindex="-1">${i18n.comparison.conflictingDecisions}</h2><p>${escapeHtml(conflict.message)}</p>
      <p>${format(i18n.comparison.conflictHint, { count: conflict.eventIds.length })}</p>
      <ul>${conflict.eventIds.map(id => { const event = events.get(id); return `<li>${event ? `№ ${event.sequence}: ${escapeHtml(titleById(works, event.leftId))} / ${escapeHtml(titleById(works, event.rightId))}` : escapeHtml(id)}</li>`; }).join('')}</ul>
      <div class="comparison-actions">
        ${renderButton({ label: i18n.comparison.reviewRelatedDecisions, variant: 'primary', attributes: { 'data-action': 'confirm-revision' } })}
        ${renderButton({ label: i18n.comparison.keepPreviousAnswer, variant: 'secondary', attributes: { 'data-action': 'cancel-revision' } })}
      </div></section>` : ''}`;
}

/** Показывает переход к набору, когда пересмотр места тайтла завершён или не запущен. */
export function editSelectionButton(collection: Collection, variant: 'text' | 'secondary'): string {
    if (collection.comparisonSelection?.scenario === 'review' && collection.session?.progress.current) return '';
    return renderButton({ label: i18n.comparison.editSelection, variant, attributes: { 'data-action': 'edit-selection' } });
}

/** Показывает общее действие отмены на экранах сравнения и результата. */
export function undoComparisonButton(disabled: boolean, shortcut?: string): string {
    return renderButton({
        label: i18n.comparison.undoLastAction, variant: 'secondary', disabled,
        attributes: { 'data-action': 'undo-comparison', 'aria-keyshortcuts': shortcut },
    });
}

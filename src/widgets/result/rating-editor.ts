import { i18n, format, formatNumber } from '../../shared/i18n/i18n';
import { titleById } from '../../entities/work/presentation';
import type { WorksById } from '../../entities/work/work-index';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { bindDialogClose } from '../../shared/ui/dialog';
import { renderSelect } from '../../shared/ui/select';
import type { ResultViewData } from '../../features/rating/result-view-data';
import type { RatingEditor } from '../../features/rating/rating-commands';
import { ratingChart } from './rating-chart';
import { panelSection } from '../panel/group-toggle';

/** Показывает тайтлы, чьи оценки нужно пересчитать при подтверждении переноса. */
export function ratingReevaluationDialog(works: WorksById, message: string, affectedIds: readonly string[]): string {
    return `<dialog id="rating-reevaluation" class="rating-reevaluation-dialog" aria-labelledby="rating-reevaluation-heading" aria-describedby="rating-reevaluation-description">
      <h2 id="rating-reevaluation-heading">${i18n.result.recalculateScores}</h2>
      <p id="rating-reevaluation-description">${format(i18n.result.recalculateHint, { message: escapeHtml(message) })}</p>
      <ul>${affectedIds.map(id => `<li>${escapeHtml(titleById(works, id))}</li>`).join('')}</ul>
      <footer>
        ${renderButton({ label: i18n.result.later, variant: 'secondary', attributes: { 'data-close-reevaluation': '' } })}
        ${renderButton({ label: i18n.result.recalculateScoresLabel, variant: 'primary', attributes: { 'data-action': 'reevaluate-ratings' } })}
      </footer>
    </dialog>
    <div class="rating-reevaluation-notice">
      <p id="rating-reevaluation-note">${format(i18n.result.recalculateRequired, { message: escapeHtml(message) })}</p>
      ${renderButton({
        label: i18n.result.openRecalculation, variant: 'secondary',
        attributes: {
            'data-action': 'open-rating-reevaluation', 'aria-haspopup': 'dialog',
            'aria-controls': 'rating-reevaluation', 'aria-describedby': 'rating-reevaluation-note',
        },
    })}
    </div>`;
}

/** Открывает предупреждение один раз при появлении конфликта на экране. */
export function replaceRatingReevaluationDialog(slot: HTMLElement, markup: string): void {
    slot.querySelector<HTMLDialogElement>('dialog[open]')?.close();
    slot.innerHTML = markup;
    const dialog = slot.querySelector('dialog');
    if (!dialog) return;
    const reopen = slot.querySelector<HTMLButtonElement>('[data-action="open-rating-reevaluation"]')!;
    bindDialogClose(dialog, dialog.querySelector<HTMLButtonElement>('[data-close-reevaluation]')!);
    dialog.addEventListener('close', () => {
        if (!dialog.open && reopen.isConnected) reopen.focus();
    });
    dialog.showModal();
}

/** Показывает способы распределения оценок и диаграмму в диалоге или боковой панели. */
export function ratingEditorContent(grades: ResultViewData['grades'], editor: RatingEditor): string {
    return `<div class="rating-methods">
        ${renderSelect({
        name: 'rating-method', attributes: { 'aria-label': i18n.result.scoreDistributionMethod }, value: editor.method, options: [
            { value: 'manual', label: i18n.result.manual }, { value: 'uniform', label: i18n.result.uniform }, { value: 'bell', label: i18n.result.bellCurve },
        ]
    })}
        ${editor.method === 'bell' ? `<label class="rating-center" data-rating-center>${i18n.result.center}${renderSelect({
        name: 'rating-center', attributes: { 'aria-label': i18n.result.distributionCenter }, value: String(editor.center),
        options: Array.from({ length: 19 }, (_, i) => {
            const value = 1 + i / 2;
            return { value: String(value), label: formatNumber(value) };
        }),
    })}</label>` : ''}</div>
      ${ratingChart(grades)}
      ${Object.keys(grades).length ? '' : `<p class="small muted">${i18n.result.noScoresAssignedYet}</p>`}
      ${editor.error ? `<p class="import-error" role="alert">${escapeHtml(editor.error())}</p>` : ''}
    `;
}

/** Оформляет распределение тем же сворачиваемым заголовком, что настройки и история. */
export function ratingEditor(content: string, collapsed: boolean): string {
    return panelSection({
        group: 'distribution', label: i18n.navigation.scoreDistribution, headingId: 'rating-editor-heading',
        className: 'panel-section rating-editor', collapsed, contentMarkup: content,
    });
}

/** Согласует текущие значения элементов ввода с выбранным способом и центром. */
export function syncRatingEditor(panel: HTMLElement, editor: Pick<RatingEditor, 'method' | 'center'>): void {
    const method = panel.querySelector<HTMLSelectElement>('[name="rating-method"]');
    if (method && method.value !== editor.method) method.value = editor.method;
    const center = panel.querySelector<HTMLSelectElement>('[name="rating-center"]');
    const value = String(editor.center);
    if (center && center.value !== value) center.value = value;
}

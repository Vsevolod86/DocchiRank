import { title } from '../../entities/anime/anime-card';
import type { Collection } from '../../entities/collection/model';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { bindDialogClose } from '../../shared/ui/dialog';
import { renderSelect } from '../../shared/ui/select';
import type { ResultViewData } from '../../features/collection/result-view-data';
import type { CollectionView } from '../../features/collection/collection-commands';
import { ratingChart } from './rating-chart';
import { panelGroupToggle } from '../panel-group-toggle';

/** Показывает тайтлы, чьи оценки нужно пересчитать при подтверждении переноса. */
export function ratingReevaluationDialog(collection: Collection, message: string, affectedIds: readonly string[]): string {
    const titles = new Map(collection.works.map(anime => [anime.id, title(anime)]));
    return `<dialog id="rating-reevaluation" class="rating-reevaluation-dialog" aria-labelledby="rating-reevaluation-heading" aria-describedby="rating-reevaluation-description">
      <h2 id="rating-reevaluation-heading">Пересчёт оценок</h2>
      <p id="rating-reevaluation-description">${escapeHtml(message)} DocchiRank пересчитает оценки этих тайтлов.</p>
      <ul>${affectedIds.map(id => `<li>${escapeHtml(titles.get(id) ?? `Тайтл #${id}`)}</li>`).join('')}</ul>
      <footer>
        ${renderButton({ label: 'Позже', variant: 'secondary', attributes: { 'data-close-reevaluation': '' } })}
        ${renderButton({ label: 'Пересчитать оценки', variant: 'primary', attributes: { 'data-action': 'reevaluate-ratings' } })}
      </footer>
    </dialog>
    <div class="rating-reevaluation-notice">
      <p id="rating-reevaluation-note">${escapeHtml(message)} До пересчёта недоступны редактирование оценок, экспорт в Shikimori и коллажи.</p>
      ${renderButton({
        label: 'Открыть пересчёт', variant: 'secondary',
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
export function ratingEditorContent(grades: ResultViewData['grades'], editor: CollectionView['ratingEditor']): string {
    return `<div class="rating-methods">
        ${renderSelect({
        name: 'rating-method', attributes: { 'aria-label': 'Способ распределения оценок' }, value: editor.method, options: [
            { value: 'manual', label: 'Вручную' }, { value: 'uniform', label: 'Равномерно' }, { value: 'bell', label: 'Колоколообразно' },
        ]
    })}
        ${editor.method === 'bell' ? `<label class="rating-center">Центр${renderSelect({
        name: 'rating-center', attributes: { 'aria-label': 'Центр распределения' }, value: String(editor.center),
        options: Array.from({ length: 19 }, (_, i) => {
            const value = String(1 + i / 2);
            return { value, label: value.replace('.', ',') };
        }),
    })}</label>` : ''}</div>
      ${ratingChart(grades)}
      ${Object.keys(grades).length ? '' : '<p class="small muted">Оценки ещё не назначены.</p>'}
      ${editor.error ? `<p class="import-error" role="alert">${escapeHtml(editor.error)}</p>` : ''}
    `;
}

/** Оформляет распределение тем же сворачиваемым заголовком, что настройки и история. */
export function ratingEditor(content: string, collapsed: boolean): string {
    return `<section class="panel-section rating-editor ${collapsed ? 'is-collapsed' : ''}" aria-labelledby="rating-editor-heading">
      <div class="panel-section-heading"><h2 id="rating-editor-heading">${panelGroupToggle('distribution', 'Распределение оценок', collapsed)}</h2></div>
      <div id="panel-distribution-options" class="panel-section-content" ${collapsed ? 'hidden' : ''}>${content}</div>
    </section>`;
}

/** Согласует текущие значения элементов ввода с выбранным способом и центром. */
export function syncRatingEditor(panel: HTMLElement, editor: Pick<CollectionView['ratingEditor'], 'method' | 'center'>): void {
    const method = panel.querySelector<HTMLSelectElement>('[name="rating-method"]');
    if (method && method.value !== editor.method) method.value = editor.method;
    const center = panel.querySelector<HTMLSelectElement>('[name="rating-center"]');
    const value = String(editor.center);
    if (center && center.value !== value) center.value = value;
}

import { i18n } from '../../shared/i18n/i18n';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { renderStatusMessage } from '../../shared/ui/status-message';
import type { ImportStatus } from './list-import';

/** Показывает прогресс и сообщения на экране импорта. */
export function importFeedback(status: Readonly<ImportStatus>): string {
    return `<div id="import-feedback" aria-busy="${status.loading}">
    ${importStatus(status.message)}
    ${status.method === 'profile' && status.error?.code === 'not-found' ? '' : importError(status)}
  </div>`;
}

/** Группирует имя и статус в одну строку рядом с кнопками набора. */
export function collectionSummary(owner: string, status: Readonly<ImportStatus>, fallback = '', action = ''): string {
    const name = escapeHtml(owner);
    return `<div class="collection-summary" aria-label="${i18n.import.selectionDetails}" aria-busy="${status.loading}">
      <div class="collection-summary-text">
        <strong class="collection-owner" title="${name}">${name}</strong>
        ${importStatus(status.message || fallback)}
      </div>
      ${cancelImportButton(status)}
      ${action}
    </div>`;
}

/** Показывает ошибку полностью, отдельно от однострочного статуса шапки. */
export function importError(status: Readonly<ImportStatus>): string {
    const message = status.error?.message;
    return message ? renderStatusMessage({ className: 'import-error small', role: 'alert', text: message }) : '';
}

/** Оставляет один обновляемый статус для обоих вариантов импорта. */
function importStatus(message: string): string {
    return renderStatusMessage({ id: 'import-status', className: 'import-status small', title: message, hidden: !message, text: message });
}

/** Показывает иконку отмены на этапе набора во время прерываемой загрузки. */
function cancelImportButton(status: Readonly<ImportStatus>): string {
    if (!status.loading || !status.cancellable) return '';
    return renderButton({
        label: i18n.import.cancelDownload, variant: 'icon',
        attributes: { 'data-action': 'cancel-import', title: i18n.import.cancelDownload },
        icon: 'close',
    });
}

import { i18n, format } from '../../shared/i18n/i18n';
import { LIST_MEDIA_LABELS } from '../../entities/work/model';
import type { BackupPreview } from '../../features/backup/collection-backups';
import { collectionSummary, importError, importFeedback } from '../../features/import-list/import-feedback';
import type { ImportMethod, ImportStatus } from '../../features/import-list/list-import';
import type { ResumeOptions } from '../../features/selection/selection-persistence';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { renderCard } from '../../shared/ui/card';
import { showMessageDialog } from '../../shared/ui/dialog';
import { renderInput } from '../../shared/ui/input';
import { renderSelect } from '../../shared/ui/select';
import { renderShikimoriProfileField } from '../shikimori/profile-field';
import { renderFormField } from '../../shared/ui/form-field';
import { renderStatusMessage } from '../../shared/ui/status-message';

/** Поля формы импорта и сведения для восстановления последней коллекции. */
export interface ImportViewOptions extends ResumeOptions {
    importMode: ImportMethod;
    import: Readonly<ImportStatus>;
}

/** Показывает демонстрацию, формы импорта и продолжение работы с коллекцией. */
export function importView(state: ImportViewOptions, importIcon: string): string {
    const { loading, media, profileInput } = state.import;
    const method = state.importMode;
    const feedbackInProfile = method === 'profile' && state.import.method === 'profile';
    const loadLabel = loading ? i18n.import.checkingNickname : feedbackInProfile && state.import.error ? i18n.share.retry : i18n.import.loadList;
    return `<section class="intro">
    <h1 tabindex="-1">${i18n.import.headline}</h1>
    <p class="lead">${i18n.import.question}<br class="desktop-break"> ${i18n.import.introduction}</p>
    <div class="import-grid">
      ${renderCard({
        className: 'import-card demo-panel', attributes: { 'aria-labelledby': 'demo-title' }, contentMarkup: `
        <span class="panel-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m10 8 6 4-6 4Z"/></svg></span>
        <h2 id="demo-title" class="card-title">${i18n.import.demo}</h2>
        <p>${i18n.import.demoHint}</p>
        <div class="import-card-footer">
        <p class="small muted">${i18n.import.noAccountRequired}</p>
        ${renderButton({ label: i18n.import.openDemo, variant: 'primary', disabled: loading, attributes: { 'data-action': 'load-demo' } })}
        </div>
      ` })}
      ${renderCard({
            className: 'import-card source-panel', attributes: { 'aria-labelledby': 'source-title' }, contentMarkup: `
        <span class="panel-icon">${importIcon}</span>
        <h2 id="source-title" class="card-title">${i18n.import.shikimoriList}</h2>
        ${renderFormField({
            id: 'import-method', label: i18n.import.importMethod,
            controlMarkup: attributes => renderSelect({
                name: 'import-method', attributes, value: method, appearance: 'outlined', disabled: loading,
                options: [{ value: 'profile', label: i18n.import.fromWebsite }, { value: 'file', label: i18n.import.fromJSON }],
            }),
        })}
        ${method === 'profile' ? `
        <form id="profile-form" aria-label="${i18n.import.importProfile}">
        ${renderFormField({
            id: 'import-media', label: i18n.import.listToLoad,
            controlMarkup: attributes => renderSelect({
                name: 'import-media', attributes, value: media, appearance: 'outlined', disabled: loading,
                options: Object.entries(LIST_MEDIA_LABELS).map(([value, label]) => ({ value, label })),
            }),
        })}
        ${renderShikimoriProfileField({ id: 'profile-input', value: profileInput, describedBy: feedbackInProfile ? 'import-note import-feedback' : 'import-note', disabled: loading })}
        <div class="import-card-footer">
        <p id="import-note" class="muted small">${i18n.import.publicList}</p>
        ${renderButton({ label: loadLabel, variant: 'primary', type: 'submit', disabled: loading })}
        </div>
        ${feedbackInProfile ? importFeedback(state.import) : ''}
        </form>` : `
        <form id="json-import-form" class="file-import" aria-label="${i18n.import.importJSON}">
          ${renderFormField({
              id: 'json-input', label: i18n.import.shikimoriJSONExport, describedBy: 'json-note',
              controlMarkup: attributes => renderInput({
                  type: 'file', name: 'json-file', appearance: 'outlined', accept: '.json,application/json', required: true, disabled: loading,
                  attributes,
              }),
          })}
          <div class="import-card-footer">
          <p id="json-note" class="small muted">${i18n.import.privateList}</p>
          ${renderButton({ label: i18n.import.importJSONLabel, variant: 'primary', type: 'submit', disabled: loading })}
          </div>
        </form>`}
      ` })}
      ${renderCard({
                className: 'import-card resume-panel',
                attributes: { 'aria-labelledby': 'resume-title' },
                contentMarkup: `
        <span class="panel-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8a8.5 8.5 0 1 1 0 8M3 4v4h4M12 7v5l3 2"/></svg></span>
        <h2 id="resume-title" class="card-title">${i18n.import.resume}</h2>
        <p>${i18n.import.resumeHint}</p>
        ${renderFormField({
            id: 'collection-backup', label: i18n.import.restoreBackup, labelClass: 'backup-file-label',
            controlMarkup: attributes => renderInput({
                type: 'file', name: 'collection-backup', appearance: 'compact', accept: '.json,application/json',
                disabled: loading, attributes,
            }),
        })}
        <div class="import-card-footer" id="resume-controls"></div>
      ` })}
    </div>
    ${feedbackInProfile ? '' : importFeedback(state.import)}
    <div id="backup-feedback"></div>
  </section>`;
}

/** Выводит список сохранений и действия для выбранной коллекции. */
export function resumeControls({ collections, selected: saved, import: { loading } }: ImportViewOptions): string {
    return `${collections.length > 1 ? renderFormField({
        id: 'resume-collection', label: i18n.import.collection, labelClass: 'small',
        controlMarkup: attributes => renderSelect({
            name: 'resume-collection', attributes, value: saved?.id, disabled: loading,
            options: collections.map(item => ({ value: item.id, label: `${item.name} · ${LIST_MEDIA_LABELS[item.media]}` })),
        }),
    }) : ''}
    <p class="small muted">${saved ? `${escapeHtml(saved.nickname)} · ${LIST_MEDIA_LABELS[saved.media]}<br>${format(i18n.import.titlesSelected, { count: saved.selectedCount })}` : i18n.import.noSavedCollection}</p>
    <div class="resume-actions">
      ${renderButton({ label: i18n.import.resume, variant: 'primary', disabled: loading || !saved, attributes: { 'data-action': 'resume-selection' } })}
      ${saved ? renderButton({
        label: i18n.import.deleteSave, variant: 'icon', disabled: loading,
        attributes: { 'data-action': 'delete-collection', title: i18n.import.deleteSave, 'aria-haspopup': 'dialog' },
        iconPaths: '<path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    }) : ''}
    </div>`;
}

/** Показывает сообщение о ненайденном профиле и после закрытия возвращает фокус к нику. */
export function showMissingProfileDialog(field: HTMLInputElement, signal: AbortSignal): void {
    const host = field.closest('.screen-content');
    showMessageDialog(field, {
        returnFocus: () => host?.querySelector<HTMLElement>('#profile-input') ?? field,
        signal,
        className: 'profile-not-found-dialog', headingId: 'profile-not-found-title', messageId: 'profile-not-found-message',
        get title() { return i18n.import.couldNotLoadList; },
        get message() { return i18n.errors.notFound; },
        get buttonLabel() { return i18n.common.close; }, variant: 'secondary',
    });
}

/** Показывает загрузку списка на этапе набора до появления готовой коллекции. */
export function pendingSelectionView(status: Readonly<ImportStatus>): string {
    return `<section aria-labelledby="pending-selection-heading">
      ${collectionSummary(status.profileInput, status)}
      ${importError(status)}
      <h1 id="pending-selection-heading" tabindex="-1">${format(i18n.import.preparingYourList, { media: status.method === 'profile' && status.media === 'manga' ? i18n.import.mangaAndLightNovel : i18n.import.anime })}</h1>
      <p class="lead">${i18n.import.preparationHint}</p>
      ${status.loading ? '' : `<div class="selection-controls">
        ${renderButton({ label: i18n.share.retry, variant: 'primary', attributes: { 'data-action': 'retry-list-import' } })}
        ${renderButton({ label: i18n.import.backToImport, variant: 'secondary', attributes: { 'data-screen': 'import' } })}
      </div>`}
    </section>`;
}

/** Предлагает явный способ восстановления проверенной резервной копии. */
export function backupFeedback(backup: Readonly<BackupPreview>, collections: ImportViewOptions['collections']): string {
    const pending = backup.pending;
    return `${backup.error ? renderStatusMessage({ className: 'import-error', role: 'alert', text: backup.error }) : ''}
    ${backup.message ? renderStatusMessage({ className: 'import-status', text: backup.message }) : ''}
    ${pending ? `<dialog id="backup-preview-dialog" class="backup-preview" aria-labelledby="backup-heading" aria-describedby="backup-summary">
      <h2 id="backup-heading">${format(i18n.backup.backup, { name: escapeHtml(pending.name) })}</h2>
      <p id="backup-summary">${format(i18n.backup.listSizeSelectedRanked, { total: pending.entries.length, selected: pending.selectedIds.length, ranked: pending.orderedIds.length })}</p>
      <div class="comparison-actions">
        ${renderButton({ label: i18n.backup.createCopy, variant: 'primary', attributes: { 'data-action': 'import-backup-copy' } })}
        ${collections.some(item => item.id === pending.id) ? renderButton({
        label: i18n.backup.replaceSavedCollection, variant: 'secondary', attributes: { 'data-action': 'import-backup-replace' },
    }) : ''}
        ${renderButton({ label: i18n.common.cancel, variant: 'secondary', attributes: { 'data-action': 'cancel-backup' } })}
      </div>
    </dialog>` : ''}`;
}

/** Обновляет обратную связь и открывает окно после появления нового предпросмотра. */
export function replaceBackupFeedback(slot: HTMLElement, markup: string): void {
    slot.querySelector<HTMLDialogElement>('dialog[open]')?.close();
    slot.innerHTML = markup;
    const dialog = slot.querySelector<HTMLDialogElement>('#backup-preview-dialog');
    if (!dialog) return;
    dialog.querySelector<HTMLButtonElement>('[data-action="cancel-backup"]')!.autofocus = true;
    dialog.showModal();
}

import { i18n, format } from '../../shared/i18n/i18n';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { showTemporaryDialog } from '../../shared/ui/dialog';

/** Связывает диалог с выбранным сохранением и возвращает фокус к доступному действию. */
interface DeleteCollectionDialogOptions {
    trigger: HTMLElement;
    signal: AbortSignal;
    name: string;
    remove: () => Promise<(() => string) | null>;
    fallbackFocus: () => HTMLElement | null;
}

/** Подтверждает удаление выбранного сохранения и показывает отказ, пока окно открыто. */
export function showDeleteCollectionDialog({ trigger, name, remove, fallbackFocus, signal }: DeleteCollectionDialogOptions): void {
    const document = trigger.ownerDocument;
    if (document.getElementById('delete-collection-dialog')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'delete-collection-dialog';
    dialog.className = 'delete-collection-dialog';
    dialog.setAttribute('aria-labelledby', 'delete-collection-heading');
    dialog.setAttribute('aria-describedby', 'delete-collection-description');
    dialog.innerHTML = `
      <h2 id="delete-collection-heading">${format(i18n.backup.delete, { name: escapeHtml(name) })}</h2>
      <p id="delete-collection-description">${i18n.backup.deleteWarning}</p>
      <p class="import-error small" role="alert" hidden></p>
      <footer>
        ${renderButton({ label: i18n.common.cancel, variant: 'secondary' })}
        ${renderButton({ label: i18n.common.delete, variant: 'secondary', attributes: { 'data-confirm-delete': 'true' } })}
      </footer>`;
    const cancel = dialog.querySelector<HTMLButtonElement>('footer button')!;
    const confirm = dialog.querySelector<HTMLButtonElement>('[data-confirm-delete]')!;
    const feedback = dialog.querySelector<HTMLElement>('[role="alert"]')!;
    let error: (() => string) | null = null;
    cancel.autofocus = true;
    dialog.addEventListener('docchirank-locale', () => {
        dialog.querySelector('h2')!.textContent = format(i18n.backup.delete, { name });
        dialog.querySelector('p')!.textContent = i18n.backup.deleteWarning;
        cancel.textContent = i18n.common.cancel;
        if (error) feedback.textContent = error();
        setDeleting(confirm.disabled);
    });

    /** Блокирует повторное подтверждение и закрытие окна во время удаления. */
    function setDeleting(deleting: boolean): void {
        cancel.disabled = deleting;
        confirm.disabled = deleting;
        confirm.textContent = deleting ? i18n.common.deleting : i18n.common.delete;
    }

    confirm.addEventListener('click', async () => {
        setDeleting(true);
        feedback.hidden = true;
        error = await remove();
        if (signal.aborted) return;
        if (!error) {
            dialog.close();
            return;
        }
        feedback.textContent = error();
        feedback.hidden = false;
        setDeleting(false);
        cancel.focus();
    });
    dialog.addEventListener('cancel', event => {
        if (confirm.disabled) event.preventDefault();
    });
    showTemporaryDialog(dialog, {
        signal, closeButton: cancel,
        returnFocus: () => trigger.isConnected ? trigger : fallbackFocus(),
    });
}

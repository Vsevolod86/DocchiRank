import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';

/** Связывает диалог с выбранным сохранением и возвращает фокус к доступному действию. */
interface DeleteCollectionDialogOptions {
    trigger: HTMLElement;
    name: string;
    remove: () => Promise<string | null>;
    fallbackFocus: () => HTMLElement | null;
}

/** Подтверждает удаление выбранного сохранения и показывает отказ, пока окно открыто. */
export function showDeleteCollectionDialog({ trigger, name, remove, fallbackFocus }: DeleteCollectionDialogOptions): void {
    const document = trigger.ownerDocument;
    if (document.getElementById('delete-collection-dialog')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'delete-collection-dialog';
    dialog.className = 'delete-collection-dialog';
    dialog.setAttribute('aria-labelledby', 'delete-collection-heading');
    dialog.setAttribute('aria-describedby', 'delete-collection-description');
    dialog.innerHTML = `
      <h2 id="delete-collection-heading">Удалить сохранение «${escapeHtml(name)}»?</h2>
      <p id="delete-collection-description">Из браузера будут удалены набор, история сравнений и оценки DocchiRank для этой коллекции.</p>
      <p class="import-error small" role="alert" hidden></p>
      <footer>
        ${renderButton({ label: 'Отмена', variant: 'secondary' })}
        ${renderButton({ label: 'Удалить', variant: 'secondary', attributes: { 'data-confirm-delete': 'true' } })}
      </footer>`;
    const cancel = dialog.querySelector<HTMLButtonElement>('footer button')!;
    const confirm = dialog.querySelector<HTMLButtonElement>('[data-confirm-delete]')!;
    const feedback = dialog.querySelector<HTMLElement>('[role="alert"]')!;
    cancel.autofocus = true;

    /** Блокирует повторное подтверждение и закрытие окна во время удаления. */
    function setDeleting(deleting: boolean): void {
        cancel.disabled = deleting;
        confirm.disabled = deleting;
        confirm.textContent = deleting ? 'Удаляю…' : 'Удалить';
    }

    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', async () => {
        setDeleting(true);
        feedback.hidden = true;
        const error = await remove();
        if (!error) {
            dialog.close();
            return;
        }
        feedback.textContent = error;
        feedback.hidden = false;
        setDeleting(false);
        cancel.focus();
    });
    dialog.addEventListener('cancel', event => {
        if (confirm.disabled) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
        dialog.remove();
        const target = trigger.isConnected ? trigger : fallbackFocus();
        target?.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
}

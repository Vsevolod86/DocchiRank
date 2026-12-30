import { escapeHtml } from '../lib/escape-html';
import { renderAttributes, type ElementAttributes } from './attributes';
import { renderButton } from './button';

interface DialogHeader {
    headingId: string;
    title: string;
    headerClass: string;
    closeLabel: string;
    closeAttributes?: ElementAttributes;
    extraMarkup?: string;
}

export function renderDialogHeader(header: DialogHeader): string {
    return `<header class="${escapeHtml(header.headerClass)}">
      <h2 id="${escapeHtml(header.headingId)}">${escapeHtml(header.title)}</h2>
      ${renderButton({
        label: header.closeLabel, variant: 'icon', icon: 'close', attributes: header.closeAttributes ?? {},
    })}
      ${header.extraMarkup ?? ''}
    </header>`;
}

/** Разметка окна с именованным заголовком и содержимым, подготовленным вызывающим кодом. */
export function renderDialog(options: DialogHeader & { id: string; className: string; bodyMarkup?: string }): string {
    const attrs = renderAttributes({ id: options.id, class: options.className, 'aria-labelledby': options.headingId });
    return `<dialog${attrs}>${renderDialogHeader(options)}${options.bodyMarkup ?? ''}</dialog>`;
}

/** Направляет Escape на ту же кнопку, что закрывает модальное окно по нажатию. */
export function bindDialogClose(dialog: HTMLDialogElement, button: HTMLButtonElement, close = () => dialog.close()): void {
    button.setAttribute('aria-keyshortcuts', 'Escape');
    button.addEventListener('click', close);
    dialog.addEventListener('cancel', event => {
        if (event.defaultPrevented) return;
        event.preventDefault();
        button.click();
    });
}

interface TemporaryDialog {
    signal?: AbortSignal;
    closeButton: HTMLButtonElement;
    host?: HTMLElement;
    returnFocus?: () => HTMLElement | null;
    onClose?: () => void;
}

/** Удаляет одноразовое окно независимо от способа закрытия. Возвращает действие для программного закрытия. */
export function showTemporaryDialog(dialog: HTMLDialogElement, options: TemporaryDialog): () => void {
    function dispose(): void {
        options.signal?.removeEventListener('abort', close);
        dialog.removeEventListener('close', dispose);
        dialog.remove();
        options.onClose?.();
        if (!options.signal?.aborted) options.returnFocus?.()?.focus({ preventScroll: true });
    }
    function close(): void {
        if (!dialog.open) return;
        dialog.close();
        // Удаляем до следующего открытия, даже если браузер отложил событие close.
        if (dialog.isConnected) dispose();
    }
    bindDialogClose(dialog, options.closeButton, close);
    options.signal?.addEventListener('abort', close, { once: true });
    dialog.addEventListener('close', dispose);
    (options.host ?? dialog.ownerDocument.body).append(dialog);
    dialog.showModal();
    return close;
}

interface MessageDialog {
    returnFocus?: () => HTMLElement | null;
    signal?: AbortSignal;
    id?: string;
    className: string;
    headingId: string;
    messageId: string;
    title: string;
    message: string;
    buttonLabel: string;
    variant: 'primary' | 'secondary';
}

/** Показывает текст с одной кнопкой и возвращает фокус к указанному элементу. */
export function showMessageDialog(target: HTMLElement, options: MessageDialog): void {
    const dialog = target.ownerDocument.createElement('dialog');
    if (options.id) dialog.id = options.id;
    dialog.className = options.className;
    dialog.setAttribute('aria-labelledby', options.headingId);
    dialog.setAttribute('aria-describedby', options.messageId);
    dialog.innerHTML = `
      <h2 id="${escapeHtml(options.headingId)}">${escapeHtml(options.title)}</h2>
      <p id="${escapeHtml(options.messageId)}">${escapeHtml(options.message).replaceAll('\n', '<br>')}</p>
      <footer>${renderButton({ label: options.buttonLabel, variant: options.variant })}</footer>`;
    dialog.addEventListener('docchirank-locale', () => {
        dialog.querySelector('h2')!.textContent = options.title;
        dialog.querySelector('p')!.innerHTML = escapeHtml(options.message).replaceAll('\n', '<br>');
        dialog.querySelector('button')!.textContent = options.buttonLabel;
    });
    showTemporaryDialog(dialog, { ...(options.signal && { signal: options.signal }), closeButton: dialog.querySelector('button')!, returnFocus: options.returnFocus ?? (() => target) });
}

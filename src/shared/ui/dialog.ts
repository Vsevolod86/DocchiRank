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

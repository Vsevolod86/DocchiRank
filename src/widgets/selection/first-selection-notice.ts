import { FIRST_SELECTION_RECOMMENDED_SIZE } from '../../config/selection';
import type { ListMedia } from '../../entities/collection/model';
import { renderButton } from '../../shared/ui/button';

const noticeKey = 'docchirank.first-selection-notice-seen';

/** Показывает рекомендацию для первого набора и запоминает показ в браузере. */
export function showFirstSelectionNotice(heading: HTMLElement, media: ListMedia): void {
    const document = heading.ownerDocument;
    let storage: Storage | undefined;
    try {
        storage = document.defaultView?.localStorage;
        if (storage?.getItem(noticeKey) === '1') return;
    } catch {
        // Без доступа к хранилищу приложение ограничивает показ текущим открытием вкладки.
    }

    const dialog = document.createElement('dialog');
    dialog.id = 'first-selection-notice';
    dialog.className = 'first-selection-notice';
    dialog.setAttribute('aria-labelledby', 'first-selection-heading');
    dialog.setAttribute('aria-describedby', 'first-selection-message');
    dialog.innerHTML = `
      <h2 id="first-selection-heading">Начни с небольшого набора</h2>
      <p id="first-selection-message">Для первого сравнения лучше выбрать до ${FIRST_SELECTION_RECOMMENDED_SIZE} ${media === 'anime' ? 'аниме' : 'тайтлов'}.</p>
      <footer>${renderButton({ label: 'Понятно', variant: 'primary' })}</footer>`;
    dialog.querySelector('button')!.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        dialog.remove();
        heading.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();

    try { storage?.setItem(noticeKey, '1'); }
    catch { /* Подсказка уже показана, даже если хранилище недоступно. */ }
}

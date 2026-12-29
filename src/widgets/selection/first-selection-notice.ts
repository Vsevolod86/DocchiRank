import { FIRST_SELECTION_RECOMMENDED_SIZE } from '../../config/selection';
import type { ListMedia } from '../../entities/collection/model';
import { showMessageDialog } from '../../shared/ui/dialog';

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

    showMessageDialog(heading, {
        id: 'first-selection-notice', className: 'first-selection-notice',
        headingId: 'first-selection-heading', messageId: 'first-selection-message',
        title: 'Начни с небольшого набора',
        message: `Для первого сравнения лучше выбрать до ${FIRST_SELECTION_RECOMMENDED_SIZE} ${media === 'anime' ? 'аниме' : 'тайтлов'}.`,
        buttonLabel: 'Понятно', variant: 'primary',
    });

    try { storage?.setItem(noticeKey, '1'); }
    catch { /* Подсказка уже показана, даже если хранилище недоступно. */ }
}

import { Preferences } from '../../storage/preferences';
import { FIRST_SELECTION_RECOMMENDED_SIZE } from '../../config/selection';
import type { ListMedia } from '../../entities/collection/model';
import { showMessageDialog } from '../../shared/ui/dialog';

const noticeKey = 'docchirank.first-selection-notice-seen';

/** Показывает рекомендацию для первого набора и запоминает показ в браузере. */
export function showFirstSelectionNotice(heading: HTMLElement, media: ListMedia, preferences: Preferences, signal: AbortSignal): void {
    if (preferences.seen(noticeKey)) return;
    showMessageDialog(heading, {
        signal,
        id: 'first-selection-notice', className: 'first-selection-notice',
        headingId: 'first-selection-heading', messageId: 'first-selection-message',
        title: 'Начни с небольшого набора',
        message: `Для первого сравнения лучше выбрать до ${FIRST_SELECTION_RECOMMENDED_SIZE} ${media === 'anime' ? 'аниме' : 'тайтлов'}.`,
        buttonLabel: 'Понятно', variant: 'primary',
    });

    preferences.write(noticeKey, '1');
}

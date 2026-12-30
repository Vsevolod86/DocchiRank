import { i18n, format } from '../../shared/i18n/i18n';
import { Preferences } from '../../storage/preferences';
import { FIRST_SELECTION_RECOMMENDED_SIZE } from '../../config/selection';
import type { ListMedia } from '../../entities/work/model';
import { showMessageDialog } from '../../shared/ui/dialog';

const noticeKey = 'docchirank.first-selection-notice-seen';

/** Показывает рекомендацию для первого набора и запоминает показ в браузере. */
export function showFirstSelectionNotice(heading: HTMLElement, media: ListMedia, preferences: Preferences, signal: AbortSignal): void {
    if (preferences.seen(noticeKey)) return;
    const host = heading.closest('.screen-content');
    showMessageDialog(heading, {
        returnFocus: () => host?.querySelector<HTMLElement>('[data-selection-heading]') ?? heading,
        signal,
        id: 'first-selection-notice', className: 'first-selection-notice',
        headingId: 'first-selection-heading', messageId: 'first-selection-message',
        get title() { return i18n.selection.smallSelection; },
        get message() { return format(i18n.selection.firstHint, { limit: FIRST_SELECTION_RECOMMENDED_SIZE, media: media === 'anime' ? i18n.import.anime : i18n.selection.titles }); },
        get buttonLabel() { return i18n.selection.gotIt; }, variant: 'primary',
    });

    preferences.write(noticeKey, '1');
}

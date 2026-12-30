import { i18n } from '../../shared/i18n/i18n';
import { parseProfileInput } from '../../integrations/shikimori/api-data';
import { renderFormField } from '../../shared/ui/form-field';
import { renderInput } from '../../shared/ui/input';

/** Параметры поля профиля для формы импорта или проверки ника. */
interface ShikimoriProfileField {
    id: string;
    value: string;
    describedBy: string;
    disabled?: boolean;
    hideLabel?: boolean;
}

/** Показывает одинаковое поле для ника и ссылки на профиль Shikimori. */
export function renderShikimoriProfileField({ id, value, describedBy, disabled = false, hideLabel = false }: ShikimoriProfileField): string {
    return `<div>${renderFormField({
        id, label: i18n.import.nicknameOrProfileLink, describedBy, labelClass: hideLabel ? 'visually-hidden' : '',
        controlMarkup: attributes => renderInput({
            type: 'text', name: 'profile', value, appearance: 'outlined',
            placeholder: 'shikimori.io/username', required: true, disabled, autocomplete: 'off', spellcheck: false,
            attributes: { ...attributes, 'data-shikimori-profile': '' },
        }),
    })}</div>`;
}

/** Подставляет ник при вставке ссылки и уведомляет форму об изменении поля. */
export function normalizeShikimoriProfilePaste(event: ClipboardEvent): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.hasAttribute('data-shikimori-profile')) return;
    const pasted = event.clipboardData?.getData('text/plain');
    if (!pasted?.includes('/')) return;

    let nickname: string;
    try { nickname = parseProfileInput(pasted); }
    catch { return; }

    event.preventDefault();
    input.value = nickname;
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

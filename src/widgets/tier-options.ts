import { renderSelect } from '../shared/ui/select';

/** Задаёт лимит обложек в ряду тир-листа. */
export function tierOptions(): string {
    return `<div class="share-tier-options" hidden>
        <label class="share-field">Тайтлов в ряду
            ${renderSelect({
                name: 'tier-count', value: '5', appearance: 'outlined',
                options: [4, 5, 6, 7].map(count => ({ value: String(count), label: String(count) })),
            })}
        </label>
    </div>`;
}



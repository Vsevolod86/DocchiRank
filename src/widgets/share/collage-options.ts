import { i18n } from '../../shared/i18n/i18n';
import { collageFormats, layouts, palettes, type Palette } from '../../features/share/collage-formats';
import type { FormatSettings } from '../../features/share/share-drafts';
import { renderButton } from '../../shared/ui/button';
import { renderIcon } from '../../shared/ui/icon';
import { renderFormField } from '../../shared/ui/form-field';
import { renderStatusMessage } from '../../shared/ui/status-message';
import { renderInput } from '../../shared/ui/input';
import { renderSelect } from '../../shared/ui/select';
import { panelSummary } from '../panel/group-toggle';
import { downloadSettings } from './collage-download';
import { readCollageFilters } from './collage-filters';
import { tierOptions } from './tier-options';

/** Формирует панель настроек выбранного коллажа. */
export function shareOptions(filters: string): string {
    return `<details class="panel-section panel-settings" open>
        ${panelSummary(2, i18n.navigation.settings)}
        ${formatSettings(filters)}
    </details>`;
}

/** Выводит выбор формата рядом с заголовком страницы. */
export function layoutSelect(): string {
    return `<span class="collage-select collage-group">
        <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/></svg>
        ${renderSelect({ name: 'collage-layout', value: 'wide',
            options: layouts.map(value => ({ value, label: collageFormats[value].label })) })}
        <span class="input-field input-field--outlined" aria-hidden="true"></span>
        ${renderIcon('chevronDown')}
    </span>`;
}

/** Объединяет поля, которые сохраняются отдельно для каждого формата. */
function formatSettings(filters: string): string {
    return `<form class="collage-options panel-section-content settings-subgroups">
        <details class="settings-subgroup" data-share-group="display" open>
            ${panelSummary(3, i18n.settings.display)}
            <div class="collage-field">
                ${renderFormField({
                    id: 'collage-heading', label: i18n.share.collageHeading,
                    controlMarkup: attributes => `<div class="collage-heading-row">
                        ${renderInput({ type: 'text', name: 'collage-heading', value: '', autocomplete: 'off', appearance: 'outlined',
                            attributes })}
                        ${renderButton({
                            label: i18n.share.resetHeading, variant: 'icon', className: 'collage-heading-reset',
                            attributes: { title: i18n.share.restoreAutomaticHeading },
                            iconPaths: '<path d="M20 10a8.25 8.25 0 1 0 .1 4M20 4v6h-6"/>',
                        })}
                    </div>`,
                })}
            </div>
            ${tierOptions()}
            <div class="collage-preset-options" hidden>
                <label class="collage-field">${i18n.share.titlesPerRow}
                    ${renderSelect({ name: 'opinion-count', value: '3', appearance: 'outlined',
                        options: [{ value: '3', label: '3' }, { value: '5', label: '5' }] })}
                </label>
            </div>
            <div class="collage-list-options">
                <fieldset class="collage-switch"><legend>${i18n.share.titleLanguage}</legend>
                    <label><input type="radio" name="collage-title" value="russian" checked>${i18n.share.russian}</label>
                    <label><input type="radio" name="collage-title" value="original">${i18n.share.original}</label>
                </fieldset>
            </div>
        </details>
        <details class="settings-subgroup collage-palette-group" data-share-group="palette" open>
            ${panelSummary(3, i18n.share.palette)}
            <fieldset class="collage-palettes" aria-label="${i18n.share.palette}"></fieldset>
        </details>
        ${filters}
        <details class="settings-subgroup collage-tags" data-share-group="categories" open hidden>
            ${panelSummary(3, i18n.share.selectCategories)}
            ${renderStatusMessage({})}
            <details class="filter-group" data-share-group="categories-genre">${panelSummary(4, i18n.media.genres)}<div class="collage-tag-list" data-kind="genre"></div></details>
            <details class="filter-group" data-share-group="categories-theme">${panelSummary(4, i18n.media.themes)}<div class="collage-tag-list" data-kind="theme"></div></details>
        </details>
        ${downloadSettings()}
    </form>`;
}

/** Сохраняет порядок миниатюр при смене формата. */
export function paletteOptions(selected: Palette['name']): string {
    return palettes.map(({ name, paper, ink, accent, line }, index) => {
        return `<label style="--paper:${paper};--ink:${ink};--tone:${accent};--rule:${line}">
            <input type="radio" name="palette" value="${index}" ${name === selected ? 'checked' : ''}>
            <span aria-hidden="true">01</span>${[i18n.share.cobalt, i18n.share.paper, i18n.media.classic, i18n.share.lilac][index]}
        </label>`;
    }).join('');
}

/** Пустая строка — ручной заголовок без шапки, null — автоматический заголовок. */
export function readSettings(form: HTMLFormElement, heading: HTMLInputElement): FormatSettings {
    const fields = new FormData(form);
    return {
        heading: heading.dataset.edited ? heading.value : null,
        filters: readCollageFilters(fields),
        original: fields.get('collage-title') === 'original',
        tierLimit: Number(fields.get('tier-count')),
        opinionColumns: fields.get('opinion-count') === '5' ? 5 : 3,
    };
}

export function restoreSettings(form: HTMLFormElement, saved: FormatSettings): void {
    form.querySelector<HTMLInputElement>('[name="tier-count"]')!.value = String(saved.tierLimit);
    form.querySelector<HTMLSelectElement>('[name="opinion-count"]')!.value = String(saved.opinionColumns);
    form.querySelector<HTMLInputElement>(`[name="collage-title"][value="${saved.original ? 'original' : 'russian'}"]`)!.checked = true;
    for (const [key, values] of Object.entries(saved.filters)) {
        const selected = new Set<string>(values);
        for (const input of form.querySelectorAll<HTMLInputElement>(`[name="collage-${key}"]`)) {
            input.checked = selected.has(input.value);
        }
    }
}

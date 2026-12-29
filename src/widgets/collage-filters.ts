import { tagOptions } from '../entities/collection/genres';
import type { ListMedia, Work } from '../entities/collection/model';
import { ERAS, ERA_LABELS, matchesEra, POPULARITY_LABELS } from '../entities/collection/popularity';
import { presetGroup, type ClassifiedTitle, type CollagePreset } from '../features/collection/collage-presets';
import type { KindFilter } from '../features/selection/filters';
import { escapeHtml } from '../shared/lib/escape-html';
import { renderButton } from '../shared/ui/button';
import { renderInput } from '../shared/ui/input';
import { panelSummary } from './panel-group-toggle';
import { kindFilterOptions } from './settings/settings-panel';

interface FilterableTitle extends ClassifiedTitle, Pick<Work, 'genres' | 'themes'> {
    kind: KindFilter;
    year: number;
}

type FilterGroup = 'kind' | 'era' | 'popularity' | 'genre' | 'theme';

/** Предлагает жанры и темы только из текущего рейтинга. */
export function collageFilters(ranked: readonly FilterableTitle[], media: ListMedia, canRefresh: boolean): string {
    const dated = ranked.some(item => item.year > 0);
    const counted = ranked.some(item => item.popularity);
    const coverageHint = canRefresh ? 'Нет данных об охвате. Обнови список на странице «Набор».'
        : 'В рейтинге нет данных об охвате Shikimori.';
    const reset = renderButton({ label: 'Сбросить', variant: 'text', attributes: { 'data-reset-collage-filters': '' } });
    return `<details class="settings-subgroup filter-section collage-filters" open>
        ${panelSummary(3, 'Фильтры', '<span aria-live="polite"></span>' + reset)}
        <div class="filter-section-content">
            ${group('kind', 'Тип произведения', kindFilterOptions(media))}
            ${group('era', 'Период выпуска', dated ? Object.entries(ERA_LABELS) : [], 'Годы выпуска неизвестны.')}
            ${group('popularity', 'Популярность', counted ? Object.entries(POPULARITY_LABELS) : [], coverageHint)}
            <div class="collage-tag-status small muted" hidden>
                <span role="status"></span>
                ${renderButton({ label: 'Отменить загрузку', variant: 'text', attributes: { 'data-action': 'cancel-import' } })}
            </div>
            ${group('genre', 'Жанры', tagOptions(ranked, 'genre').map(tag => [tag.id, tag.name]))}
            ${group('theme', 'Темы', tagOptions(ranked, 'theme').map(tag => [tag.id, tag.name]))}
        </div>
    </details>`;
}

/** Нативные поля попадают в черновик формата вместе с остальными настройками. */
function group(key: FilterGroup, label: string, options: [string, string][], empty = label + ' пока недоступны.'): string {
    const action = options.length && key !== 'era' ? renderButton({
        label: 'Выбрать всё', variant: 'text', attributes: { 'data-select-collage-group': label },
    }) : '';
    const allEras = key === 'era' && options.length
        ? '<label class="filter-option binary"><input type="checkbox" data-all-eras>Все периоды</label>' : '';
    return `<details class="filter-group collage-${key}">
        ${panelSummary(4, label, action)}
        <div class="filter-options">${allEras}${options.length ? options.map(([value, caption]) =>
            `<label class="filter-option binary">${renderInput({
                type: 'checkbox', name: 'collage-' + key, value, checked: false,
            })}${key === 'popularity' ? '<span class="collage-count"></span>' : ''}<span>${escapeHtml(caption)}</span></label>`
        ).join('') : `<p class="small muted">${escapeHtml(empty)}</p>`}</div>
    </details>`;
}

/** Сбрасывает только фильтры, сохраняя заголовок, палитру и параметры формата. */
export function bindCollageFilters(settings: HTMLFormElement, update: () => void): void {
    const filters = settings.querySelector<HTMLElement>('.collage-filters')!;
    filters.querySelector<HTMLButtonElement>('[data-reset-collage-filters]')!.onclick = () => {
        for (const input of filters.querySelectorAll('input')) input.checked = false;
        update();
    };
    for (const button of filters.querySelectorAll<HTMLButtonElement>('[data-select-collage-group]')) {
        const inputs = [...button.closest('details')!.querySelectorAll('input')];
        button.onclick = () => {
            const select = !inputs.every(input => input.checked);
            for (const input of inputs) input.checked = select;
            update();
        };
    }
    const allEras = filters.querySelector<HTMLInputElement>('[data-all-eras]');
    if (allEras) allEras.oninput = () => {
        for (const input of filters.querySelectorAll<HTMLInputElement>('[name="collage-era"]')) input.checked = false;
    };
}

/** Внутри группы достаточно одного совпадения, между группами нужны все. */
export function filterCollageTitles<T extends FilterableTitle>(
    settings: HTMLFormElement, options: FormData, ranked: readonly T[], preset?: CollagePreset,
) {
    const selected = (group: FilterGroup) => new Set(options.getAll('collage-' + group).map(String));
    const kinds = selected('kind');
    const genres = selected('genre');
    const themes = selected('theme');
    const eras = ERAS.filter(key => options.getAll('collage-era').includes(key));
    const all = !eras.length || eras.length === ERAS.length;
    const group = settings.querySelector<HTMLElement>('.collage-popularity')!;
    group.hidden = preset === 'taste';
    const popularity = selected('popularity');
    if (group.hidden) popularity.clear();
    const counts = new Map<string, number>();
    const filtered = ranked.filter(item => {
        if (kinds.size && !kinds.has(item.kind)) return false;
        if (genres.size && !item.genres?.some(tag => genres.has(tag.id))) return false;
        if (themes.size && !item.themes?.some(tag => themes.has(tag.id))) return false;
        if (!matchesEra(item.year, eras)) return false;
        if (preset && !presetGroup(preset, item)) return false;
        if (item.popularity) counts.set(item.popularity, (counts.get(item.popularity) ?? 0) + 1);
        return !popularity.size || !!item.popularity && popularity.has(item.popularity);
    });

    for (const input of group.querySelectorAll('input')) {
        input.nextElementSibling!.textContent = String(counts.get(input.value) ?? 0);
    }
    const allEras = settings.querySelector<HTMLInputElement>('[data-all-eras]');
    if (allEras) allEras.checked = all;
    for (const button of settings.querySelectorAll<HTMLButtonElement>('[data-select-collage-group]')) {
        const active = !button.closest('details')!.querySelector('input:not(:checked)');
        const action = active ? 'Убрать всё' : 'Выбрать всё';
        button.textContent = action;
        button.setAttribute('aria-label', action + ': ' + button.dataset.selectCollageGroup);
    }
    settings.querySelector('.collage-filters summary span')!.textContent = `${filtered.length} из ${ranked.length}`;
    const selectionKey = JSON.stringify([all ? [] : eras, [...popularity], [...kinds], [...genres], [...themes]]);
    return { filtered, selectionKey };
}

import { i18n, format } from '../../shared/i18n/i18n';
import type { ListMedia } from '../../entities/work/model';
import { ERAS } from '../../entities/classification/popularity';
import { ALL_ERAS_LABEL, workFilterGroups, type WorkFilterGroup, type WorkFilters } from '../../entities/classification/filters';
import type { FilterableTitle, filterCollageTitles } from '../../features/share/collage-selection';
import { groupActionLabel, renderCheckboxGroup } from '../../shared/ui/checkbox-group';
import { renderButton } from '../../shared/ui/button';
import { panelSummary } from '../panel/group-toggle';

/** Предлагает жанры и темы только из текущего рейтинга. */
export function collageFilters(ranked: readonly FilterableTitle[], media: ListMedia, canRefresh: boolean): string {
    const groups = workFilterGroups(media, ranked, {
        era: ranked.some(item => item.year > 0), popularity: ranked.some(item => item.popularity),
    });
    const coverageHint = canRefresh ? i18n.share.refreshReach
        : i18n.share.missingReach;
    const tagStatus = `<div class="collage-tag-status small muted" data-collage-tag-status hidden>
        <span role="status"></span>
        ${renderButton({ label: i18n.import.cancelDownload, variant: 'text', attributes: { 'data-action': 'cancel-import' } })}
    </div>`;
    const reset = renderButton({ label: i18n.settings.reset, variant: 'text', attributes: { 'data-reset-collage-filters': '' } });
    return `<details class="settings-subgroup filter-section collage-filters" data-share-group="filters" open>
        ${panelSummary(3, i18n.settings.filters, '<span aria-live="polite"></span>' + reset)}
        <div class="filter-section-content">
            ${groups.map(({ key, label, options }) => {
                const empty = key === 'era' ? i18n.share.releaseYearsUnknown : key === 'popularity' ? coverageHint : undefined;
                return (key === 'genre' ? tagStatus : '') + group(key, label, options, empty);
            }).join('')}
        </div>
    </details>`;
}

/** Нативные поля попадают в черновик формата вместе с остальными настройками. */
function group(key: WorkFilterGroup, label: string, options: [string, string][], empty = format(i18n.settings.unavailable, { label })): string {
    const allEras = key === 'era' && options.length
        ? [{ caption: ALL_ERAS_LABEL(), checked: false, attributes: { 'data-all-eras': '' } }] : [];
    const { actionMarkup, optionsMarkup } = renderCheckboxGroup({
        label, empty, countClass: key === 'popularity' ? 'collage-count' : undefined,
        ...(key === 'era' ? {} : { action: { 'data-select-collage-group': label } }),
        options: [...allEras, ...options.map(([value, caption]) => ({
            caption, name: 'collage-' + key, value, checked: false,
        }))],
    });
    return `<details class="filter-group collage-${key}" data-share-group="filter-${key}"${key === 'genre' || key === 'theme' ? ' data-collage-tags' : ''}>
        ${panelSummary(4, label, actionMarkup)}
        ${optionsMarkup}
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

/** Читает только поля фильтров текущего формата. */
export function readCollageFilters(options: FormData): WorkFilters {
    const selected = (key: WorkFilterGroup) => new Set(options.getAll('collage-' + key).map(String));
    const eras = selected('era');
    return {
        kind: selected('kind'), era: ERAS.filter(key => eras.has(key)), popularity: selected('popularity'),
        genre: selected('genre'), theme: selected('theme'),
    };
}

/** Синхронизирует подписи и счётчики, не меняя сохранённые значения скрытых полей. */
export function updateCollageFilters(settings: HTMLFormElement, result: ReturnType<typeof filterCollageTitles>): void {
    const group = settings.querySelector<HTMLElement>('.collage-popularity')!;
    group.hidden = result.hidePopularity;
    for (const input of group.querySelectorAll('input')) {
        input.nextElementSibling!.textContent = String(result.counts.get(input.value) ?? 0);
    }
    const allEras = settings.querySelector<HTMLInputElement>('[data-all-eras]');
    if (allEras) allEras.checked = result.allEras;
    for (const button of settings.querySelectorAll<HTMLButtonElement>('[data-select-collage-group]')) {
        const active = !button.closest('details')!.querySelector('input:not(:checked)');
        const action = groupActionLabel(active);
        button.textContent = action;
        button.setAttribute('aria-label', action + ': ' + button.dataset.selectCollageGroup);
    }
    settings.querySelector('.collage-filters summary span')!.textContent = format(i18n.share.filteredCount, { shown: result.filtered.length, total: result.total });
}

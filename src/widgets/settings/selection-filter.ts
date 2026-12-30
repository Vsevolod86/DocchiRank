import { i18n, format } from '../../shared/i18n/i18n';
import type { FilterMode } from '../../features/selection/filters';

const states = {
    neutral: { get current() { return i18n.settings.allTitles; }, get next() { return i18n.settings.showSelectedOnly; }, checked: 'false', path: '' },
    include: { get current() { return i18n.settings.selectedOnly; }, get next() { return i18n.settings.showUnselectedOnly; }, checked: 'true', path: 'm4 10 4 4 8-8' },
    exclude: { get current() { return i18n.settings.unselectedOnly; }, get next() { return i18n.settings.showAll; }, checked: 'mixed', path: 'm5 5 10 10M15 5 5 15' },
};

/** Показывает текущее условие выборки и действие следующего нажатия. */
export function selectionFilterToggle(mode: FilterMode, disabled = false): string {
    const { current, next, checked, path } = states[mode];
    const description = format(i18n.settings.selectionClickTo, { current, next });
    const mark = path
        ? `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`
        : '';
    return `<button type="button" class="filter-option ternary ${mode}" data-action="cycle-filter" data-filter-group="selection" data-filter-value="selected"
    role="checkbox" aria-checked="${checked}" aria-label="${description}" title="${description}" ${disabled ? 'disabled' : ''}>
    <span class="filter-flag" aria-hidden="true">${mark}</span><span>${i18n.settings.selected}</span>
  </button>`;
}

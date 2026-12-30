import { i18n, format } from '../../shared/i18n/i18n';
import { statusLabels, WORK_DISPLAY_FIELDS, type WorkDisplayFields } from '../../entities/work/presentation';
import { LIST_STATUSES } from '../../entities/work/list-entry';
import type { Collection } from '../../entities/collection/model';
import { ALL_ERAS_LABEL, workFilterGroups } from '../../entities/classification/filters';
import { GROUP_DISPLAYS } from '../../features/comparison/group-display';
import type { GroupDisplay } from '../../features/comparison/group-display';
import type { BinaryFilterGroup, DisplayFilters } from '../../features/selection/filters';
import { LIST_SORTS } from '../../features/selection/list-order';
import type { ListSort } from '../../features/selection/list-order';
import { renderCheckboxGroup } from '../../shared/ui/checkbox-group';
import { renderButton } from '../../shared/ui/button';
import { renderInput } from '../../shared/ui/input';
import { renderSelect } from '../../shared/ui/select';
import { panelGroupToggle, panelSection } from '../panel/group-toggle';
import type { PanelGroup } from '../panel/group-toggle';
import { scoreFilter } from './score-filter';
import { selectionFilterToggle } from './selection-filter';

/** Настройки боковой панели, включая тройной фильтр отметки выбора. */
export interface SettingsOptions {
    collapsedGroups: Readonly<Record<PanelGroup, boolean>>;
    displayFields: Readonly<WorkDisplayFields>;
    showCommonTags?: boolean;
    groupDisplay?: GroupDisplay;
    filters: DisplayFilters;
    listSort: ListSort;
    loading: boolean;
}

/** Объединяет подразделы настроек под одним сворачиваемым заголовком. */
export function settingsPanel(state: SettingsOptions, selection?: Pick<Collection, 'media' | 'works'>): string {
    return panelSection({
        group: 'settings', label: i18n.navigation.settings, headingId: 'settings-heading',
        className: 'panel-section panel-settings', contentClass: 'settings-subgroups',
        collapsed: state.collapsedGroups.settings, ...(selection ? {} : { singleChild: 'display' }),
        contentMarkup: displaySettings(state) + (selection ? listSortControls(state) + filterControls(state, selection) : ''),
    });
}

/** Показывает одинаковые настройки содержимого карточек на двух этапах. */
function displaySettings(state: SettingsOptions): string {
    return panelSection({
        group: 'display', level: 3, label: i18n.settings.display, headingId: 'display-settings-heading',
        className: 'settings-subgroup display-settings', collapsed: state.collapsedGroups.display,
        contentMarkup: `${WORK_DISPLAY_FIELDS().map(([key, caption]) => `<label>${renderInput({
              type: 'checkbox', name: 'display-field', value: key, checked: state.displayFields[key], disabled: state.loading,
          })}${caption}</label>`).join('')}
          ${state.showCommonTags === undefined ? '' : `<label>${renderInput({
              type: 'checkbox', name: 'show-common-tags', checked: state.showCommonTags, disabled: state.loading,
          })}${i18n.settings.commonTags}</label>`}
          ${state.groupDisplay ? groupDisplayOptions(state.groupDisplay, state.loading) : ''}`,
    });
}

/** Показывает способы отображения группы в общем раскрывающемся списке. */
function groupDisplayOptions(selected: GroupDisplay, disabled: boolean): string {
    return `<label class="group-display-select">${i18n.settings.groupDisplay}${renderSelect({
        name: 'comparison-group-display', value: selected, disabled, appearance: 'outlined',
        options: GROUP_DISPLAYS.map(({ key, label }) => ({ value: key, label })),
    })}</label>`;
}

/** Сохраняет группы условий внутри общего подраздела фильтров. */
function filterControls(state: SettingsOptions, collection: Pick<Collection, 'media' | 'works'>): string {
    const media = collection.media;
    const statuses = statusLabels(media);
    const groups = workFilterGroups(media, collection.works, {
        era: true, popularity: collection.works.some(work => work.completedCount !== undefined),
    });
    return panelSection({
        group: 'filters', level: 3, label: i18n.settings.filters, headingId: 'filter-panel-heading',
        className: 'settings-subgroup filter-section', contentClass: 'filter-section-content',
        collapsed: state.collapsedGroups.filters,
        actionsMarkup: renderButton({ label: i18n.settings.reset, variant: 'text', disabled: state.loading, attributes: { 'data-action': 'reset-filters' } }),
        contentMarkup: `<div class="selection-filter">${selectionFilterToggle(state.filters.selection, state.loading)}</div>
          ${filterGroup('status', i18n.animeCard.status, LIST_STATUSES.map(value => [value, statuses[value]]), state)}
          ${groups.map(({ key, label, options }) => filterGroup(key, label, options, state)).join('')}
          ${scoreFilter(state.filters.score, state.collapsedGroups.score, state.loading)}`,
    });
}

/** Показывает один ключ сортировки и независимый переключатель обратного направления. */
function listSortControls(state: SettingsOptions): string {
    const arrow = state.listSort.reversed ? 'M6 20V4m-3 3 3-3 3 3' : 'M6 4v16m-3-3 3 3 3-3';
    return `<section class="settings-subgroup sort-group ${state.collapsedGroups.sort ? 'is-collapsed' : ''}" aria-labelledby="list-sort-label">
    <div class="panel-section-heading"><h3 id="list-sort-label">${panelGroupToggle('sort', i18n.settings.sortBy, state.collapsedGroups.sort)}</h3>
      <button type="button" class="sort-direction" data-action="reverse-list-sort" aria-label="${i18n.settings.reverseSortOrder}" aria-pressed="${state.listSort.reversed}" title="${state.listSort.reversed ? i18n.settings.restoreNormalOrder : i18n.settings.reverseOrder}" ${state.loading ? 'disabled' : ''}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${arrow}M13 6h8M13 12h6M13 18h4"/></svg>
      </button></div>
    <div id="panel-sort-options" class="sort-options" role="radiogroup" aria-labelledby="list-sort-label" ${state.collapsedGroups.sort ? 'hidden' : ''}>${LIST_SORTS.map(option => `<label>${renderInput({
        type: 'radio', name: 'title-sort', value: option.key, checked: state.listSort.key === option.key, disabled: state.loading,
    })}${option.label}</label>`).join('')}</div>
  </section>`;
}

/** Показывает сворачиваемую группу бинарных условий, сохраняя их значения. */
function filterGroup(group: BinaryFilterGroup, label: string, options: [string, string][], state: SettingsOptions): string {
    const conditions: Record<string, boolean> = state.filters[group];
    const active = options.some(([value]) => conditions[value]);
    const allActive = options.every(([value]) => conditions[value]);
    const collapsed = state.collapsedGroups[group];
    const values: [string, string][] = group === 'era' && options.length ? [['all', ALL_ERAS_LABEL()], ...options] : options;
    const { actionMarkup, optionsMarkup } = renderCheckboxGroup({
        id: `panel-${group}-options`, hidden: collapsed, label, disabled: state.loading,
        empty: group === 'popularity' ? i18n.settings.noShikimoriReachData : format(i18n.settings.unavailable, { label }),
        ...(group === 'era' ? {} : { action: {
            'data-action': 'select-filter-group', 'data-filter-group': group,
            title: allActive ? i18n.settings.disableAllOptionsInGroup : i18n.settings.enableAllOptionsInGroup,
        } }),
        options: values.map(([value, caption]) => {
            const reset = group === 'era' && value === 'all';
            const checked = reset ? !active || allActive : !!conditions[value];
            const current = checked ? i18n.settings.enabled : active ? i18n.settings.unselected : i18n.settings.unrestrictedGroup;
            const name = reset ? caption : `${label}: ${caption}`;
            return {
                caption, checked,
                description: format(i18n.settings.clickTo, { name, current, action: checked ? i18n.settings.disable : i18n.settings.enable }),
                attributes: { 'data-action': 'cycle-filter', 'data-filter-group': group, 'data-filter-value': value },
            };
        }),
    });
    return `<section class="filter-group" aria-labelledby="filter-${group}-label">
        <div class="panel-section-heading"><h4 id="filter-${group}-label">${panelGroupToggle(group, label, collapsed)}</h4>${actionMarkup}</div>
        ${optionsMarkup}
    </section>`;
}

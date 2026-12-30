import { escapeHtml } from '../../shared/lib/escape-html';
import { renderIcon } from '../../shared/ui/icon';
import { renderCollapsibleSection, renderSectionToggle, type CollapsibleSectionOptions } from '../../shared/ui/collapsible-section';

/** Группы, которые можно независимо сворачивать в боковой панели. */
export type PanelGroup = 'status' | 'kind' | 'era' | 'popularity' | 'genre' | 'theme' | 'score' | 'sort' | 'settings' | 'display' | 'filters' | 'history' | 'distribution' | 'statistics'
    | 'ratingChart' | 'statisticsTop' | 'moreGenres' | 'moreThemes';

const chevron = renderIcon('chevronDownSmall');

/** Оформляет нативную раскрывающуюся секцию так же, как группы боковой панели. */
export function panelSummary(level: 2 | 3 | 4, label: string, actions = ''): string {
    return `<summary class="panel-section-heading">
        <h${level} class="panel-group-toggle">${chevron}${escapeHtml(label)}</h${level}>${actions}
    </summary>`;
}

interface PanelSectionOptions extends Omit<CollapsibleSectionOptions, 'attributes' | 'controls'> {
    group: PanelGroup;
    singleChild?: PanelGroup;
}

function toggleAttributes(group: PanelGroup, singleChild?: PanelGroup) {
    return { 'data-action': 'toggle-panel-group', 'data-panel-group': group, 'data-expand-group': singleChild };
}

/** Связывает группу панели с её содержимым и дополнительными действиями. */
export function panelSection({ group, singleChild, ...options }: PanelSectionOptions): string {
    return renderCollapsibleSection({
        ...options, controls: `panel-${group}-options`, attributes: toggleAttributes(group, singleChild),
    });
}

/** У вложенных групп статистики две копии, их содержимое полностью удаляется при сворачивании. */
export function panelGroupToggle(group: PanelGroup, label: string, collapsed: boolean): string {
    const attributes = toggleAttributes(group);
    if (group === 'ratingChart' || group === 'statisticsTop') return renderSectionToggle({ label, collapsed, attributes });
    return renderSectionToggle({ label, collapsed, attributes, controls: `panel-${group}-options` });
}

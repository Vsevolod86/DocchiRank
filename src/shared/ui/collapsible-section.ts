import { i18n } from '../i18n/i18n';
import { escapeHtml } from '../lib/escape-html';
import { renderAttributes, type ElementAttributes } from './attributes';
import { renderIcon } from './icon';

interface ToggleOptions {
  label: string;
  collapsed: boolean;
  controls?: string;
  attributes?: ElementAttributes;
}

export function renderSectionToggle({ label, collapsed, controls, attributes }: ToggleOptions): string {
  const attrs = renderAttributes({
    ...attributes, 'aria-expanded': String(!collapsed), 'aria-controls': controls,
    title: `${collapsed ? i18n.common.expand : i18n.common.collapse}: ${label}`,
  });
  return `<button type="button" class="panel-group-toggle"${attrs}>${renderIcon('chevronDownSmall')}<span>${escapeHtml(label)}</span></button>`;
}

export interface CollapsibleSectionOptions extends ToggleOptions {
  controls: string;
  headingId: string;
  className: string;
  level?: 2 | 3 | 4;
  actionsMarkup?: string;
  contentMarkup: string;
  contentClass?: string;
}

/** Дополнительные действия остаются доступны за пределами сворачиваемого блока. */
export function renderCollapsibleSection(options: CollapsibleSectionOptions): string {
  const { level = 2, headingId, className, controls, collapsed, actionsMarkup = '', contentMarkup, contentClass = '' } = options;
  const heading = escapeHtml(headingId);
  const attrs = renderAttributes({ id: controls, class: `panel-section-content ${contentClass}`.trim(), hidden: collapsed });
  return `<section class="${escapeHtml(className)}${collapsed ? ' is-collapsed' : ''}" aria-labelledby="${heading}">
    <div class="panel-section-heading"><h${level} id="${heading}">${renderSectionToggle(options)}</h${level}>${actionsMarkup}</div>
    <div${attrs}>${contentMarkup}</div>
  </section>`;
}

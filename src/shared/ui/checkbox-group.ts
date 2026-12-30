import { i18n } from '../i18n/i18n';
import { escapeHtml } from '../lib/escape-html';
import { renderAttributes, type ElementAttributes } from './attributes';
import { renderButton } from './button';
import { renderInput } from './input';

interface CheckboxOption {
  caption: string;
  checked: boolean;
  name?: string;
  value?: string;
  description?: string;
  attributes?: ElementAttributes;
}

interface CheckboxGroup {
  label: string;
  options: CheckboxOption[];
  empty: string;
  disabled?: boolean;
  action?: ElementAttributes;
  countClass?: string | undefined;
  id?: string;
  hidden?: boolean;
}

export function groupActionLabel(allChecked: boolean): string {
  return allChecked ? i18n.common.clearAll : i18n.common.selectAll;
}

/** Заголовок остаётся у секции или нативного summary, действие доступно и в свёрнутой группе. */
export function renderCheckboxGroup({ label, options, empty, disabled = false, action, countClass, id, hidden }: CheckboxGroup) {
  const allChecked = options.every(option => option.checked);
  const actionLabel = groupActionLabel(allChecked);
  const actionMarkup = options.length && action ? renderButton({
    label: actionLabel, variant: 'text', disabled,
    attributes: { ...action, 'aria-label': `${actionLabel}: ${label}` },
  }) : '';
  const count = countClass ? `<span class="${escapeHtml(countClass)}"></span>` : '';
  const items = options.map(({ caption, description, attributes, ...input }) => {
    const attrs = renderAttributes({ class: 'filter-option binary' + (disabled ? ' disabled' : ''), title: description });
    return `<label${attrs}>${renderInput({
      type: 'checkbox', ...input, disabled, attributes: { ...attributes, 'aria-label': description },
    })}${count}<span>${escapeHtml(caption)}</span></label>`;
  }).join('');
  const attrs = renderAttributes({ id, class: 'filter-options', hidden });
  const optionsMarkup = `<div${attrs}>${items || `<p class="muted small">${escapeHtml(empty)}</p>`}</div>`;
  return { actionMarkup, optionsMarkup };
}

import { escapeHtml } from '../lib/escape-html';
import { renderAttributes } from './attributes';
import type { ElementAttributes } from './attributes';

interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectGroup {
  label: string;
  options: readonly SelectOption[];
}

interface SelectProps {
  name?: string;
  value?: string | undefined;
  options: readonly (SelectOption | SelectGroup)[];
  appearance?: 'outlined';
  disabled?: boolean;
  autofocus?: boolean;
  attributes?: ElementAttributes;
}

/** Формирует нативный раскрывающийся список из переданных вариантов. */
export function renderSelect({ name, value, options, appearance, disabled, autofocus, attributes }: SelectProps): string {
  const markup = renderAttributes({
    ...attributes, name, disabled, autofocus, class: appearance ? `input-field input-field--${appearance}` : undefined,
  });
  return `<select${markup}>${options.map(item => 'options' in item
    ? `<optgroup label="${escapeHtml(item.label)}">${item.options.map(renderOption).join('')}</optgroup>`
    : renderOption(item)).join('')}</select>`;

  /** Одинаково отмечает выбранное значение внутри группы и вне её. */
  function renderOption(option: SelectOption): string {
    return `<option${renderAttributes({
      value: option.value, selected: option.value === value, disabled: option.disabled,
    })}>${escapeHtml(option.label)}</option>`;
  }
}

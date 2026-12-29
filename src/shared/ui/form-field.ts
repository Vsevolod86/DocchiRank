import { escapeHtml } from '../lib/escape-html';
import { renderAttributes, type ElementAttributes } from './attributes';

interface FormField {
  id: string;
  label: string;
  labelClass?: string;
  describedBy?: string;
  controlMarkup: (attributes: ElementAttributes) => string;
}

/** Передаёт полю тот же ID, что и подписи. Расположение подсказки задаёт форма. */
export function renderFormField({ id, label, labelClass, describedBy, controlMarkup }: FormField): string {
  const attrs = renderAttributes({ for: id, class: labelClass || undefined });
  return `<label${attrs}>${escapeHtml(label)}</label>${controlMarkup({ id, 'aria-describedby': describedBy })}`;
}

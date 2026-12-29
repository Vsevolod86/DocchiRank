import { escapeHtml } from '../lib/escape-html';
import { renderAttributes } from './attributes';

interface StatusMessage {
  id?: string;
  className?: string;
  title?: string;
  role?: 'status' | 'alert';
  hidden?: boolean;
  text?: string;
}

/** Сохраняет узел для обновления статуса, даже когда текст ещё не задан. */
export function renderStatusMessage({ id, className, title, role = 'status', hidden, text = '' }: StatusMessage): string {
  const attrs = renderAttributes({ id, class: className, role, title, hidden });
  return `<p${attrs}>${escapeHtml(text)}</p>`;
}

/** При обновлении без смены экрана объявляет пустую выборку как статус. */
export function renderEmptyState(text: string, announce = false): string {
  return announce ? renderStatusMessage({ className: 'empty-state', text })
    : `<p class="empty-state">${escapeHtml(text)}</p>`;
}

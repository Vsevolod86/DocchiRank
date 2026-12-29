import { renderAttributes } from './attributes';

interface BarChart<T> {
  className: string;
  description: string;
  bars: readonly T[];
  barMarkup: (bar: T, heightPercent: number) => string;
}

/** Масштабирует неотрицательные значения и сохраняет места для нулевых столбцов. */
export function renderBarChart<T extends { count: number }>({ className, description, bars, barMarkup }: BarChart<T>): string {
  const maximum = Math.max(1, ...bars.map(bar => bar.count));
  const attrs = renderAttributes({ class: className, role: 'img', 'aria-label': description });
  return `<figure${attrs}>${bars.map(bar => barMarkup(bar, 100 * bar.count / maximum)).join('')}</figure>`;
}

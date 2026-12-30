const icons = {
  close: { size: 24, stroke: 1.7, path: 'm6 6 12 12M18 6 6 18' },
  chevronDown: { size: 24, stroke: 2, path: 'm6 9 6 6 6-6' },
  chevronDownSmall: { size: 16, stroke: 1.8, path: 'm4 6 4 4 4-4' },
  chevronRight: { size: 16, stroke: 1.6, path: 'm6 3 5 5-5 5' },
} as const;

export type IconName = keyof typeof icons;

/** Декоративный значок. Доступное имя задаёт родительская кнопка. */
export function renderIcon(name: IconName, options: { size?: number; stroke?: number } = {}): string {
  const { size, stroke, path } = icons[name];
  const dimensions = options.size ? ` width="${options.size}" height="${options.size}"` : '';
  return `<svg viewBox="0 0 ${size} ${size}"${dimensions} fill="none" stroke="currentColor" stroke-width="${options.stroke ?? stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}

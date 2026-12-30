import { i18n } from '../../shared/i18n/i18n';
export const GROUP_DISPLAYS = [
    { key: 'representative', get label() { return i18n.comparison.onHover; } },
    { key: 'carousel', get label() { return i18n.comparison.carousel; } },
    { key: 'list', get label() { return i18n.comparison.list; } },
] as const;

/** Способ показа тайтлов, которые делят одно место в сравнении. */
export type GroupDisplay = typeof GROUP_DISPLAYS[number]['key'];

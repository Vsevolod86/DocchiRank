export const GROUP_DISPLAYS = [
    { key: 'representative', label: 'По наведению' },
    { key: 'carousel', label: 'Карусель' },
    { key: 'list', label: 'Список' },
] as const;

/** Способ показа тайтлов, которые делят одно место в сравнении. */
export type GroupDisplay = typeof GROUP_DISPLAYS[number]['key'];

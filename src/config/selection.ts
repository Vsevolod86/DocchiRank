/** Минимальный размер набора для сравнения. */
export const MIN_COMPARISON_TITLES = 2;

/** Рекомендуемый верхний размер набора для первого сравнения. */
export const FIRST_SELECTION_RECOMMENDED_SIZE = 50;

/** Фильтры, которые применяются при первом открытии набора. */
export const SELECTION_DEFAULTS = {
    statuses: ['completed', 'rewatching'], // Просмотрено и пересматриваю. Пустой массив включает все статусы.
    kinds: { // Пустой массив включает все типы выбранной категории.
        anime: ['tv', 'movie', 'ona', 'ova', 'special', 'tv_special'], // Сериал, фильм, ONA, OVA, спецвыпуск и ТВ-спецвыпуск.
        manga: [],
    },
    score: { min: 1, max: 10, unratedOnly: false }, // Границы личной оценки и флаг «Только без оценки».
    selection: 'neutral', // neutral — все тайтлы, include — отмеченные, exclude — неотмеченные.
} as const;

/** Параметры сравнения итоговых оценок с оценками сообщества. */
export const CLASSIFICATION_SETTINGS = {
    low: { user: -0.55, community: -0.35 }, // Включительные границы в стандартных отклонениях.
    high: 0.7,
    tagWeight: 25, // Вес общего среднего при сглаживании жанров и тем.
    alpha: 0.75, // Степень влияния числа оценок в каталоге Shikimori.
} as const;

/** Сглаживание в статистике рейтинга независимо от классификации коллажей. */
export const RATING_STATISTICS_TAG_WEIGHT = 5;

/** Общие перцентили и вес года выпуска в процентах для всех коллекций. */
export const POPULARITY_SETTINGS = {
    minLists: 100, // Отбор опорного каталога при сборке таблицы охватов.
    oldFrom: 2000,
    newFrom: 2022,
    nicheP: 30,
    popularP: 80,
    oldWeight: 25,
    newWeight: 75,
    radius: 1, // Соседние годы с каждой стороны в пределах эпохи.
} as const;

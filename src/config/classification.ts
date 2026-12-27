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

/** Вес личной σ в S и A или популярности в остальных тирах. Остальной вес даёт позиция. */
export const TIER_COVER_SETTINGS = {
    weight: { S: 0.8, A: 0.6, B: 0.6, C: 0.6, D: 0.6, F: 0.8 },
    franchisePenalty: 0.15,
    minSizeForHalving: 16,
} as const;

/** В «Жанрах и темах» остальной вес даёт место внутри категории. */
export const CATEGORY_COVER_SETTINGS = {
    personalWeight: 0.7,
    franchisePenalty: 0.1,
} as const;

/** Условия допуска в σ и относительные веса для «Моего вкуса» и «Вопреки обществу». */
export const PRESET_COVER_SETTINGS = {
    limits: {
        favorite: 0.5, agreement: 0,
        cool: 0.2, loveGap: 1.05,
        dislike: 0.4, acclaim: 0.5, dislikeGap: 1.25,
    },
    popular: { personal: 50, position: 20, community: 20, reach: 10 },
    niche: { personal: 55, position: 30, rarity: 15 },
    contrast: { distance: 60, balance: 20, position: 10, reach: 10 },
    franchisePenalty: 0.1,
} as const;

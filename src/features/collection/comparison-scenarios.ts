export const COMPARISON_SCENARIOS = [
    { key: 'new', title: 'Создать с нуля', description: 'Выбери тайтлы и построй их порядок по своим предпочтениям.' },
    { key: 'add', title: 'Пополнить рейтинг', description: 'Выбери тайтлы, которых ещё нет в рейтинге. Порядок между уже размещёнными сохранится.' },
    { key: 'review', title: 'Пересмотреть места', description: 'Определи новые места для выбранных тайтлов из рейтинга. Порядок между остальными сохранится.' },
] as const;

export type ComparisonScenario = typeof COMPARISON_SCENARIOS[number]['key'];

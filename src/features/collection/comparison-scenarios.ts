export const COMPARISON_SCENARIOS = [
    { key: 'new', title: 'Создать с нуля', description: 'Выбери тайтлы и построй их порядок по своим предпочтениям.' },
    { key: 'add', title: 'Пополнить рейтинг', description: 'Добавь в рейтинг тайтлы без своей оценки. Остальные сохранят порядок.' },
    { key: 'review', title: 'Пересмотреть места', description: 'Выбери тайтлы из текущего рейтинга и заново определи их места.' },
] as const;

export type ComparisonScenario = typeof COMPARISON_SCENARIOS[number]['key'];

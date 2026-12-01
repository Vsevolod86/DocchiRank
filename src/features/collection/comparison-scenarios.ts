export const COMPARISON_SCENARIOS = [
    { key: 'resume', title: 'Продолжить сравнение', description: 'Измени набор. Ответы по оставшимся тайтлам сохранятся.' },
    { key: 'new', title: 'Создать с нуля', description: 'Выбери тайтлы и построй их порядок по своим предпочтениям.' },
    { key: 'genre', title: 'По жанрам', description: 'Выбери жанр и составь для него отдельный рейтинг.' },
] as const;

export type ComparisonScenario = typeof COMPARISON_SCENARIOS[number]['key'];

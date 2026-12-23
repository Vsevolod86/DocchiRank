export const COMPARISON_SCENARIOS = [
    { key: 'resume', title: 'Продолжить сравнение', description: 'Измени набор. Ответы по оставшимся тайтлам сохранятся.' },
    { key: 'new', title: 'Создать с нуля', description: 'Сравни тайтлы между собой и получи оценки на основе своих предпочтений.' },
    { key: 'tag', title: 'По жанру или теме', description: 'Выбери жанр или тему и составь отдельный рейтинг.' },
] as const;

export type ComparisonScenario = typeof COMPARISON_SCENARIOS[number]['key'];

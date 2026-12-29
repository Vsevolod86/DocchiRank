/** Настройки, с которыми открывается новая вкладка приложения. */
export const SCREEN_DEFAULTS = {
    cardLayout: 'compact', // compact — средние карточки, large — крупные, list — таблица.
    showCommonTags: true,
    groupDisplay: 'carousel', // carousel — карусель, list — мини-обложки, representative — просмотр наведением.
    displayFields: { // Какие поля показаны при открытии экранов.
        russianTitle: true,
        originalTitle: true,
        status: false,
        userScore: true, // Личная оценка из исходного списка.
        communityScore: true,
        shikimoriLink: true,
    },
    mobileResultUserScore: false, // Столбец «Старая» на узком экране результата.
    listSort: {
        key: 'alphabet', // alphabet, my-score, community-score или status.
        reversed: false,
    },
    statisticsTop: 'gains',
    collapsedGroups: { // true — подраздел свёрнут при открытии.
        status: false,
        kind: true, // Тип произведения.
        era: true, // Период выпуска.
        popularity: true, // Фильтр популярности.
        genre: true, // Фильтр жанров.
        theme: true, // Фильтр тем.
        score: true, // Фильтр личной оценки.
        sort: false,
        settings: true, // Общая панель настроек на сравнении и в результате.
        display: true, // Подраздел «Отображение».
        filters: false,
        history: true,
        distribution: false, // Распределение оценок на экране результата.
        statistics: false, // Изменения оценок на экране результата.
        ratingChart: false,
        statisticsTop: false,
        moreGenres: true, // По умолчанию видны только первые пять мест.
        moreThemes: true,
    },
    selectionSettingsCollapsed: false, // Состояние общей панели настроек на экране набора.
    scenario: 'new', // new — с нуля, tag — по жанру или теме.
    tagPickerOpen: false, // Список жанров и тем в карточке сценария.
    importMode: 'profile', // profile — по нику или ссылке, file — из JSON.
} as const;

export const DEFAULT_THEME: 'light' | 'dark' = 'light'; // Тема, пока в браузере нет сохранённого выбора.
export const DEFAULT_IMPORT_MEDIA = 'anime'; // Категория импорта по нику. manga — манга и ранобэ.

// Время в полях с суффиксом Ms указано в миллисекундах.
export const INTERFACE_TIMING = {
    groupCarouselMs: 2_500, // Время между сменами карточек группы.
    downloadNoticeMs: 5_000, // Длительность уведомления перед скачиванием оценок.
    downloadNoticeRepeatChance: 0.2, // Шанс повторного показа от 0 до 1. Первый показ гарантирован.
} as const;

export const COMPARISON_SWIPE = {
    tapSlopPx: 10, // После такого смещения касание считается перетаскиванием.
    minDistancePx: 32, // Минимальное горизонтальное смещение для смены обложки.
} as const;

/** Порог жеста и автопрокрутка при переносе оценки в таблице результата. */
export const RESULT_RATING_DRAG = {
    holdMs: 260, // Задержка до начала переноса при удержании на сенсорном экране.
    moveSlopPx: 8, // Смещение до старта мышью или отмены ещё не начавшегося удержания.
    scrollEdgePx: 52, // Ширина зоны автопрокрутки у вертикальных краёв.
    maxScrollPxPerFrame: 18, // Скорость автопрокрутки у самого края.
} as const;

// key — сочетание клавиш. label — его подпись в подсказке.
export const COMPARISON_KEYS = {
    left: { key: 'ArrowLeft', label: '←' },
    right: { key: 'ArrowRight', label: '→' },
    tie: { key: 'ArrowDown', label: '↓' }, // Ответ «Одинаково».
    skip: { key: 'Space', label: 'Пробел' },
    undo: { key: 'Control+Z', code: 'KeyZ', label: 'Ctrl+Z' }, // code привязывает отмену к физической клавише независимо от раскладки.
} as const;

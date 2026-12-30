import type { Work, ListMedia } from '../work/model';
import type { ListEntry } from '../work/list-entry';

/** Источник списка: профиль, JSON-выгрузка, восстановленная демонстрация или демоданные. */
export interface Profile {
    id: string;
    nickname: string;
    url: string | null;
    source: 'shikimori' | 'shikimori-json' | 'saved-selection' | 'demo';
}

/** Снимок одного исходного списка до выбора произведений для коллекции. */
export interface SourceSnapshot {
    media: ListMedia;
    profile: Profile;
    works: Work[];
    entries: ListEntry[];
}

import type { WorkFilters } from '../../entities/classification/filters';
import type { CollageLayout } from './collage-formats';
import type { TierLetter } from './tier-list';

/** Пока данные рейтинга те же, восстанавливаем всю сетку. При изменении сохраняем ручной выбор. */
interface SavedTags {
    source: string;
    cells: string[];
    titles: Map<string, { id: string; manual: boolean }>;
}

/** Видимый ряд привязан к результату автоподбора, а ручные позиции сохраняются и при изменении длины. */
export interface SavedTier {
    automatic: string[];
    visible: string[];
    manual: Map<number, string>;
}

/** В тематическом коллаже штраф за франшизу связывает все ряды одной раскладки. */
interface SavedPreset {
    source: string;
    visible: Map<string, string>;
    manual: Map<string, string>;
}

export interface FormatSettings {
    heading: string | null;
    filters: WorkFilters;
    original: boolean;
    tierLimit: number;
    opinionColumns: 3 | 5;
}

export interface FormatDraft extends FormatSettings {
    expanded: Map<string, boolean>;
    zoom: string;
    left: number;
    top: number;
}

export class ShareDraft {
    layout: CollageLayout = 'wide';
    readonly formats = new Map<CollageLayout, FormatDraft>();
    readonly tags = new Map<string, SavedTags>();
    readonly tierCounts = new Map<TierLetter, number>();
    readonly tierTitles = new Map<string, SavedTier>();
    readonly presetTitles = new Map<string, SavedPreset>();
}

/** Время жизни черновика ограничено открытым приложением и существованием рейтинга. */
export class ShareDrafts {
    private readonly drafts = new Map<string, ShareDraft>();

    forRating(id: string): ShareDraft {
        let draft = this.drafts.get(id);
        if (!draft) {
            draft = new ShareDraft();
            this.drafts.set(id, draft);
        }
        return draft;
    }

    forget(id: string): void {
        this.drafts.delete(id);
    }
}

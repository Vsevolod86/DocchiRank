import type { SortingSession } from '../sorting/session';
import type { RatingScale, RatingTransition } from '../rating/model';
import type { WorkId, WorkTag } from '../work/model';
import type { SourceSnapshot } from './list';

/** Ссылка на коллекцию для быстрого продолжения. */
export interface SavedSelection {
    collectionId: string;
}

/** Независимая коллекция одного профиля с выборкой, порядком и состоянием сортировки. */
export interface Collection extends SourceSnapshot {
    id: string;
    name: string;
    selectedIds: WorkId[];
    orderedIds: WorkId[];
    session: SortingSession | null;
    /** Отметки при последнем применении набора к сессии. */
    comparisonSelection: { ids: WorkId[]; scenario: 'new' | 'review' } | null;
    /** Набор, по которому назначены экспортируемые оценки. */
    ratingSetIds: WorkId[];
    /** Связывает отдельный рейтинг жанра или темы с общей коллекцией. */
    genreRanking?: { sourceCollectionId: string; genre: WorkTag };
    themeRanking?: { sourceCollectionId: string; theme: WorkTag };
    archivedSessions?: SortingSession[];
    ratings: RatingScale;
    ratingTransition?: RatingTransition;
}

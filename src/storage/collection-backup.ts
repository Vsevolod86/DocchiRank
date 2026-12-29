import { SORTING_SETTINGS } from '../config/sorting';
import { validateSourceSnapshot } from '../entities/collection/collection';
import type { Collection } from '../entities/collection/model';
import type { RatingScale, RatingTransition } from '../entities/rating/model';
import type { Score } from '../entities/work/list-entry';
import { RATING_THRESHOLDS, scaleToCutoffs } from '../entities/rating/ratings';
import { PairwiseSorterEngine } from '../entities/sorting/engine';
import { storedSortingSession } from '../entities/sorting/session';
import type { SortingSession, StoredSortingSession } from '../entities/sorting/session';
import { cacheSnapshot, validWorkTag, validSnapshot } from './snapshot';
import { BACKUP_SCHEMA_VERSION } from './backup';
import type { BackupFile } from './backup';

/** Сохраняет коллекцию с недавними действиями и сетевыми ссылками вместо изображений. */
export function serializeCollectionBackup(collection: Collection): string {
  return JSON.stringify(packCollection(copyCollectionForStorage(collection)), null, 2);
}

/** Проверяет резервную копию целиком; при ошибке не возвращает частично восстановленные данные. */
export function parseCollectionBackup(text: string): Collection {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('Не удалось прочитать JSON резервной копии.');
  }
  return readCollectionBackup(value);
}

/** Проверяет версию и содержимое уже разобранной резервной копии. */
export function readCollectionBackup(value: unknown): Collection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Неверный формат резервной копии DocchiRank.');
  const data = value as Record<string, unknown>;
  if (data.schemaVersion !== BACKUP_SCHEMA_VERSION) throw new Error('Эта версия резервной копии DocchiRank не поддерживается.');
  return validateCollection(data.collection, true);
}

/** Копирует проверенную коллекцию, исключая встроенные изображения из сохраняемого состояния. */
export function copyCollectionForStorage(collection: Collection): Collection {
  return validateCollection(collection);
}

/** Готовит проверенную коллекцию к записи, опуская порядок, если его можно восстановить. */
export function packCollection(collection: Collection): BackupFile {
  if (comparisonHistorySize(collection.session, collection.archivedSessions) > SORTING_SETTINGS.historyLimit) {
    throw new Error('Журнал коллекции превышает допустимый предел.');
  }
  const { session, archivedSessions, orderedIds, ...data } = collection;
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    collection: {
      ...data, session: session ? storedSortingSession(session) : null,
      ...(session ? {} : { orderedIds }),
      ...(archivedSessions ? { archivedSessions: archivedSessions.map(storedSortingSession) } : {}),
    },
  };
}

/** Считает записи журнала по текущей и архивным сессиям коллекции. */
function comparisonHistorySize(session: StoredSortingSession | null, archivedSessions: readonly StoredSortingSession[] = []): number {
  return (session?.history.length ?? 0)
    + archivedSessions.reduce((count, session) => count + session.history.length, 0);
}

/** Проверяет модель и выводит порядок из сессии в сокращённой копии. */
function validateCollection(value: unknown, stored = false): Collection {
  const data = value as Collection;
  // Внешние данные проверяем до очистки URL. У рабочей коллекции допустимы встроенные обложки.
  const snapshot = stored ? value : cacheSnapshot(data);
  if (!validSnapshot(snapshot)) throw new Error('Резервная копия содержит неверные данные списка.');
  if (typeof data.id !== 'string' || !data.id.trim() || typeof data.name !== 'string' || !data.name.trim()
    || !Array.isArray(data.selectedIds)) throw new Error('Неверное описание коллекции.');
  const source = stored ? cacheSnapshot(snapshot) : snapshot;
  const listed = validateSourceSnapshot(source, data.selectedIds);
  const session = data.session === null ? null : readSession(data.session, listed, stored);
  const sessionOrder = session?.progress.orderedIds;
  if (stored && session && 'orderedIds' in data) throw new Error('В резервной копии с сессией порядок восстанавливается из журнала.');
  const orderedIds = stored && sessionOrder ? sessionOrder : data.orderedIds;
  if (!Array.isArray(orderedIds) || !validIds(orderedIds, listed)) throw new Error('Установленный порядок содержит повторные или неизвестные ID.');
  if (!stored && sessionOrder && (sessionOrder.length !== orderedIds.length || sessionOrder.some((id, index) => id !== orderedIds[index]))) {
    throw new Error('Порядок коллекции не совпадает с состоянием сравнения.');
  }
  if (data.archivedSessions !== undefined && !Array.isArray(data.archivedSessions)) throw new Error('Неверный архив сессий.');
  const archivedSessions = data.archivedSessions?.map(value => readSession(value, listed, stored));
  if (comparisonHistorySize(session, archivedSessions) > SORTING_SETTINGS.historyLimit) {
    throw new Error('Журнал коллекции превышает допустимый предел.');
  }
  const sessionIds = [...(session ? [session] : []), ...(archivedSessions ?? [])].map(value => value.sessionId);
  if (new Set(sessionIds).size !== sessionIds.length) throw new Error('Сессии коллекции содержат повторные идентификаторы.');
  const comparisonSelection = readComparisonSelection(data.comparisonSelection, listed);
  if ((session === null) !== (comparisonSelection === null)) throw new Error('Снимок набора должен соответствовать сессии.');
  const ratingSetIds = data.ratingSetIds;
  if (!Array.isArray(ratingSetIds) || !validIds(ratingSetIds, listed)) {
    throw new Error('Неверный набор для экспорта оценок.');
  }
  const { genreRanking, themeRanking } = data;
  if (genreRanking !== undefined && themeRanking !== undefined
    || genreRanking !== undefined && !validTagRanking(genreRanking, genreRanking?.genre, data.id)
    || themeRanking !== undefined && !validTagRanking(themeRanking, themeRanking?.theme, data.id)) {
    throw new Error('Неверный рейтинг по жанру или теме.');
  }
  const ratings = readRatings(data.ratings, listed);
  const ratingTransition = data.ratingTransition === undefined ? undefined : readRatingTransition(data.ratingTransition, listed);
  if (!ratingTransition && session && session.progress.pendingIds.length === 0) {
    scaleToCutoffs(orderedIds.map(id => [id]), ratings);
  }
  return {
    ...source, id: data.id, name: data.name, selectedIds: [...data.selectedIds], orderedIds: [...orderedIds], session, ratings,
    comparisonSelection, ratingSetIds: [...ratingSetIds],
    ...(genreRanking ? { genreRanking: structuredClone(genreRanking) } : {}),
    ...(themeRanking ? { themeRanking: structuredClone(themeRanking) } : {}),
    ...(archivedSessions ? { archivedSessions } : {}),
    ...(ratingTransition ? { ratingTransition } : {}),
  };
}

/** Восстанавливает сессию через движок и проверяет наличие всех исходных произведений. */
function readSession(value: unknown, listed: Set<string>, stored: boolean): SortingSession {
  if (stored && value && typeof value === 'object' && 'progress' in value) {
    throw new Error('Развёрнутый снимок сравнения в резервной копии не поддерживается.');
  }
  const history = (value as { history?: unknown } | null)?.history;
  if (Array.isArray(history) && history.length > SORTING_SETTINGS.historyLimit) {
    throw new Error('Журнал коллекции превышает допустимый предел.');
  }
  const session = PairwiseSorterEngine.copyValidatedState(value);
  const ids = [...session.input.known.flat(), ...session.input.pending];
  if (ids.some(id => !listed.has(id))) throw new Error('Сессия ссылается на отсутствующее произведение.');
  return session;
}

/** Проверяет связь отдельного рейтинга с общим набором. */
function validTagRanking(value: { sourceCollectionId: string } | null, tag: unknown, currentId: string): boolean {
  return Boolean(value && typeof value === 'object' && typeof value.sourceCollectionId === 'string'
    && value.sourceCollectionId.trim() && value.sourceCollectionId !== currentId && validWorkTag(tag));
}

/** Проверяет отметки, с которыми началось или было продолжено сравнение. */
function readComparisonSelection(value: Collection['comparisonSelection'], listed: Set<string>): Collection['comparisonSelection'] {
  if (value === null) return null;
  if (!value || !Array.isArray(value.ids) || !validIds(value.ids, listed)
    || (value.scenario !== 'new' && value.scenario !== 'review')) {
    throw new Error('Неверный снимок набора для сравнения.');
  }
  return { ids: [...value.ids], scenario: value.scenario };
}

/** Проверяет уникальную последовательность ссылок на произведения списка. */
function validIds(value: unknown[], listed: Set<string>): value is string[] {
  return value.every(id => typeof id === 'string' && listed.has(id)) && new Set(value).size === value.length;
}

/** Проверяет сохранённые оценки и опоры независимо от незавершённого повторного размещения. */
function readRatings(value: unknown, listed: Set<string>): RatingScale {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Неверные данные оценок.');
  const scale = value as RatingScale;
  if (!(scale.topScore === null || scale.topScore === 10) || !Array.isArray(scale.boundaries)
    || scale.boundaries.length !== (scale.topScore === null ? 0 : RATING_THRESHOLDS.length)) {
    throw new Error('Неверные данные оценок.');
  }
  const boundaries = [...scale.boundaries].map((boundary, index) => {
    if (!boundary || boundary.scoreBelow !== RATING_THRESHOLDS[index]! - 1) throw new Error('Неверная оценка интервала.');
    if (boundary.aboveId !== null && !listed.has(boundary.aboveId)
      || boundary.belowId !== null && !listed.has(boundary.belowId)
      || boundary.aboveId !== null && boundary.aboveId === boundary.belowId) throw new Error('Неверные опоры интервала.');
    return { aboveId: boundary.aboveId, belowId: boundary.belowId, scoreBelow: boundary.scoreBelow };
  });
  return { topScore: scale.topScore, boundaries };
}

/** Проверяет снимок оценок до изменения порядка, не теряя неразрешённый выбор на границе. */
function readRatingTransition(value: unknown, listed: Set<string>): RatingTransition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Неверные данные переноса оценок.');
  const transition = value as RatingTransition;
  if (!transition.scores || typeof transition.scores !== 'object' || Array.isArray(transition.scores)
    || !Array.isArray(transition.changedIds) || !validIds(transition.changedIds, listed)
    || Object.entries(transition.scores).some(([id, score]) => !listed.has(id) || !validScore(score))) {
    throw new Error('Неверные оценки или ссылки при изменении порядка.');
  }
  return { scores: { ...transition.scores }, changedIds: [...transition.changedIds],
  };
}

/** Принимает только целочисленные оценки шкалы DocchiRank. */
function validScore(value: unknown): value is Score {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10;
}

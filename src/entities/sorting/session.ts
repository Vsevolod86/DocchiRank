/** Неизменяемые данные произведения в начале одного цикла сравнения. */
export interface Item {
  id: string;
  title: string;
  userScore: number | null;
  communityScore: number | null;
}

export type Answer = 'left' | 'right' | 'tie' | 'skip';

/** Готовые классы равных K и независимая неупорядоченная очередь N. */
export interface EngineInput { known: Item[][]; pending: Item[]; pendingGroups?: string[][] }

/** Готовая база, новые тайтлы, их очередь и подтверждённые группы без места в рейтинге. */
export interface SessionInput { known: string[][]; pending: string[]; queue: string[]; pendingGroups?: string[][] }

/** Идентификатор для воспроизводимой нумерации действий. */
export interface EngineOptions { sessionId?: string }

/** Запись недавнего действия с номером, общим для сессии. */
export interface SortingEvent {
  id: string;
  sequence: number;
  type: 'answer' | 'reuse' | 'undo' | 'revise';
  leftId: string | null;
  rightId: string | null;
  answer: Answer | null;
  targetEventId: string | null;
  affectedIds: string[];
}

/** ID двух тайтлов в показанной паре. */
export interface CurrentPair { leftId: string; rightId: string }

/** Параметры приостановленного поиска места вставки для проверки точного восстановления. */
export interface AlgorithmPosition {
  phase: 'hint' | 'gallop-left' | 'gallop-right' | 'binary' | 'done';
  orderedGroups: string[][];
  candidateId: string | null;
  lower: number;
  upper: number;
  probe: number;
  step: number;
}

/** Сериализуемый снимок состояния без генераторов, DOM и изменяемых ссылок. */
export interface SortingProgress {
  orderedIds: string[];
  pendingIds: string[];
  comparisonCount: number;
  orderedGroups: string[][];
  current: CurrentPair | null;
  position: AlgorithmPosition;
}

/** Состояние до недавнего журнала: отношения, точка перезапуска поиска и накопленные счётчики. */
export interface ComparisonCheckpoint {
  sequence: number;
  restart: number;
  comparisonCount: number;
  answers: [sequence: number, leftId: string, rightId: string, answer: Answer][];
}

/** Вход, контрольное состояние и журнал для воспроизведения сессии. */
export interface StoredSortingSession {
  schemaVersion: 2;
  algorithmVersion: 2;
  sessionId: string;
  input: SessionInput;
  replayAfter?: number; // Граница перенесённых ответов из старой сессии слияния.
  history: SortingEvent[];
  checkpoint?: ComparisonCheckpoint;
}

/** Рабочий снимок с вычисленным прогрессом для интерфейса. */
export interface SortingSession extends StoredSortingSession {
  progress: SortingProgress;
}

/** Оставляет в снимке вход, контрольное состояние и журнал. */
export function storedSortingSession({ progress, ...session }: SortingSession): StoredSortingSession {
  return session;
}

/** Точные счётчики пар и независимый служебный прогноз числа вопросов для интерфейса. */
export interface EngineView {
  current: CurrentPair | null;
  currentGroups: { left: string[]; right: string[] } | null;
  orderedGroups: string[][];
  pendingIds: string[];
  comparisonCount: number;
  directComparisonCount: number;
  comparisonTotal: number;
  comparisonUpperBound: number;
  inferredComparisonCount: number;
  canSkip: boolean;
  status: 'comparing' | 'complete';
  progressPercent: number;
  remainingEstimate: number;
  canUndo: boolean;
  activeAnswers: SortingEvent[];
}

/** Отказ применения противоречия с ID решений, которые можно явно пересмотреть. */
export interface MutationResult { ok: boolean; conflict?: { message: string; eventIds: string[] } }

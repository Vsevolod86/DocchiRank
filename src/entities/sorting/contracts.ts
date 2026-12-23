import { FORECAST_SETTINGS, INSERTION_SETTINGS, SORTING_SETTINGS } from '../../config/sorting';
import type { AlgorithmPosition, EngineInput, Item, ItemHint, SessionInput } from './session';

/** Фиксирует исходный порядок и очередь сравнений независимо от будущих оценок. */
export function normalizeSessionInput(input: EngineInput | SessionInput, random?: () => number): SessionInput {
  if (!input || typeof input !== 'object' || !('queue' in input)) {
    validateInput(input);
    const known = input.known.map(group => group.map(item => item.id));
    const pending = input.pending.map(item => item.id);
    validateInitialOpponents(input.initialOpponents, new Set(known.flat()), new Set(pending));
    return {
      known, pending,
      ...(input.initialOpponents ? { initialOpponents: { ...input.initialOpponents } } : {}),
      queue: insertionQueue(input.pending, random),
      hints: comparisonHints([...input.known.flat(), ...input.pending]),
    };
  }

  if (!Array.isArray(input.known) || !Array.isArray(input.pending) || !Array.isArray(input.queue)
    || [...input.known].some(group => !Array.isArray(group) || group.length === 0)) throw new Error('Неверные группы и очереди сравнения.');
  const ids = [...input.known.flatMap(group => [...group]), ...input.pending];
  const pending = new Set(input.pending);
  const queue = new Set(input.queue);
  if (ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length
    || input.queue.length !== pending.size || queue.size !== pending.size || [...queue].some(id => !pending.has(id))) {
    throw new Error('Повторный ID или несогласованная очередь сравнения.');
  }
  validateInitialOpponents(input.initialOpponents, new Set(input.known.flat()), pending);
  validateHints(input.hints, new Set(ids));
  return structuredClone({
    known: input.known, pending: input.pending, queue: input.queue,
    hints: input.hints,
    ...(input.initialOpponents ? { initialOpponents: input.initialOpponents } : {}),
  });
}

/** Отклоняет несогласованное разделение K/N, а не исправляет его молча. */
export function validateInput(value: unknown): asserts value is EngineInput {
  if (!value || typeof value !== 'object') throw new Error('Некорректные входные данные сортировки.');
  const input = value as EngineInput;
  if (!Array.isArray(input.known) || !Array.isArray(input.pending)) throw new Error('Нужны массивы K и N.');
  const ids = new Set<string>();
  const check = (item: Item): void => {
    if (!item || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)
      || typeof item.title !== 'string' || !item.title.trim()
      || !(item.userScore === null || Number.isInteger(item.userScore) && item.userScore >= 1 && item.userScore <= 10)
      || !validCommunityScore(item.communityScore) || item.franchise !== undefined && !validFranchise(item.franchise)) {
      throw new Error('Повторный или неверный ID, пустое название либо неверная оценка.');
    }
    if (item.tagIds !== undefined && !validTagIds(item.tagIds)) throw new Error('Неверные ID тегов.');
    ids.add(item.id);
  };
  for (const group of input.known) {
    if (!Array.isArray(group) || group.length === 0) throw new Error('Класс равных в K не может быть пустым.');
    group.forEach(check);
  }
  input.pending.forEach(check);
}

/** Проверяет, что стартовая пара связывает кандидата из очереди с тайтлом из готовой базы. */
function validateInitialOpponents(value: unknown, known: ReadonlySet<string>, pending: ReadonlySet<string>): void {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.entries(value).some(([candidate, opponent]) => !pending.has(candidate) || !known.has(opponent))) {
    throw new Error('Неверные стартовые пары сравнения.');
  }
}

/** Проверяет подсказки из сохранения до воспроизведения ответов. */
function validateHints(value: unknown, ids: ReadonlySet<string>): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.entries(value).some(([id, hint]) => !ids.has(id) || !Array.isArray(hint)
      || hint.length < 2 || hint.length > 3
      || !validCommunityScore(hint[0]) || !validFranchise(hint[1])
      || hint.length === 3 && (!validTagIds(hint[2]) || !hint[2].length || new Set(hint[2]).size !== hint[2].length))) {
    throw new Error('Неверные подсказки сравнения.');
  }
}

/** Проверяет диапазон оценки сообщества. */
function validCommunityScore(value: unknown): boolean {
  return value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10;
}

/** Принимает ключ франшизы или отсутствие франшизы. */
function validFranchise(value: unknown): boolean {
  return value === null || typeof value === 'string' && value.trim().length > 0;
}

/** Проверяет список непустых ID тегов, включая отсутствие пропусков в массиве. */
function validTagIds(value: unknown): value is string[] {
  return Array.isArray(value) && [...value].every(id => typeof id === 'string' && id.trim().length > 0);
}

/** Возвращает стабильный предварительный порядок без назначения отношений предпочтения. */
export function priorOrder(items: readonly Item[]): Item[] {
  return items.map(item => ({
    item,
    score: weightedHintScore(item) ?? 0,
  })).sort((a, b) => b.score - a.score || (b.item.communityScore ?? 0) - (a.item.communityScore ?? 0))
    .map(({ item }) => item);
}

/** Выбирает опоры из списка по оценкам и равномерно перемешивает оставшуюся очередь. */
export function insertionQueue(items: readonly Item[], random = Math.random): string[] {
  const size = items.length;
  const { queueAnchorThreshold, queueAnchorCount } = SORTING_SETTINGS;
  const ranked = size >= queueAnchorThreshold ? priorOrder(items) : [];
  const anchors = ranked.length === 0 ? [] : Array.from({ length: queueAnchorCount }, (_, i) =>
    ranked[Math.ceil((i + 1) * size / (queueAnchorCount + 2)) - 1]!);
  const anchored = new Set(anchors.map(item => item.id));
  const tail = items.filter(item => !anchored.has(item.id));
  for (let index = tail.length - 1; index > 0; index--) {
    const draw = random();
    if (!(draw >= 0 && draw < 1)) throw new Error('Случайное число должно быть в диапазоне от 0 до 1.');
    const picked = Math.floor(draw * (index + 1));
    [tail[index], tail[picked]] = [tail[picked]!, tail[index]!];
  }
  return [...anchors, ...tail].map(item => item.id);
}

/** Замораживает оценку для поиска, ключ франшизы и уникальные ID тегов. */
export function comparisonHints(items: readonly Item[]): Record<string, ItemHint> {
  const hints: [string, ItemHint][] = [];
  for (const item of items) {
    const score = weightedHintScore(item);
    const franchise = item.franchise ?? null;
    const tags = item.tagIds?.length ? [...new Set(item.tagIds)] : [];
    if (tags.length) hints.push([item.id, [score, franchise, tags]]);
    else if (score !== null || franchise !== null) hints.push([item.id, [score, franchise]]);
  }
  return Object.fromEntries(hints);
}

/** Смешивает доступные оценки, а при наличии лишь одной использует её целиком. */
function weightedHintScore({ userScore, communityScore }: Item): number | null {
  if (userScore === null) return communityScore;
  if (communityScore === null) return userScore;
  const { userScoreWeight } = INSERTION_SETTINGS;
  return userScoreWeight * userScore + (1 - userScoreWeight) * communityScore;
}

/** Возвращает ширину окна до обрезки по границам интервала поиска. */
export function tagWindowWidth(size: number): number {
  if (size < INSERTION_SETTINGS.tagProbeMinInterval) return 0;
  if (size < INSERTION_SETTINGS.adaptiveTagInterval) return 3;
  const root = Math.floor(Math.sqrt(size));
  return root % 2 === size % 2 ? root : root - 1;
}

/** Даёт верхнюю оценку числа сравнений с учётом подсказок в двоичном поиске. */
export function insertionUpperBound(knownGroups: number, pending: number, preferFranchise = false, preferTags = false): number {
  if (!Number.isSafeInteger(knownGroups) || knownGroups < 0 || !Number.isSafeInteger(pending) || pending < 0 || !Number.isSafeInteger(knownGroups + pending)) throw new Error('Размеры должны быть целыми неотрицательными.');
  // Одна смещённая проба может оставить интервал, для которого нужен лишний двоичный шаг.
  let bound = 0;
  for (let index = 0; index < pending; index++) {
    const size = knownGroups + index;
    if (!size) continue;
    const useTags = preferTags && tagWindowWidth(size) > 0;
    const searchSteps = useTags ? tagSearchBound(size) : Math.ceil(Math.log2(size));
    bound += Math.min(size, 2 + (preferFranchise ? 2 : 1) * searchSteps);
  }
  return bound;
}

/** Считает шаги, каждый раз оставляя наибольший интервал после центральной пробы. */
function tagSearchBound(size: number): number {
  let steps = 0;
  while (size > 0) {
    const width = tagWindowWidth(size);
    // При разной чётности окна и интервала учитываем большую из двух оставшихся частей.
    size = width ? Math.ceil((size + width) / 2) - 1 : Math.floor(size / 2);
    steps += 1;
  }
  return steps;
}

/** Прогнозирует число ответов до первой вставки. */
export function forecastComparisons(knownGroups: number, pending: number, titleCount = knownGroups + pending): number {
  const { initial } = FORECAST_SETTINGS;
  const reserve = titleCount < SORTING_SETTINGS.queueAnchorThreshold ? initial.smallReserve : initial.reserve;
  return predictComparisons(insertionWork(knownGroups, pending), { ...initial, reserve });
}

/** Прогнозирует работу по длине очереди и фактическому темпу завершённых вставок. */
export function forecastRemainingComparisons(input: SessionInput, position: AlgorithmPosition, answered: number): number {
  if (position.phase === 'done') return 0;
  const { orderedGroups } = position;
  const pendingTotal = input.pending.length;
  const pending = input.known.flat().length + pendingTotal - orderedGroups.flat().length;
  const { initial, remaining } = FORECAST_SETTINGS;
  const completed = insertionWork(input.known.length, pendingTotal - pending);
  const pace = (answered + remaining.priorWork * initial.workWeight) / (completed.logWork + remaining.priorWork);
  return predictComparisons(insertionWork(orderedGroups.length, pending), remaining, pace);
}

interface InsertionWork { count: number; logWork: number }
interface ForecastCoefficients { workWeight: number; insertionOffset: number; reserve: number }

/** Применяет коэффициенты к логарифмической оценке, числу вставок и его квадратному корню. */
function predictComparisons({ count, logWork }: InsertionWork, coefficients: ForecastCoefficients, pace = 1): number {
  const { workWeight, insertionOffset, reserve } = coefficients;
  return Math.max(0, Math.ceil(workWeight * logWork * pace + insertionOffset * count + reserve * Math.sqrt(count)));
}

/** Оценивает работу по среднему размеру готовой части, учитывая бесплатную первую вставку. */
function insertionWork(knownGroups: number, pending: number): InsertionWork {
  const count = knownGroups === 0 ? Math.max(0, pending - 1) : pending;
  const averageGroups = Math.max(1, knownGroups) + (count - 1) / 2;
  return { count, logWork: count * Math.log2(1 + averageGroups) };
}

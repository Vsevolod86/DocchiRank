import { FORECAST_SETTINGS, INSERTION_SETTINGS, SORTING_SETTINGS } from '../../config/sorting';
import type { AlgorithmPosition, EngineInput, Item, ItemHint, SessionInput, SortingAlgorithmVersion } from './session';

/** Фиксирует исходный порядок и очередь сравнений независимо от будущих оценок. */
export function normalizeSessionInput(input: EngineInput | SessionInput, random?: () => number,
  version: SortingAlgorithmVersion = SORTING_SETTINGS.algorithmVersion): SessionInput {
  if (!input || typeof input !== 'object' || !('queue' in input)) {
    validateInput(input);
    const known = input.known.map(group => group.map(item => item.id));
    const pending = input.pending.map(item => item.id);
    validateInitialOpponents(input.initialOpponents, new Set(known.flat()), new Set(pending));
    return {
      known, pending,
      ...(input.initialOpponents ? { initialOpponents: { ...input.initialOpponents } } : {}),
      queue: insertionQueue(input.pending, random, version),
      hints: comparisonHints([...input.known.flat(), ...input.pending], version),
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
  validatePendingGroups(input.pendingGroups, pending);
  validateInitialOpponents(input.initialOpponents, new Set(input.known.flat()), pending);
  validateHints(input.hints, new Set(ids), version);
  return structuredClone({
    known: input.known, pending: input.pending, queue: input.queue,
    hints: input.hints ?? {},
    ...(input.initialOpponents ? { initialOpponents: input.initialOpponents } : {}),
    ...(input.pendingGroups?.length ? { pendingGroups: input.pendingGroups } : {}),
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
    if (item.genreIds !== undefined && !validGenreIds(item.genreIds)) throw new Error('Неверные ID жанров.');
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
function validateHints(value: unknown, ids: ReadonlySet<string>, version: SortingAlgorithmVersion): void {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.entries(value).some(([id, hint]) => !ids.has(id) || !Array.isArray(hint)
      || hint.length < 2 || hint.length > (version >= 6 ? 3 : 2)
      || !validCommunityScore(hint[0]) || !validFranchise(hint[1])
      || hint.length === 3 && (!validGenreIds(hint[2]) || !hint[2].length || new Set(hint[2]).size !== hint[2].length))) {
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

/** Проверяет список непустых ID жанров, включая отсутствие пропусков в массиве. */
function validGenreIds(value: unknown): value is string[] {
  return Array.isArray(value) && [...value].every(id => typeof id === 'string' && id.trim().length > 0);
}

/** Проверяет состав стартовых групп в сохранённой сессии. */
function validatePendingGroups(groups: unknown, pending: ReadonlySet<string>): void {
  if (groups === undefined) return;
  if (!Array.isArray(groups)) throw new Error('Неверные стартовые группы.');
  const grouped = new Set<string>();
  for (const group of groups) {
    if (!Array.isArray(group) || group.length < 2) throw new Error('В стартовой группе должно быть хотя бы два тайтла.');
    for (const id of group) {
      if (!pending.has(id) || grouped.has(id)) throw new Error('В стартовых группах есть повторный ID или тайтл вне очереди.');
      grouped.add(id);
    }
  }
}

/** Возвращает стабильный предварительный порядок без назначения отношений предпочтения. */
export function priorOrder(items: readonly Item[],
  version: SortingAlgorithmVersion = SORTING_SETTINGS.algorithmVersion): Item[] {
  return items.map(item => ({
    item,
    score: (version === 3 ? item.userScore ?? item.communityScore : weightedHintScore(item)) ?? 0,
  })).sort((a, b) => b.score - a.score || (b.item.communityScore ?? 0) - (a.item.communityScore ?? 0))
    .map(({ item }) => item);
}

/** Выбирает опоры из списка по оценкам и равномерно перемешивает оставшуюся очередь. */
export function insertionQueue(items: readonly Item[], random = Math.random,
  version: SortingAlgorithmVersion = SORTING_SETTINGS.algorithmVersion): string[] {
  const size = items.length;
  const { queueAnchorThreshold, queueAnchorCount } = SORTING_SETTINGS;
  const ranked = size >= queueAnchorThreshold ? priorOrder(items, version) : [];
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

/** Замораживает оценку для поиска, ключ франшизы и уникальные ID жанров. */
export function comparisonHints(items: readonly Item[],
  version: SortingAlgorithmVersion = SORTING_SETTINGS.algorithmVersion): Record<string, ItemHint> {
  const hints: [string, ItemHint][] = [];
  for (const item of items) {
    const score = version === 3 ? item.communityScore : weightedHintScore(item);
    const franchise = item.franchise ?? null;
    const genres = version >= 6 && item.genreIds?.length ? [...new Set(item.genreIds)] : [];
    if (genres.length) hints.push([item.id, [score, franchise, genres]]);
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

/** Возвращает число позиций в симметричном окне или ноль, если интервал слишком мал. */
export function genreWindowWidth(size: number): number {
  if (size < INSERTION_SETTINGS.genreProbeMinInterval) return 0;
  const root = Math.floor(Math.sqrt(size));
  return root % 2 === size % 2 ? root : root - 1;
}

/** Даёт верхнюю оценку числа сравнений с учётом подсказок в двоичном поиске. */
export function insertionUpperBound(knownGroups: number, pending: number, preferFranchise = false,
  version: SortingAlgorithmVersion = SORTING_SETTINGS.algorithmVersion, preferGenres = false): number {
  if (!Number.isSafeInteger(knownGroups) || knownGroups < 0 || !Number.isSafeInteger(pending) || pending < 0 || !Number.isSafeInteger(knownGroups + pending)) throw new Error('Размеры должны быть целыми неотрицательными.');
  // Одна смещённая проба может оставить интервал, для которого нужен лишний двоичный шаг.
  const shiftedProbeAllowance = version === 3 ? 0 : 1;
  let bound = 0;
  for (let index = 0; index < pending; index++) {
    const size = knownGroups + index;
    if (!size) continue;
    const useGenres = version >= 6 && preferGenres && genreWindowWidth(size) > 0;
    const searchSteps = useGenres ? genreSearchBound(size) : Math.ceil(Math.log2(size));
    bound += Math.min(size, 1 + shiftedProbeAllowance + (preferFranchise ? 2 : 1) * searchSteps);
  }
  return bound;
}

/** Считает шаги, каждый раз оставляя наибольший интервал после центральной пробы. */
function genreSearchBound(size: number): number {
  let steps = 0;
  while (size > 0) {
    const width = genreWindowWidth(size);
    size = width ? (size + width) / 2 - 1 : Math.floor(size / 2);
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
  const groupedMembers = new Set(input.pendingGroups?.flatMap(group => group.slice(1)));
  const countUnits = (groups: readonly string[][]): number => groups.reduce((count, group) =>
    count + (groupedMembers.size ? group.filter(id => !groupedMembers.has(id)).length : group.length), 0);
  const pendingTotal = input.pending.length - groupedMembers.size;
  const pending = countUnits(input.known) + pendingTotal - countUnits(orderedGroups);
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

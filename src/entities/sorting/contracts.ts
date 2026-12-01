import { FORECAST_SETTINGS } from '../../config/sorting';
import type { AlgorithmPosition, EngineInput, Item, SessionInput } from './session';

/** Фиксирует исходный порядок и очередь сравнений независимо от будущих оценок. */
export function normalizeSessionInput(input: EngineInput | SessionInput): SessionInput {
  if (!input || typeof input !== 'object' || !('queue' in input)) {
    validateInput(input);
    return {
      known: input.known.map(group => group.map(item => item.id)),
      pending: input.pending.map(item => item.id),
      queue: priorOrder(input.pending).map(item => item.id),
      ...(input.pendingGroups?.length ? { pendingGroups: structuredClone(input.pendingGroups) } : {}),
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
  return structuredClone({
    known: input.known, pending: input.pending, queue: input.queue,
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
      || !(item.communityScore === null || typeof item.communityScore === 'number' && Number.isFinite(item.communityScore) && item.communityScore >= 0 && item.communityScore <= 10)) {
      throw new Error('Повторный или неверный ID, пустое название либо неверная оценка.');
    }
    ids.add(item.id);
  };
  for (const group of input.known) {
    if (!Array.isArray(group) || group.length === 0) throw new Error('Класс равных в K не может быть пустым.');
    group.forEach(check);
  }
  input.pending.forEach(check);
  validatePendingGroups(input.pendingGroups, new Set(input.pending.map(item => item.id)));
}

/** Каждая стартовая группа состоит из уникальных ID очереди и содержит минимум два тайтла. */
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
export function priorOrder(items: readonly Item[]): Item[] {
  return [...items].sort((a, b) => (b.userScore ?? b.communityScore ?? 0) - (a.userScore ?? a.communityScore ?? 0)
    || (b.communityScore ?? 0) - (a.communityScore ?? 0));
}

/** Даёт верхнюю оценку числа сравнений вставками без пропусков и пересмотров. */
export function insertionUpperBound(knownGroups: number, pending: number): number {
  if (!Number.isSafeInteger(knownGroups) || knownGroups < 0 || !Number.isSafeInteger(pending) || pending < 0 || !Number.isSafeInteger(knownGroups + pending)) throw new Error('Размеры должны быть целыми неотрицательными.');
  let bound = 0;
  for (let index = 0; index < pending; index++) {
    const size = knownGroups + index;
    if (size) bound += 2 * Math.ceil(Math.log2(size + 1)) + 2;
  }
  return bound;
}

/** Прогнозирует число ответов до первой вставки. */
export function forecastComparisons(knownGroups: number, pending: number): number {
  return Math.round(FORECAST_SETTINGS.insertion.initialScale * estimateInsertionWork(knownGroups, pending));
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
  const forecast = estimateInsertionWork(orderedGroups.length, pending);
  const estimatedSpent = estimateInsertionWork(input.known.length, pendingTotal - pending);
  const pace = Math.max(1, FORECAST_SETTINGS.insertion.paceMargin * answered / Math.max(1, estimatedSpent));
  return Math.ceil(forecast * pace);
}

/** Оценивает работу вставками без поправки на покрытие, в том числе для сравнения темпа. */
function estimateInsertionWork(knownGroups: number, pending: number): number {
  if (pending === 0 || knownGroups + pending < 2) return 0;
  const averageSize = Math.max(1, knownGroups + (pending - 1) / 2);
  const { searchMultiplier, searchOffset, knownMultiplier } = FORECAST_SETTINGS.insertion;
  const searchWork = searchMultiplier * Math.log2(averageSize) - searchOffset;
  const knownWork = knownMultiplier * Math.log2(1 + knownGroups / pending);
  return Math.round(pending * Math.max(1, searchWork + knownWork));
}

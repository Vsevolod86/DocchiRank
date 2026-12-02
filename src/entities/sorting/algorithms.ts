import { INSERTION_SETTINGS, SKIP_SETTINGS } from '../../config/sorting';
import { genreWindowWidth } from './contracts';
import type { AlgorithmPosition, Answer, ItemHint, SortingAlgorithmVersion } from './session';
import type { Relation } from './relations';

/** Точка приостановки алгоритма до получения или вывода отношения. */
export interface ComparisonRequest { leftId: string; rightId: string; position: AlgorithmPosition; canSkip?: boolean }
export type SortProgram = Generator<ComparisonRequest, string[][], Answer>;
type StableGroup = (ids: string[]) => string[];
type ComparePair = (leftId: string, rightId: string) => Relation | null;
interface Probe { index: number; id: string; fromFranchise?: true }
interface InsertionSpot { index: number; tie: boolean }
interface SkipOptions { skipped: Set<number>; canDefer: boolean }

/** Вставляет тайтлы в готовый порядок, используя подсказки для выбора пар. */
export function* insertion(known: string[][], pending: string[][], stable: StableGroup,
  hints: ReadonlyMap<string, ItemHint>, compare: ComparePair, version: SortingAlgorithmVersion,
  initialOpponents?: Readonly<Record<string, string>>): SortProgram {
  const ordered = known.map(group => [...group]);
  const opponents = new Map(Object.entries(initialOpponents ?? {}));
  let queue = pending;
  while (queue.length) {
    const deferred: string[][] = [];
    for (const [offset, candidate] of queue.entries()) {
      if (!ordered.length) { ordered.push(candidate); continue; }
      const id = candidate[0]!;
      const opponent = opponents.get(id);
      const index = opponent === undefined ? -1 : ordered.findIndex(group => group.includes(opponent));
      const start = opponent !== undefined && index >= 0
        ? { id: opponent, index } : initialProbe(ordered, id, hints, version);
      const canDefer = offset + 1 < queue.length || deferred.length > 0;
      const result = yield* insertionPosition(ordered, id, start, hints, compare, version, canDefer, queue !== pending);
      if (result === null) deferred.push(candidate);
      else if (result.tie) ordered[result.index] = stable([...ordered[result.index]!, ...candidate]);
      else ordered.splice(result.index, 0, candidate);
    }
    queue = deferred;
  }
  return ordered;
}

/** Сужает интервал, уточняя базовую опору по жанрам. */
function* insertionPosition(ordered: string[][], candidateId: string, start: Probe, hints: ReadonlyMap<string, ItemHint>,
  compare: ComparePair, version: SortingAlgorithmVersion, canDefer: boolean,
  resumed: boolean): Generator<ComparisonRequest, InsertionSpot | null, Answer> {
  let lower = 0;
  let upper = ordered.length;
  if (resumed) {
    for (const [index, group] of ordered.entries()) {
      const known = compare(candidateId, group[0]!);
      if (known === 'tie') return { index, tie: true };
      if (known === 'right') lower = index + 1;
      if (known === 'left') { upper = index; break; }
    }
    if (lower === upper) return { index: lower, tie: false };
  }

  const origin = Math.min(upper - 1, Math.max(lower, start.index));
  const first: Probe = origin === start.index ? start : { index: origin, id: ordered[origin]![0]! };
  const skips = version >= 5 ? { skipped: new Set<number>(), canDefer } : undefined;
  const firstProbe = version >= 6 && !first.fromFranchise
    ? refineProbe(first, ordered, candidateId, lower, upper, hints, compare) : first;
  const initial = yield* askComparison(candidateId, firstProbe,
    position('hint', ordered, candidateId, lower, upper, firstProbe.index), compare, skips);
  if (!initial) return null;
  if (initial.answer === 'tie') return { index: initial.index, tie: true };
  if (initial.answer === 'left') upper = initial.index; else lower = initial.index + 1;

  let shiftNextBinaryProbe = version >= 4;
  let nearLower = initial.answer === 'right';
  while (lower < upper) {
    const franchise = franchiseProbe(ordered, candidateId, lower, upper, hints, compare);
    const index = franchise?.index ?? binaryProbe(lower, upper, shiftNextBinaryProbe, nearLower);
    const base = franchise ?? { index, id: ordered[index]![0]! };
    if (!franchise) shiftNextBinaryProbe = false;
    const probe = version >= 6 && !franchise
      ? refineProbe(base, ordered, candidateId, lower, upper, hints, compare, skips?.skipped) : base;
    const result = yield* askComparison(candidateId, probe,
      position('binary', ordered, candidateId, lower, upper, probe.index), compare, skips);
    if (!result) return null;
    if (result.answer === 'tie') return { index: result.index, tie: true };
    nearLower = result.answer === 'right';
    if (result.answer === 'left') upper = result.index; else lower = result.index + 1;
  }
  return { index: lower, tie: false };
}

/** Оставляет текущий тайтл в паре, пока доступна соседняя опора и не исчерпан предел пропусков. */
function* askComparison(candidateId: string, probe: Probe, state: AlgorithmPosition, compare: ComparePair, skips?: SkipOptions):
  Generator<ComparisonRequest, { index: number; answer: Relation } | null, Answer> {
  let current = probe;
  const nextNeighbor = (skipped: ReadonlySet<number>) => neighboringProbe(candidateId, state, current.index, compare, skipped);
  if (skips?.skipped.has(probe.index) && compare(candidateId, probe.id) === null) current = nextNeighbor(skips.skipped) ?? probe;
  let consecutive = 0;
  while (true) {
    const alternative = skips && !skips.canDefer ? nextNeighbor(skips.skipped) : undefined;
    const question: ComparisonRequest = {
      leftId: candidateId, rightId: current.id, position: { ...state, probe: current.index },
      ...(skips ? { canSkip: skips.canDefer || alternative !== undefined } : {}),
    };
    const answer = yield question;
    if (answer !== 'skip') return { index: current.index, answer };
    if (!skips) throw new Error('В этой версии поиск сам не выбирает пару после пропуска.');
    skips.skipped.add(current.index);
    consecutive += 1;
    if (skips.canDefer && consecutive >= SKIP_SETTINGS.consecutiveLimit) return null;
    const next = alternative ?? nextNeighbor(skips.skipped);
    if (!next) return null;
    current = next;
  }
}

/** Ищет неизвестную опору внутри интервала по расстоянию от исходной пробы, сначала выше неё. */
function neighboringProbe(candidateId: string, { orderedGroups, lower, upper, probe }: AlgorithmPosition,
  current: number, compare: ComparePair, skipped: ReadonlySet<number>): Probe | undefined {
  const radius = Math.max(probe - lower, upper - 1 - probe);
  for (let distance = 0; distance <= radius; distance++) {
    for (const index of distance === 0 ? [probe] : [probe - distance, probe + distance]) {
      if (index < lower || index >= upper || index === current || skipped.has(index)) continue;
      const id = orderedGroups[index]![0]!;
      if (compare(candidateId, id) === null) return { index, id };
    }
  }
  return undefined;
}

/** Выбирает середину или смещает первую обычную пробу от края последней подсказки. */
function binaryProbe(lower: number, upper: number, shifted: boolean, nearLower: boolean): number {
  if (!shifted) return Math.floor((lower + upper) / 2);
  const offset = Math.floor((upper - lower) * INSERTION_SETTINGS.firstBinaryProbePercent / 100);
  return nearLower ? lower + offset : upper - 1 - offset;
}

/** Находит ближайшую оценку с приоритетом совпадающей франшизы. */
function initialProbe(ordered: string[][], candidateId: string, hints: ReadonlyMap<string, ItemHint>,
  version: SortingAlgorithmVersion): Probe {
  const [score, franchise] = hints.get(candidateId) ?? [null, null];
  let best: Probe = { index: 0, id: ordered[0]![0]! };
  let bestDistance = Infinity;
  let bestInFranchise = false;
  for (const [index, group] of ordered.entries()) {
    for (const id of group) {
      const [otherScore, otherFranchise] = hints.get(id) ?? [null, null];
      const inFranchise = franchise !== null && franchise === otherFranchise;
      const distance = score === null || otherScore === null ? Infinity : Math.abs(score - otherScore);
      if ((inFranchise && !bestInFranchise) || (inFranchise === bestInFranchise && distance < bestDistance)) {
        best = { index, id };
        bestDistance = distance;
        bestInFranchise = inFranchise;
      }
    }
  }
  if (bestInFranchise) return { ...best, fromFranchise: true };
  if (version === 3) return best;
  return clipProbe(ordered, best);
}

/** Сдвигает подсказку к ближайшей границе центральной части списка тайтлов. */
function clipProbe(ordered: string[][], probe: Probe): Probe {
  const titles = ordered.flat();
  const cut = Math.floor(titles.length * (100 - INSERTION_SETTINGS.centralHintPercent) / 200);
  if (cut === 0) return probe;

  const original = titles.indexOf(probe.id);
  const target = Math.min(titles.length - 1 - cut, Math.max(cut, original));
  if (target === original) return probe;

  const id = titles[target]!;
  return { index: ordered.findIndex(group => group.includes(id)), id };
}

/** Делит пополам ещё не сравнённые позиции той же франшизы внутри интервала. */
function franchiseProbe(ordered: string[][], candidateId: string, lower: number, upper: number,
  hints: ReadonlyMap<string, ItemHint>, compare: ComparePair): Probe | undefined {
  const franchise = hints.get(candidateId)?.[1];
  if (!franchise) return undefined;
  const matches: Probe[] = [];
  for (let index = lower; index < upper; index++) {
    const id = ordered[index]!.find(id => hints.get(id)?.[1] === franchise && compare(candidateId, id) === null);
    if (id !== undefined) matches.push({ index, id });
  }
  return matches[Math.floor(matches.length / 2)];
}

/** Второй этап выбора опоры: максимизирует сходство Жаккара в окрестности уже выбранной позиции. */
function refineProbe(base: Probe, ordered: string[][], candidateId: string, lower: number, upper: number,
  hints: ReadonlyMap<string, ItemHint>, compare: ComparePair, skipped?: ReadonlySet<number>): Probe {
  const width = genreWindowWidth(upper - lower);
  const genreIds = hints.get(candidateId)?.[2];
  if (!width || !genreIds?.length) return base;

  const target = new Set(genreIds);
  // Для чётного окна базовая опора — правая из двух центральных позиций.
  const start = base.index - Math.floor(width / 2);
  const end = Math.min(upper, start + width);
  let best = base;
  let bestSimilarity = 0;
  let bestDistance = Infinity;
  for (let index = end - 1; index >= Math.max(lower, start); index--) {
    if (skipped?.has(index)) continue;
    const distance = Math.abs(index - base.index);
    for (const id of ordered[index]!) {
      const genres = hints.get(id)?.[2];
      if (!genres) continue;
      const common = genres.filter(genre => target.has(genre)).length;
      if (!common) continue;

      const similarity = common / (target.size + genres.length - common);
      if (similarity < bestSimilarity || similarity === bestSimilarity && distance >= bestDistance) continue;
      if (compare(candidateId, id) !== null) continue;
      best = { index, id };
      bestSimilarity = similarity;
      bestDistance = distance;
    }
  }
  return best;
}

/** Создаёт сериализуемые параметры текущей точки приостановки. */
function position(phase: AlgorithmPosition['phase'], orderedGroups: string[][], candidateId: string | null, lower: number, upper: number, probe: number): AlgorithmPosition {
  return { phase, orderedGroups, candidateId, lower, upper, probe };
}

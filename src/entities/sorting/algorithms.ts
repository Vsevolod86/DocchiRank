import { INSERTION_SETTINGS } from '../../config/sorting';
import type { AlgorithmPosition, ItemHint, SortingAlgorithmVersion } from './session';
import type { Relation } from './relations';

/** Точка приостановки алгоритма до получения или вывода отношения. */
export interface ComparisonRequest { leftId: string; rightId: string; position: AlgorithmPosition }
export type SortProgram = Generator<ComparisonRequest, string[][], Relation>;
type StableGroup = (ids: string[]) => string[];
type IsUnknownPair = (leftId: string, rightId: string) => boolean;
interface Probe { index: number; id: string }

/** Вставляет тайтлы в готовый порядок, используя франшизу и оценку для выбора пар. */
export function* insertion(known: string[][], pending: string[][], stable: StableGroup,
  hints: ReadonlyMap<string, ItemHint>, isUnknown: IsUnknownPair, version: SortingAlgorithmVersion,
  initialOpponents?: Readonly<Record<string, string>>): SortProgram {
  const ordered = known.map(group => [...group]);
  const opponents = new Map(Object.entries(initialOpponents ?? {}));
  for (const candidate of pending) {
    if (!ordered.length) { ordered.push(candidate); continue; }
    const id = candidate[0]!;
    const opponent = opponents.get(id);
    const index = opponent === undefined ? -1 : ordered.findIndex(group => group.includes(opponent));
    const start = opponent !== undefined && index >= 0
      ? { id: opponent, index } : initialProbe(ordered, id, hints, version);
    const result = yield* insertionPosition(ordered, id, start, hints, isUnknown, version);
    if (result.tie) ordered[result.index] = stable([...ordered[result.index]!, ...candidate]);
    else ordered.splice(result.index, 0, candidate);
  }
  return ordered;
}

/** Сужает интервал после первой пары, сохраняя приоритет франшизы и направление подсказки. */
function* insertionPosition(ordered: string[][], candidateId: string, start: Probe, hints: ReadonlyMap<string, ItemHint>,
  isUnknown: IsUnknownPair, version: SortingAlgorithmVersion): Generator<ComparisonRequest, { index: number; tie: boolean }, Relation> {
  const size = ordered.length;
  const origin = start.index;
  const initial = yield request(candidateId, start.id, position('hint', ordered, candidateId, 0, size, origin));
  if (initial === 'tie') return { index: origin, tie: true };

  let lower = initial === 'left' ? 0 : origin + 1;
  let upper = initial === 'left' ? origin : size;
  let shiftNextBinaryProbe = version === 4;
  let nearLower = initial === 'right';
  while (lower < upper) {
    const preferred = franchiseProbe(ordered, candidateId, lower, upper, hints, isUnknown);
    const probe = preferred?.index ?? binaryProbe(lower, upper, shiftNextBinaryProbe, nearLower);
    const opponentId = preferred?.id ?? ordered[probe]![0]!;
    if (!preferred) shiftNextBinaryProbe = false;
    const result = yield request(candidateId, opponentId, position('binary', ordered, candidateId, lower, upper, probe));
    if (result === 'tie') return { index: probe, tie: true };
    nearLower = result === 'right';
    if (result === 'left') upper = probe; else lower = probe + 1;
  }
  return { index: lower, tie: false };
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
  if (version === 3 || bestInFranchise) return best;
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
  hints: ReadonlyMap<string, ItemHint>, isUnknown: IsUnknownPair): Probe | undefined {
  const franchise = hints.get(candidateId)?.[1];
  if (!franchise) return undefined;
  const matches: Probe[] = [];
  for (let index = lower; index < upper; index++) {
    const id = ordered[index]!.find(id => hints.get(id)?.[1] === franchise && isUnknown(candidateId, id));
    if (id !== undefined) matches.push({ index, id });
  }
  return matches[Math.floor(matches.length / 2)];
}

/** Формирует пару и её позицию для движка. */
function request(leftId: string, rightId: string, state: AlgorithmPosition): ComparisonRequest {
  return { leftId, rightId, position: state };
}

/** Создаёт сериализуемые параметры текущей точки приостановки. */
function position(phase: AlgorithmPosition['phase'], orderedGroups: string[][], candidateId: string | null, lower: number, upper: number, probe: number): AlgorithmPosition {
  return { phase, orderedGroups, candidateId, lower, upper, probe };
}

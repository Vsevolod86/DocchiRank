import type { AlgorithmPosition } from './session';
import type { Relation } from './relations';

/** Точка приостановки алгоритма до получения или вывода отношения. */
export interface ComparisonRequest { leftId: string; rightId: string; position: AlgorithmPosition }
export type SortProgram = Generator<ComparisonRequest, string[][], Relation>;
type StableGroup = (ids: string[]) => string[];

/** Вставляет классы N, используя предыдущую позицию как подсказку, а не как свидетельство. */
export function* insertion(known: string[][], pending: string[][], stable: StableGroup): SortProgram {
  const ordered = known.map(group => [...group]);
  let hint = 0;
  for (const candidate of pending) {
    if (!ordered.length) { ordered.push(candidate); continue; }
    const result = yield* insertionPosition(ordered, candidate, hint);
    if (result.tie) ordered[result.index] = stable([...ordered[result.index]!, ...candidate]);
    else ordered.splice(result.index, 0, candidate);
    hint = result.index;
  }
  return ordered;
}

/** Локализует позицию экспоненциальными пробами и завершает двоичным поиском. */
function* insertionPosition(ordered: string[][], candidate: string[], hint: number): Generator<ComparisonRequest, { index: number; tie: boolean }, Relation> {
  const size = ordered.length;
  const origin = Math.min(hint, size - 1);
  let lower = 0, upper = size, step = 1;
  let result = yield request(candidate, ordered[origin]!, position('hint', ordered, candidate[0]!, lower, upper, origin, step));
  if (result === 'tie') return { index: origin, tie: true };
  const leftward = result === 'left';
  if (leftward) upper = origin; else lower = origin + 1;
  while (lower < upper) {
    const probe = leftward ? Math.max(0, origin - step) : Math.min(size - 1, origin + step);
    result = yield request(candidate, ordered[probe]!, position(leftward ? 'gallop-left' : 'gallop-right', ordered, candidate[0]!, lower, upper, probe, step));
    if (result === 'tie') return { index: probe, tie: true };
    if (result === 'left') upper = probe; else lower = probe + 1;
    if ((leftward && result === 'right') || (!leftward && result === 'left')) break;
    step *= 2;
  }
  while (lower < upper) {
    const probe = Math.floor((lower + upper) / 2);
    result = yield request(candidate, ordered[probe]!, position('binary', ordered, candidate[0]!, lower, upper, probe, step));
    if (result === 'tie') return { index: probe, tie: true };
    if (result === 'left') upper = probe; else lower = probe + 1;
  }
  return { index: lower, tie: false };
}

/** Выбирает представителей сравниваемых классов. */
function request(left: string[], right: string[], state: AlgorithmPosition): ComparisonRequest {
  return { leftId: left[0]!, rightId: right[0]!, position: state };
}

/** Создаёт сериализуемые параметры текущей точки приостановки. */
function position(phase: AlgorithmPosition['phase'], orderedGroups: string[][], candidateId: string | null, lower: number, upper: number, probe: number, step: number): AlgorithmPosition {
  return { phase, orderedGroups, candidateId, lower, upper, probe, step };
}

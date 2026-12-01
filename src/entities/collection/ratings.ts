import { RATING_DEFAULTS } from '../../config/ratings';
import type { RatingScale, RatingTransition, Score } from './model';

export type RatingThreshold = Exclude<Score, 1>;
export type RatingCutoffs = Record<RatingThreshold, number>;
export const RATING_THRESHOLDS: readonly RatingThreshold[] = [10, 9, 8, 7, 6, 5, 4, 3, 2];

/** Результат переноса оценок и набор тайтлов, для которых его нужно подтвердить при конфликте. */
export interface ReconciledRatings {
  scale: RatingScale;
  assignments: Record<string, Score>;
  conflict: string | null;
  affectedIds: string[];
  usedDefaultPreset?: true;
}

/** Возвращает разрешённые позиции разделителей, считая класс равных неделимым. */
export function ratingPositions(groups: readonly (readonly string[])[]): number[] {
  validateGroups(groups);
  const positions = [0];
  for (const group of groups) positions.push(positions[positions.length - 1]! + group.length);
  return positions;
}

/** Читает разделители по стабильным ID; устаревшая пара опор охватывает вставки перед нижней опорой. */
export function scaleToCutoffs(groups: readonly (readonly string[])[], scale: RatingScale): RatingCutoffs | null {
  const positions = ratingPositions(groups);
  const ids = groups.flat();
  if (scale.topScore === null) {
    if (scale.boundaries.length > 0) throw new Error('Неоценённая шкала не может содержать границы.');
    return null;
  }
  validateScore(scale.topScore);
  let score = scale.topScore;
  let lastPosition = 0;
  const boundaries = scale.boundaries.map(boundary => {
    validateScore(boundary.scoreBelow);
    const position = boundaryPosition(ids, boundary.aboveId, boundary.belowId);
    if (!positions.includes(position) || position < lastPosition || boundary.scoreBelow > score) {
      throw new Error('Граница нарушает порядок оценок или разделяет равные произведения.');
    }
    lastPosition = position;
    score = boundary.scoreBelow;
    return { position, scoreBelow: boundary.scoreBelow };
  });
  const cutoffs = emptyCutoffs();
  for (const threshold of RATING_THRESHOLDS) {
    if (scale.topScore < threshold) continue;
    cutoffs[threshold] = boundaries.find(boundary => boundary.scoreBelow < threshold)?.position ?? ids.length;
  }
  return cutoffs;
}

/** Сохраняет все девять порогов, включая пустые интервалы и границы у концов списка. */
export function scaleFromCutoffs(groups: readonly (readonly string[])[], cutoffs: RatingCutoffs): RatingScale {
  validateCutoffs(groups, cutoffs);
  const ids = groups.flat();
  return {
    topScore: 10,
    boundaries: RATING_THRESHOLDS.map(score => ({
      aboveId: ids[cutoffs[score] - 1] ?? null,
      belowId: ids[cutoffs[score]] ?? null,
      scoreBelow: (score - 1) as Score,
    })),
  };
}

/** Назначает оценки по рангам, не изменяя исходную шкалу и порядок. */
export function ratingAssignments(groups: readonly (readonly string[])[], scale: RatingScale): Record<string, Score> {
  const cutoffs = scaleToCutoffs(groups, scale);
  if (!cutoffs) return {};
  return Object.fromEntries(groups.flat().map((id, index) => [id,
    RATING_THRESHOLDS.find(score => index < cutoffs[score]) ?? 1,
  ]));
}

/** Перемещает порог и при пересечении сдвигает соседние пороги, сохраняя монотонность. */
export function moveRatingCutoff(groups: readonly (readonly string[])[], cutoffs: RatingCutoffs, score: RatingThreshold, position: number): RatingCutoffs {
  validateCutoffs(groups, cutoffs);
  if (!RATING_THRESHOLDS.includes(score) || !ratingPositions(groups).includes(position)) {
    throw new Error('Разделитель должен находиться между целыми классами равных.');
  }
  return Object.fromEntries(RATING_THRESHOLDS.map(threshold => [threshold,
    threshold === score ? position : threshold > score ? Math.min(cutoffs[threshold], position) : Math.max(cutoffs[threshold], position),
  ])) as RatingCutoffs;
}

/** Создаёт равные доли либо ограниченный колокол со средним center, округляя по целым классам. */
export function presetRatingCutoffs(groups: readonly (readonly string[])[], preset: 'uniform' | 'bell', center: number = RATING_DEFAULTS.formulaCenter): RatingCutoffs {
  if (preset !== 'uniform' && preset !== 'bell') throw new Error('Неизвестный пресет оценок.');
  if (preset === 'bell' && (!Number.isFinite(center) || center < 1 || center > 10)) throw new Error('Центр распределения должен быть от 1 до 10.');
  const positions = ratingPositions(groups);
  const count = positions[positions.length - 1]!;
  // S = 1 + Binomial(9, p) имеет ровно десять значений и E[S] = 1 + 9p.
  const coefficients = [1, 9, 36, 84, 126, 126, 84, 36, 9, 1];
  const probability = (center - 1) / 9;
  const weights = Array.from({ length: 10 }, (_, index) => {
    const successes = 9 - index;
    return preset === 'uniform' ? 1 : coefficients[successes]! * probability ** successes * (1 - probability) ** (9 - successes);
  });
  const total = weights.reduce((sum, value) => sum + value, 0);
  const cutoffs = emptyCutoffs();
  let cumulative = 0;
  for (const score of RATING_THRESHOLDS) {
    cumulative += weights[10 - score]!;
    const target = count * cumulative / total;
    cutoffs[score] = positions.reduce((best, position) => Math.abs(position - target) <= Math.abs(best - target) ? position : best, 0);
  }
  return cutoffs;
}

/** Сохраняет оценки базы и на стыке назначает больший из двух соседних баллов. */
export function reconcileRatings(groups: readonly (readonly string[])[], scale: RatingScale, transition: RatingTransition,
  choices: Readonly<Record<string, Score>> = transition.choices ?? {}): ReconciledRatings {
  validateGroups(groups);
  if (new Set(transition.changedIds).size !== transition.changedIds.length) throw new Error('Повторные ID при переносе оценок.');
  for (const score of [...Object.values(transition.scores), ...Object.values(choices)]) validateScore(score);
  const assignments: Record<string, Score> = {};
  if (groups.length === 0) return { scale: scaleFromCutoffs([], emptyCutoffs()), assignments, conflict: null, affectedIds: [] };
  const changed = new Set(transition.changedIds);
  const grades = groups.map(group => [...new Set(group.filter(id => !changed.has(id))
    .map(id => transition.scores[id]).filter((score): score is Score => score !== undefined))]);
  if (!grades.some(values => values.length > 0)) {
    const { preset, center } = RATING_DEFAULTS;
    const defaultScale = scaleFromCutoffs(groups, presetRatingCutoffs(groups, preset, center));
    return {
      scale: defaultScale, assignments: ratingAssignments(groups, defaultScale),
      conflict: null, affectedIds: [], usedDefaultPreset: true,
    };
  }

  const conflicts = conflictingAnchorGroups(grades);
  const fail = (conflict: string): ReconciledRatings => {
    const affectedIds = groups.flatMap((group, index) => conflicts.has(index) || grades[index]!.length === 0
      ? group : group.filter(id => changed.has(id) || transition.scores[id] === undefined));
    const affected = new Set(affectedIds);
    const retained = groups.flat().filter(id => !affected.has(id));
    return {
      scale: structuredClone(scale), conflict, affectedIds,
      assignments: Object.fromEntries(retained.map(id => [id, transition.scores[id]!])),
    };
  };
  if (conflicts.size > 0) return fail('Некоторые прежние оценки не подходят новому порядку.');
  let previousScore = 10;
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index]!;
    let score = grades[index]![0];
    if (score === undefined) {
      const above = grades.slice(0, index).reverse().find(values => values.length > 0)?.[0];
      const below = grades.slice(index + 1).find(values => values.length > 0)?.[0];
      if (above === undefined || below === undefined || above === below) score = above ?? below!;
      else {
        const selected = [...new Set(group.map(id => choices[id]).filter((value): value is Score => value !== undefined))];
        if (selected.length > 1 || selected.some(value => value !== above && value !== below)) return fail('Сохранённый выбор оценки не подходит для нового места.');
        // Ранее сохранённый выбор нижнего балла ограничивает следующие вставки в том же интервале.
        score = selected[0] ?? (previousScore === below ? below : above);
      }
    }
    if (score > previousScore) return fail('Сохранённые оценки не совпадают с новым порядком.');
    for (const id of group) assignments[id] = score;
    previousScore = score;
  }
  const cutoffs = emptyCutoffs();
  for (const threshold of RATING_THRESHOLDS) cutoffs[threshold] = groups.flat().filter(id => assignments[id]! >= threshold).length;
  return { scale: scaleFromCutoffs(groups, cutoffs), assignments, conflict: null, affectedIds: [] };
}

/** Отмечает обе стороны каждого нарушения порядка и группы с несовместимыми баллами. */
function conflictingAnchorGroups(grades: readonly Score[][]): Set<number> {
  const conflicts = new Set<number>();
  let lowestAbove = 10;
  for (const [index, values] of grades.entries()) {
    if (values.length > 1) conflicts.add(index);
    if (values.length !== 1) continue;
    const score = values[0]!;
    if (score > lowestAbove) conflicts.add(index);
    lowestAbove = Math.min(lowestAbove, score);
  }

  let highestBelow = 1;
  for (let index = grades.length - 1; index >= 0; index--) {
    const values = grades[index]!;
    if (values.length !== 1) continue;
    const score = values[0]!;
    if (score < highestBelow) conflicts.add(index);
    highestBelow = Math.max(highestBelow, score);
  }
  return conflicts;
}

/** Проверяет диапазоны и целостность неделимых классов на публичной границе. */
function validateGroups(groups: readonly (readonly string[])[]): void {
  const ids = groups.flat();
  if (groups.some(group => group.length === 0) || ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length) {
    throw new Error('Установленный порядок содержит пустые классы или повторные ID.');
  }
}

/** Проверяет полный набор целых монотонных порогов между классами. */
function validateCutoffs(groups: readonly (readonly string[])[], cutoffs: RatingCutoffs): void {
  const positions = ratingPositions(groups);
  let previous = 0;
  for (const score of RATING_THRESHOLDS) {
    const value = cutoffs[score];
    if (!Number.isInteger(value) || !positions.includes(value) || value < previous) throw new Error('Пороги оценок должны возрастать и не разделять класс равных.');
    previous = value;
  }
}

/** Разрешает старые опоры по ID без использования прежних абсолютных позиций. */
function boundaryPosition(ids: readonly string[], aboveId: string | null, belowId: string | null): number {
  if (ids.length > 0 && aboveId === null && belowId === null) throw new Error('У границы в непустом списке должна быть опора.');
  const above = aboveId === null ? -1 : ids.indexOf(aboveId);
  const below = belowId === null ? ids.length : ids.indexOf(belowId);
  if (aboveId !== null && above < 0 || belowId !== null && below < 0 || above >= below) throw new Error('Опоры границы отсутствуют или расположены в обратном порядке.');
  return below;
}

/** Отклоняет дробные, отсутствующие и выходящие за шкалу оценки. */
function validateScore(score: unknown): asserts score is Score {
  if (!Number.isInteger(score) || Number(score) < 1 || Number(score) > 10) throw new Error('Оценка должна быть целым числом от 1 до 10.');
}

/** Создаёт независимый набор нулевых порогов. */
function emptyCutoffs(): RatingCutoffs {
  return Object.fromEntries(RATING_THRESHOLDS.map(score => [score, 0])) as RatingCutoffs;
}

import { RATING_STATISTICS_TAG_WEIGHT } from '../../config/classification';

/** Сглаживает среднюю тега по общей выборке, в которой есть хотя бы одна оценка. */
export function smoothedTagScore(sum: number, count: number, total: number, size: number,
    weight = RATING_STATISTICS_TAG_WEIGHT): number {
  return (sum + weight * total / size) / (count + weight);
}

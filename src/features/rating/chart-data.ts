import type { Score } from '../../entities/work/list-entry';
import type { RatingChange, scorePairs } from './result-view-data';

const buckets = [
    { change: -2, label: '≤-2', description: 'Снизились на 2 и больше' },
    { change: -1, label: '-1', description: 'Снизились на 1' },
    { change: 0, label: '0', description: 'Без изменений' },
    { change: 1, label: '+1', description: 'Выросли на 1' },
    { change: 2, label: '≥+2', description: 'Выросли на 2 и больше' },
    { change: 'new', label: 'Без оценки', description: 'Раньше без оценки' },
] as const satisfies readonly { change: RatingChange; label: string; description: string }[];

/** Даже незанятые баллы и категории изменений остаются на шкале. */
export function gradeCounts(grades: Readonly<Record<string, Score>>) {
    const counts = Array.from({ length: 10 }, (_, i) => ({ score: i + 1, count: 0 }));
    for (const score of Object.values(grades)) counts[score - 1]!.count++;
    return counts;
}

export function changeCounts(changes: ReadonlyMap<string, RatingChange>) {
    const counts = new Map<RatingChange, number>();
    for (const change of changes.values()) counts.set(change, (counts.get(change) ?? 0) + 1);
    return buckets.map(bucket => ({ ...bucket, count: counts.get(bucket.change) ?? 0 }));
}

/** Стабильная сортировка сохраняет итоговый порядок при равной разнице баллов. */
export function topScoreChanges(pairs: ReturnType<typeof scorePairs>, direction: 1 | -1) {
    return pairs.filter(item => direction * item.delta > 0)
        .sort((a, b) => direction * (b.delta - a.delta)).slice(0, 5);
}

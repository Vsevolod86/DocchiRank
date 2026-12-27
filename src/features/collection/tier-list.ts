import { TIER_COVER_SETTINGS } from '../../config/classification';

const tierShares = [5, 9, 18, 27, 27, 14] as const;
export type TierLetter = keyof typeof TIER_COVER_SETTINGS.weight;

/** Данные для отбора и замены обложек внутри уже сформированного тира. */
interface TierTitle {
    ratings: { user: { zScore: number } } | null;
    popularityIndex: number | undefined;
    franchise: string | null;
}

/** Выбирает ближайшие к целевым долям границы, не разделяя одинаковые места. */
export function tierEnds(ranked: readonly { place: number }[]): number[] {
    const positions = [0];
    for (let i = 0; i < ranked.length; i++) {
        if (ranked[i]!.place !== ranked[i + 1]?.place) positions.push(i + 1);
    }
    let percent = 0;
    return tierShares.map(share => {
        percent += share;
        const target = ranked.length * percent / 100;
        return positions.reduce((best, pos) => Math.abs(pos - target) <= Math.abs(best - target) ? pos : best);
    });
}

/** Возвращает позиции обложек в порядке рейтинга, не меняя состав тира для ручной замены. */
export function tierCoverPositions(letter: TierLetter, works: readonly TierTitle[], count: number): number[] {
    const candidates = candidatePositions(letter, works);
    const limit = Math.min(count, candidates.length);
    if (!limit) return [];

    const personal = letter === 'S' || letter === 'A';
    const values = works.map(work => personal ? work.ratings?.user.zScore : work.popularityIndex);
    const known = candidates.filter(i => Number.isFinite(values[i]));
    let min = Infinity;
    let max = -Infinity;
    for (const i of known) {
        min = Math.min(min, values[i]!);
        max = Math.max(max, values[i]!);
    }
    if (max <= min) {
        return tierPositions(letter, candidates.length, limit).map(i => candidates[i]!);
    }

    const selected = letter === 'S' ? [0] : [];
    // Каждый шаг зависит только от предыдущих обложек, поэтому увеличение лимита сохраняет их.
    while (selected.length < limit) {
        const rated = known.filter(i => !selected.includes(i));
        const pool = rated.length ? rated : candidates.filter(i => !selected.includes(i));
        let best = -1;
        let bestScore = -Infinity;
        for (const i of pool) {
            const quality = !rated.length ? undefined
                : personal ? (values[i]! - min) / (max - min) : values[i]! / 100;
            let score = coverScore(letter, i, works.length, selected, quality);
            const { franchise } = works[i]!;
            if (franchise && selected.some(j => works[j]!.franchise === franchise)) {
                score -= TIER_COVER_SETTINGS.franchisePenalty;
            }
            // При равенстве сохраняем первого кандидата в порядке рейтинга.
            if (score > bestScore) {
                best = i;
                bestScore = score;
            }
        }
        selected.push(best);
    }
    return selected.sort((a, b) => a - b);
}

/** Упорядочивает весь тир для замены без отсева по σ и штрафа за франшизу. */
export function tierReplacementOptions<T extends TierTitle>(
    letter: Exclude<TierLetter, 'S' | 'A'>, works: readonly T[], occupied: readonly number[],
): T[] {
    const options = works.map((work, index) => {
        const known = Number.isFinite(work.popularityIndex);
        const quality = known ? work.popularityIndex! / 100 : undefined;
        const score = coverScore(letter, index, works.length, occupied, quality);
        return { work, known, score };
    });
    // При равенстве оценок стабильная сортировка сохраняет порядок рейтинга.
    options.sort((a, b) => Number(b.known) - Number(a.known) || b.score - a.score);
    return options.map(option => option.work);
}

/** При отсутствии различий берёт начало S, конец F и середины равных интервалов в остальных тирах. */
export function tierPositions(letter: string, size: number, count: number): number[] {
    return Array.from({ length: count }, (_, i) => {
        if (letter === 'S') return i;
        if (letter === 'F') return size - count + i;
        return Math.floor((i + 0.5) * size / count);
    });
}

/** Берёт верхнюю половину B и C по личной σ, сохраняя исходные позиции для расчёта расстояний. */
function candidatePositions(letter: TierLetter, works: readonly TierTitle[]): number[] {
    const positions = works.map((_, i) => i);
    if ((letter !== 'B' && letter !== 'C') || works.length < TIER_COVER_SETTINGS.minSizeForHalving) return positions;

    const scores = works.map(work => work.ratings?.user.zScore ?? -Infinity);
    if (new Set(scores.filter(Number.isFinite)).size < 2) return positions;
    return positions.sort((a, b) => scores[b]! - scores[a]! || a - b)
        .slice(0, Math.ceil(works.length / 2))
        .sort((a, b) => a - b);
}

/** Сочетает нормированный показатель с позицией, при пропуске учитывает только позицию. */
function coverScore(letter: TierLetter, index: number, size: number, selected: readonly number[], quality: number | undefined): number {
    const position = positionScore(letter, index, size, selected);
    if (quality === undefined) return position;
    const weight = TIER_COVER_SETTINGS.weight[letter];
    return weight * quality + (1 - weight) * position;
}

/** В крайних тирах ценит близость к краю, в остальных — расстояние от краёв и выбранных обложек. */
function positionScore(letter: TierLetter, index: number, size: number, selected: readonly number[]): number {
    if (size === 1) return 0;
    const x = index / (size - 1);
    if (letter === 'S') return 1 - x;
    if (letter === 'F') return x;
    let distance = Math.min(x, 1 - x);
    for (const i of selected) distance = Math.min(distance, Math.abs(index - i) / (size - 1));
    return 2 * distance;
}

const tierShares = [5, 9, 18, 27, 27, 14] as const;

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

/** Берёт начало S, конец F и середины равных интервалов в остальных тирах. */
export function tierPositions(letter: string, size: number, count: number): number[] {
    return Array.from({ length: count }, (_, i) => {
        if (letter === 'S') return i;
        if (letter === 'F') return size - count + i;
        return Math.floor((i + 0.5) * size / count);
    });
}

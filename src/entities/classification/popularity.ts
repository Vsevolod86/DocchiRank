import { i18n } from '../../shared/i18n/i18n';
import { POPULARITY_SETTINGS } from '../../config/classification';
import countsByYear from '../../catalog/popularity-counts.json';
import type { Work, WorkId } from '../work/model';

/** Взвешенный перцентиль охвата от 0 до 100 и его категория. */
export interface Popularity {
    index: number;
    group: 'niche' | 'medium' | 'popular';
}

export type PopularityById = ReadonlyMap<WorkId, Popularity>;

export const POPULARITY_LABELS: Record<Popularity['group'], string> = {
    get niche() { return i18n.media.niche; }, get medium() { return i18n.media.midRange; }, get popular() { return i18n.media.popular; },
};

const { oldFrom, newFrom, oldWeight, newWeight, radius, nicheP, popularP } = POPULARITY_SETTINGS;
export const ERA_LABELS = {
    get ancient() { return i18n.media.classic; },
    get old() { return i18n.media.modern; },
    get recent() { return i18n.media.recent; },
};
export type Era = keyof typeof ERA_LABELS;
export const ERAS = Object.keys(ERA_LABELS) as Era[];

/** Без ограничения по эпохе в выборку входят и тайтлы без даты. */
export function matchesEra(year: number, eras: readonly Era[]): boolean {
    if (!eras.length || eras.length === ERAS.length) return true;
    return Number.isInteger(year) && year > 0 && eras.includes(year < oldFrom ? 'ancient' : year < newFrom ? 'old' : 'recent');
}

const catalog = distribution(0, Infinity);
const ancient = distribution(1, oldFrom - 1);
const old = distribution(oldFrom, newFrom - 1);
const recent = distribution(newFrom, Infinity);
const windows = new Map<number, Distribution>();

/** Накопленные охваты позволяют учитывать все совпадения одним двоичным поиском. */
interface Distribution {
    counts: number[];
    cumulative: number[];
    total: number;
}

/** Определяет популярность по опорному каталогу независимо от состава списка пользователя. */
export function popularityById(works: readonly Work[]): PopularityById {
    const result = new Map<WorkId, Popularity>();
    for (const work of works) {
        const count = work.completedCount;
        if (count === undefined) continue;
        if (!Number.isSafeInteger(count) || count < 0) throw new Error('Некорректное число пользователей со статусом completed.');

        const year = Number(work.releaseDate?.slice(0, 4));
        const index = popularityIndex(count, year);
        const group = index <= nicheP ? 'niche' : index >= popularP ? 'popular' : 'medium';
        result.set(work.id, { index, group });
    }
    return result;
}

/** Смешивает перцентили эпохи и окна выпуска, не перенося соседние годы через границы эпох. */
function popularityIndex(count: number, year: number): number {
    if (!Number.isInteger(year) || year < 1) return percentile(catalog, count);
    if (year < oldFrom) return percentile(ancient, count);

    const isRecent = year >= newFrom;
    const weight = isRecent ? newWeight : oldWeight;
    const epoch = percentile(isRecent ? recent : old, count);
    let sample = windows.get(year);
    if (!sample) {
        const from = Math.max(year - radius, isRecent ? newFrom : oldFrom);
        const to = isRecent ? year + radius : Math.min(year + radius, newFrom - 1);
        sample = distribution(from, to);
        windows.set(year, sample);
    }
    // Для новых лет, ещё не попавших в снимок, остаётся ориентир эпохи.
    if (!sample.total) return epoch;
    return ((100 - weight) * epoch + weight * percentile(sample, count)) / 100;
}

/** Возвращает долю всех отметок completed у тайтлов с таким же или меньшим охватом. */
function percentile(sample: Distribution, count: number): number {
    const { counts, cumulative, total } = sample;
    let left = 0;
    let right = counts.length;
    while (left < right) {
        const mid = Math.floor((left + right) / 2);
        if (counts[mid]! <= count) left = mid + 1;
        else right = mid;
    }
    return 100 * cumulative[left]! / total;
}

/** Группирует охваты из снимка по включительному интервалу годов. */
function distribution(from: number, to: number): Distribution {
    const counts = Object.entries(countsByYear)
        .filter(([year]) => Number(year) >= from && Number(year) <= to)
        .flatMap(([, values]) => values)
        .sort((a, b) => a - b);
    let total = 0;
    const cumulative = [0];
    for (const count of counts) {
        total += count;
        cumulative.push(total);
    }
    return { counts, cumulative, total };
}

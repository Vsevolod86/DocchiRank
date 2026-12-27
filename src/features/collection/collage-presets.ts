import { POPULARITY_SETTINGS, PRESET_COVER_SETTINGS } from '../../config/classification';
import type { TitleClassification } from '../../entities/collection/classification';
import type { Popularity } from '../../entities/collection/popularity';

export const presetNames = {
    opinion: 'Вопреки обществу',
    taste: 'Мой вкус',
} as const;
export type CollagePreset = keyof typeof presetNames;

const rows = {
    opinion: { 'high-low': 'Люблю вопреки', 'low-high': 'Не разделяю восторга' },
    taste: { popular: 'Люблю вместе со всеми', niche: 'Скрытые жемчужины', 'high-low': 'Люблю вопреки' },
};
type PresetRow = keyof typeof rows.taste | keyof typeof rows.opinion;
const { popularP, nicheP } = POPULARITY_SETTINGS;
const { limits, franchisePenalty } = PRESET_COVER_SETTINGS;

export interface ClassifiedTitle {
    id: string;
    place: number; // Место с нуля в полном рейтинге, общее для ничьих.
    franchise: string | null;
    ratings: TitleClassification['ratings'];
    popularity: Popularity['group'] | undefined;
    popularityIndex: number | undefined;
}

/** Отличает тематические форматы от обычных макетов коллажа. */
export function isCollagePreset(layout: string): layout is CollagePreset {
    return Object.hasOwn(presetNames, layout);
}

/** Общий допуск для фильтров, обложек и замен. Расхождение приоритетнее нишевой категории. */
export function presetGroup(layout: CollagePreset, { ratings, popularityIndex }: ClassifiedTitle): PresetRow | undefined {
    if (!ratings) return undefined;
    const user = ratings.user.zScore;
    const community = ratings.community.zScore;
    if (!Number.isFinite(user) || !Number.isFinite(community)) return undefined;

    if (user >= limits.favorite && community <= -limits.cool && meetsGap(user - community, limits.loveGap)) {
        return 'high-low';
    }
    if (layout === 'opinion') {
        return user <= -limits.dislike && community >= limits.acclaim && meetsGap(community - user, limits.dislikeGap)
            ? 'low-high' : undefined;
    }
    if (user < limits.favorite || !hasPopularity(popularityIndex)) return undefined;
    if (popularityIndex >= popularP && community >= limits.agreement) return 'popular';
    if (popularityIndex <= nicheP) return 'niche';
    return undefined;
}

/** Возвращает список замен по базовому баллу и обложки с учётом ручных позиций и франшиз. */
export function presetGroups<T extends ClassifiedTitle>(
    layout: CollagePreset, ranked: readonly T[], columns: number, saved: ReadonlyMap<string, string>, placeCount: number,
) {
    const candidates = ranked.flatMap((work, index) => {
        const key = presetGroup(layout, work);
        return key ? [{ key, work, index, score: presetScore(key, work, placeCount) }] : [];
    });
    const groups = Object.entries(rows[layout]).map(([key, label]) => {
        const works = candidates.filter(item => item.key === key)
            .sort((a, b) => b.score - a.score).map(item => item.work);
        const count = Math.min(columns, works.length);
        const chosen: T[] = [];
        for (let i = 0; i < count; i++) {
            const id = saved.get(key + ':' + i);
            const restored = id && works.find(item => item.id === id);
            // При возврате к пяти обложкам прежняя замена может уже стоять в первой тройке.
            if (restored && !chosen.includes(restored)) chosen[i] = restored;
        }
        return { key, label, works, chosen, count };
    });

    const franchises = new Set(groups.flatMap(group => group.chosen.map(item => item.franchise)));
    // Сначала заполняем редкие категории, где меньше альтернатив для одной франшизы.
    for (const { key, chosen, count } of [...groups].sort((a, b) => a.works.length - b.works.length)) {
        const available = candidates.filter(item => item.key === key && !chosen.includes(item.work));
        const automatic: typeof candidates = [];
        const free = count - chosen.filter(Boolean).length;
        while (automatic.length < free) {
            // При равенстве баллов оставляем первого в порядке рейтинга.
            const next = available.reduce((best, item) => adjusted(item) > adjusted(best) ? item : best);
            available.splice(available.indexOf(next), 1);
            automatic.push(next);
            franchises.add(next.work.franchise);
        }
        // Порядок рейтинга распространяется только на автоматически заполненные места.
        if (key === 'popular' || key === 'niche') automatic.sort((a, b) => a.index - b.index);
        for (let i = 0; i < count; i++) {
            chosen[i] ??= automatic.shift()!.work;
        }
    }
    return groups.filter(group => group.works.length > 0);

    /** Повтор уже выбранной франшизы снижает балл один раз независимо от числа её обложек. */
    function adjusted({ work, score }: typeof candidates[number]): number {
        return work.franchise && franchises.has(work.franchise) ? score - franchisePenalty : score;
    }
}

/** Учитывает погрешность вычитания на самой границе, например для 0,7 − (−0,35). */
function meetsGap(gap: number, minimum: number): boolean {
    return minimum - gap <= Number.EPSILON * minimum;
}

/** Нулевой охват даёт известный индекс и участвует в расчёте со своим весом. */
function hasPopularity(index: number | undefined): index is number {
    return typeof index === 'number' && index >= 0 && index <= 100;
}

/** Нормирует отклонения и место по постоянным шкалам, независимо от текущих фильтров. */
function presetScore(key: PresetRow, { ratings, popularityIndex, place }: ClassifiedTitle, placeCount: number): number {
    const personal = Math.min(1, Math.abs(ratings!.user.zScore) / 2);
    const community = Math.min(1, Math.abs(ratings!.community.zScore) / 2);
    const ratio = placeCount > 1 ? place / (placeCount - 1) : 0.5;
    const position = key === 'low-high' ? ratio : 1 - ratio;
    const { popular, niche, contrast } = PRESET_COVER_SETTINGS;
    if (key === 'popular') {
        const reach = (popularityIndex! - popularP) / (100 - popularP);
        const total = popular.personal + popular.position + popular.community + popular.reach;
        return personal * popular.personal / total + position * popular.position / total
            + community * popular.community / total + reach * popular.reach / total;
    }
    if (key === 'niche') {
        const rarity = (nicheP - popularityIndex!) / nicheP;
        const total = niche.personal + niche.position + niche.rarity;
        return personal * niche.personal / total + position * niche.position / total + rarity * niche.rarity / total;
    }

    const distance = (personal + community) / 2;
    const balance = Math.min(personal, community);
    const reach = hasPopularity(popularityIndex) ? popularityIndex / 100 : undefined;
    const reachWeight = reach === undefined ? 0 : contrast.reach;
    const total = contrast.distance + contrast.balance + contrast.position + reachWeight;
    return distance * contrast.distance / total + balance * contrast.balance / total
        + position * contrast.position / total + (reach ?? 0) * reachWeight / total;
}

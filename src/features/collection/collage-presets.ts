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

export interface ClassifiedTitle {
    id: string;
    franchise: string | null;
    ratings: TitleClassification['ratings'];
    popularity: Popularity['group'] | undefined;
}

/** Отличает тематические форматы от обычных макетов коллажа. */
export function isCollagePreset(layout: string): layout is CollagePreset {
    return Object.hasOwn(presetNames, layout);
}

/** Отводит каждому тайтлу одну группу, отдавая приоритет редкому расхождению оценок. */
export function presetGroup(layout: CollagePreset, { ratings, popularity }: ClassifiedTitle) {
    if (!ratings) return undefined;
    const { group } = ratings;
    if (group === 'high-low') return group;
    if (layout === 'opinion') return group === 'low-high' ? group : undefined;
    if (group.startsWith('high-') && (popularity === 'popular' || popularity === 'niche')) return popularity;
    return undefined;
}

/** Сохраняет ручные замены, предпочитая разные франшизы при автозаполнении рядов. */
export function presetGroups<T extends ClassifiedTitle>(
    layout: CollagePreset, ranked: readonly T[], columns: number, saved: ReadonlyMap<string, string>,
) {
    const groups = Object.entries(rows[layout]).map(([key, label]) => {
        const works = ranked.filter(item => presetGroup(layout, item) === key);
        if (key !== 'popular' && key !== 'niche') {
            works.sort((a, b) => disagreement(b) - disagreement(a));
        }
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
    for (const { works, chosen, count } of [...groups].sort((a, b) => a.works.length - b.works.length)) {
        for (let i = 0; i < count; i++) {
            if (chosen[i]) continue;
            const available = works.filter(item => !chosen.includes(item));
            const next = available.find(item => !item.franchise || !franchises.has(item.franchise)) ?? available[0]!;
            chosen[i] = next;
            franchises.add(next.franchise);
        }
    }
    return groups.filter(group => group.works.length > 0);
}

/** Сопоставляет отклонения с учётом разного разброса личных оценок и Shikimori. */
function disagreement({ ratings }: ClassifiedTitle): number {
    return Math.abs(ratings!.user.zScore - ratings!.community.zScore);
}

import { indexWorks, type WorksById } from '../work/work-index';
import { CLASSIFICATION_SETTINGS } from '../../config/classification';
import catalogData from '../../catalog/community-scores.json?raw';
import { smoothedTagScore } from './tag-score';
import type { Score } from '../work/list-entry';
import type { ListMedia, Work, WorkId } from '../work/model';
import { popularityById, type Popularity } from './popularity';
import { validateScore } from '../rating/ratings';

export type ScoreLevel = 'low' | 'normal' | 'high';

/** Первая часть ключа — уровень личной оценки, вторая — уровень оценки Shikimori. */
export type RatingGroup = `${ScoreLevel}-${ScoreLevel}`;

/** Отклонение от ориентира по жанрам и темам в единицах разброса всей шкалы. */
export interface ScoreDeviation {
    score: number;
    expected: number;
    zScore: number;
}

/** Оценки и охват доступны независимо друг от друга. */
export interface TitleClassification {
    ratings: {
        group: RatingGroup;
        user: ScoreDeviation;
        community: ScoreDeviation;
    } | null;
    popularity: Popularity | null;
}

interface RatedTitle {
    id: WorkId;
    user: Score;
    community: number;
    tags: string[];
}

/** Классифицирует текущий рейтинг по итоговым баллам DocchiRank до фильтрации коллажей. */
export function classifyTitles(
    { works, orderedIds, media = 'anime' }: { works: readonly Work[]; orderedIds: readonly WorkId[]; media?: ListMedia },
    grades: Readonly<Record<WorkId, Score>>,
    popularity = popularityById(works), worksById = indexWorks(works),
): ReadonlyMap<WorkId, TitleClassification> {
    const rated = pairedScores(worksById, works.length, orderedIds, grades);
    const users = rated.length >= 2 ? summarize(rated.map(({ id, tags, user }) =>
        ({ id, tags, score: user, weight: 1 }))) : null;
    const communities = users ? animeSample() : null;
    const pairs = new Map(rated.map(title => [title.id, title]));
    const result = new Map<WorkId, TitleClassification>();
    for (const id of orderedIds) {
        const title = pairs.get(id);
        const user = title && users && deviation(title, title.user, users, users.entries.get(id));
        // ID манги и аниме независимы. В опорной выборке есть только аниме.
        const community = title && communities && deviation(title, title.community, communities,
            media === 'anime' ? communities.entries.get(id) : undefined);
        result.set(id, {
            ratings: user && community ? {
                group: `${scoreLevel(user.zScore, 'user')}-${scoreLevel(community.zScore, 'community')}`,
                user, community,
            } : null,
            popularity: popularity.get(id) ?? null,
        });
    }
    return result;
}

/** Выбирает пары для классификации и различает ID жанров и тем. */
function pairedScores(
    byId: WorksById, workCount: number, orderedIds: readonly WorkId[], grades: Readonly<Record<WorkId, Score>>,
): RatedTitle[] {
    if (byId.size !== workCount || new Set(orderedIds).size !== orderedIds.length) {
        throw new Error('В коллекции или рейтинге повторяются ID тайтлов.');
    }

    const rated: RatedTitle[] = [];
    for (const id of orderedIds) {
        const work = byId.get(id);
        if (!work) throw new Error('В коллекции отсутствует тайтл из рейтинга.');

        const user = grades[id];
        const community = work.communityScore;
        if (user === undefined || community === null) continue;
        validateScore(user);
        if (!Number.isFinite(community) || community < 0 || community > 10) throw new Error('Некорректная оценка Shikimori.');

        const tags = [
            ...(work.genres ?? []).map(tag => 'genre:' + tag.id),
            ...(work.themes ?? []).map(tag => 'theme:' + tag.id),
        ];
        rated.push({ id, user, community, tags });
    }

    return rated;
}

interface Observation {
    id: WorkId;
    score: number;
    weight: number;
    tags: string[];
}

/** Взвешенные суммы и исходные вклады для исключения самого тайтла. */
interface Sample {
    entries: Map<WorkId, Observation>;
    tags: Map<string, { sum: number; weight: number }>;
    total: number;
    size: number;
    sigma: number;
}

let catalog: Sample | undefined;

/** Готовит общую шкалу аниме один раз при первом открытии коллажей. */
function animeSample(): Sample {
    if (catalog) return catalog;
    const rows: [WorkId, number, number, ...string[]][] = JSON.parse(catalogData);
    const entries = rows.map(([id, score, votes, ...tags]) => ({
        id, score, tags, weight: (1 + votes) ** CLASSIFICATION_SETTINGS.alpha,
    }));
    // Средний вес 1 сохраняет смысл веса сглаживания при изменении α.
    const factor = entries.length / entries.reduce((sum, item) => sum + item.weight, 0);
    for (const entry of entries) entry.weight *= factor;
    catalog = summarize(entries);
    return catalog;
}

/** Считает разброс на всей выборке до исключения отдельных наблюдений. */
function summarize(entries: Observation[]): Sample {
    const tags = new Map<string, { sum: number; weight: number }>();
    let total = 0;
    for (const { score, weight, tags: keys } of entries) {
        total += score * weight;
        for (const key of keys) {
            const tag = tags.get(key) ?? { sum: 0, weight: 0 };
            tag.sum += score * weight;
            tag.weight += weight;
            tags.set(key, tag);
        }
    }
    const size = entries.length;
    const mean = total / size;
    const sigma = entries.every(item => item.score === entries[0]!.score) ? 0
        : Math.sqrt(entries.reduce((sum, item) => sum + item.weight * (item.score - mean) ** 2, 0) / size);
    return { entries: new Map(entries.map(item => [item.id, item])), tags, total, size, sigma };
}

/** Сравнивает текущий балл с ориентиром без вклада этого ID в исходном снимке. */
function deviation(title: RatedTitle, score: number, sample: Sample, original: Observation | undefined): ScoreDeviation {
    const contribution = original ? original.score * original.weight : 0;
    const total = sample.total - contribution;
    const size = sample.size - (original?.weight ?? 0);
    let sum = 0;
    for (const key of title.tags) {
        const tag = sample.tags.get(key);
        // Жанры и темы в загруженной коллекции могут отличаться от снимка.
        const ownWeight = original?.tags.includes(key) ? original.weight : 0;
        const tagSum = (tag?.sum ?? 0) - (ownWeight ? contribution : 0);
        const weight = (tag?.weight ?? 0) - ownWeight;
        sum += smoothedTagScore(tagSum, weight, total, size, CLASSIFICATION_SETTINGS.tagWeight);
    }
    const expected = title.tags.length ? sum / title.tags.length : total / size;
    return { score, expected, zScore: sample.sigma ? (score - expected) / sample.sigma : 0 };
}

/** Относит точное попадание на порог к крайней категории. */
function scoreLevel(zScore: number, scale: 'user' | 'community'): ScoreLevel {
    if (zScore >= CLASSIFICATION_SETTINGS.high) return 'high';
    if (zScore <= CLASSIFICATION_SETTINGS.low[scale]) return 'low';
    return 'normal';
}

import { tagName } from '../../entities/work/tags';
import { i18n } from '../../shared/i18n/i18n';
import { classifyTitles } from '../../entities/classification/classification';
import { tagRanking } from '../../entities/collection/genres';
import type { Collection } from '../../entities/collection/model';
import type { WorkTag } from '../../entities/work/model';
import type { PopularityById } from '../../entities/classification/popularity';
import { unknownKind } from '../../entities/classification/filters';
import { title } from '../../entities/work/presentation';
import { indexWorks } from '../../entities/work/work-index';
import type { ResultViewData } from '../rating/result-view-data';

/** Оценки и места относятся ко всему рейтингу, независимо от фильтров редактора. */
export function shareViewData(collection: Collection, result: Pick<ResultViewData, 'groups' | 'grades'>,
    collectionPopularity: PopularityById) {
    const works = indexWorks(collection.works);
    const classifications = classifyTitles(collection, result.grades, collectionPopularity, works);
    const places = new Map<string, number>();
    result.groups.forEach((group, place) => group.forEach(id => places.set(id, place)));
    const ranked = collection.orderedIds.map((id, index) => {
        const work = works.get(id)!;
        const { ratings, popularity } = classifications.get(id)!;
        return {
            id, place: places.get(id) ?? index, genres: copyTags(work.genres), themes: copyTags(work.themes),
            russian: title(work), original: work.name,
            kind: work.kind ?? unknownKind(collection.media), cover: work.coverUrl, year: Number(work.releaseDate?.slice(0, 4)),
            ratings, popularity: popularity?.group, popularityIndex: popularity?.index, franchise: work.franchise ?? null,
        };
    });
    const heading = collection.media === 'anime' ? i18n.share.myTopAnime : i18n.share.mangaHeading;
    const ranking = tagRanking(collection);
    const tag = ranking ? tagName(ranking.tag) : '';
    const author = collection.profile.nickname;
    return {
        id: collection.id, media: collection.media, canRefresh: collection.profile.source === 'shikimori',
        ranked, heading, tag, author, groupCount: result.groups.length,
    };
}

export type ShareViewData = ReturnType<typeof shareViewData>;
export type ShareTitle = ShareViewData['ranked'][number];

function copyTags(tags: readonly WorkTag[] = []) {
    return tags.map(tag => ({ ...tag }));
}

function sameTags(a: WorkTag[], b: WorkTag[]): boolean {
    return a.length === b.length && a.every(({ id, name, russian }, i) => id === b[i]!.id && name === b[i]!.name && russian === b[i]!.russian);
}

/** Сравнивает снимки по входам редактора, включая данные для подбора и окна замен. */
export function sameShareData(a: ShareViewData, b: ShareViewData): boolean {
    return a.id === b.id && a.media === b.media && a.canRefresh === b.canRefresh
        && a.heading === b.heading && a.tag === b.tag && a.author === b.author && a.groupCount === b.groupCount
        && a.ranked.length === b.ranked.length && a.ranked.every((item, i) => {
            const next = b.ranked[i]!;
            return item.id === next.id && item.place === next.place && item.russian === next.russian
                && item.original === next.original && item.cover === next.cover && item.kind === next.kind
                && Object.is(item.year, next.year) && item.franchise === next.franchise
                && item.popularity === next.popularity && item.popularityIndex === next.popularityIndex
                && item.ratings?.group === next.ratings?.group
                && item.ratings?.user.score === next.ratings?.user.score
                && item.ratings?.user.zScore === next.ratings?.user.zScore
                && item.ratings?.community.score === next.ratings?.community.score
                && item.ratings?.community.zScore === next.ratings?.community.zScore
                && sameTags(item.genres, next.genres) && sameTags(item.themes, next.themes);
        });
}

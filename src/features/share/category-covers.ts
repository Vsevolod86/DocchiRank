import { CATEGORY_COVER_SETTINGS } from '../../config/classification';
import type { ClassifiedTitle } from './collage-presets';

/** Упорядочивает жанр или тему по личной σ и месту. Только автоподбор передаёт уже выбранные обложки. */
export function categoryCoverOptions<T extends ClassifiedTitle>(ranked: readonly T[], selected: readonly T[] = []): T[] {
    const { personalWeight, franchisePenalty } = CATEGORY_COVER_SETTINGS;
    // Занятые тайтлы тоже задают шкалу категории, даже когда их нельзя выбрать повторно.
    let min = Infinity;
    let max = -Infinity;
    for (const { ratings } of ranked) {
        if (!ratings) continue;
        min = Math.min(min, ratings.user.zScore);
        max = Math.max(max, ratings.user.zScore);
    }

    const options = ranked.map((work, index) => {
        const position = 1 - index / Math.max(1, ranked.length - 1);
        const sigma = work.ratings?.user.zScore;
        const score = sigma !== undefined && max > min
            ? personalWeight * ((sigma - min) / (max - min)) + (1 - personalWeight) * position
            : position;
        const repeat = work.franchise && selected.some(other => other.franchise === work.franchise);
        return { work, known: sigma !== undefined, score: score - (repeat ? franchisePenalty : 0) };
    });
    // При равенстве оценок сохраняем порядок рейтинга, при пропусках сначала предлагаем тайтлы с σ.
    options.sort((a, b) => Number(b.known) - Number(a.known) || b.score - a.score);
    return options.map(option => option.work);
}

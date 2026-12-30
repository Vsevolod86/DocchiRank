import { i18n, format } from '../../shared/i18n/i18n';
import { changeCounts, topScoreChanges } from '../../features/rating/chart-data';
import { title } from '../../entities/work/presentation';
import type { WorkIndex } from '../../entities/work/work-index';
import type { RatingChange, ResultViewData } from '../../features/rating/result-view-data';
import { scorePairs, topRatedTags } from '../../features/rating/result-view-data';
import { escapeHtml } from '../../shared/lib/escape-html';
import { panelGroupToggle, panelSection, type PanelGroup } from '../panel/group-toggle';
import { renderSelect } from '../../shared/ui/select';
import { renderBarChart } from '../../shared/ui/bar-chart';

export const statisticsTops = [
    { value: 'gains', get label() { return i18n.statistics.scoreIncreases; } },
    { value: 'losses', get label() { return i18n.statistics.scoreDecreases; } },
    { value: 'genre', get label() { return i18n.media.genres; } },
    { value: 'theme', get label() { return i18n.media.themes; } },
] as const;

export type StatisticsTop = typeof statisticsTops[number]['value'];

/** Оборачивает статистику в сворачиваемую секцию боковой панели. */
export function ratingStatistics(content: string, collapsed: boolean): string {
    return panelSection({
        group: 'statistics', label: i18n.navigation.statistics, headingId: 'rating-statistics-heading',
        className: 'panel-section rating-statistics', collapsed, contentMarkup: content,
    });
}

/** Показывает диаграмму и выбранный топ в панели и мобильном окне. */
export function ratingStatisticsContent(index: WorkIndex, data: ResultViewData, collapsed: Readonly<Record<PanelGroup, boolean>>, category: StatisticsTop): string {
    if (!data.changes.size) return `<p class="small muted">${i18n.result.noScoresAssignedYet}</p>`;
    const pairs = scorePairs(index, data);
    const chart = `<h3 class="statistics-title">${panelGroupToggle('ratingChart', i18n.statistics.scoreChangeChart, collapsed.ratingChart)}</h3>`
        + (collapsed.ratingChart ? '' : ratingChangeChart(data.changes));
    const tags = category === 'genre' || category === 'theme' ? topRatedTags(pairs, category) : [];
    const more = category === 'genre' ? 'moreGenres' : 'moreThemes';
    const expanded = tags.length > 5 && !collapsed[more];
    const heading = `<h3 class="statistics-title">${panelGroupToggle('statisticsTop', expanded ? i18n.statistics.allRanks : i18n.statistics.top5, collapsed.statisticsTop)}</h3>`;
    if (collapsed.statisticsTop) return chart + heading;
    const picker = renderSelect({
        name: 'statistics-top', value: category, options: statisticsTops, appearance: 'outlined',
        attributes: { 'aria-label': i18n.statistics.topCategory },
    });
    const list = category === 'gains' || category === 'losses' ? topChanges(category === 'gains' ? 1 : -1) : tagList();
    return chart + `<div class="statistics-top-heading">${heading}${picker}</div>` + list;

    /** При равной разнице баллов сохраняет итоговый порядок тайтлов. */
    function topChanges(direction: 1 | -1): string {
        const top = topScoreChanges(pairs, direction);
        if (!top.length) return `<p class="small muted">${direction === 1 ? i18n.statistics.noScoresIncreased : i18n.statistics.noScoresDecreased}</p>`;
        return `<ol class="rating-movers">${top.map(({ work, before, after, delta }) => `<li>
            <button type="button" class="rating-mover-link" data-action="show-result-row" data-work-id="${escapeHtml(work.id)}" title="${i18n.statistics.showInRanking}">
            <span>${escapeHtml(title(work))}</span>
            ${movement(before, after, delta)}
            </button>
          </li>`).join('')}</ol>`;
    }

    /** Сохраняет выбранную длину списка независимо от сворачивания раздела. */
    function tagList(): string {
        if (!tags.length) return `<p class="small muted">${i18n.statistics.noComparisonData}</p>`;
        const limited = !expanded;
        const toggle = tags.length > 5 ? `<button type="button" class="statistics-more" data-action="toggle-panel-group"
            data-panel-group="${more}" aria-expanded="${!limited}">${limited ? i18n.statistics.showAll : i18n.statistics.hideAll}</button>` : '';
        const visible = limited ? tags.slice(0, 5) : tags;
        return `<ol class="rating-movers tag-movers">
          ${visible.map(({ name, count, before, after }) => `<li>
            <span>${escapeHtml(name)} <span class="muted">(${count})</span></span>
            ${movement(before, after, before - after, '№')}
          </li>`).join('')}</ol>` + toggle;
    }
}

/** Выравнивает исходное значение, новое значение и разницу в отдельных колонках. */
function movement(before: number, after: number, delta: number, prefix = ''): string {
    const tone = delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'muted';
    return `<span class="rating-mover-scores"><span>${prefix}${before}</span> <span>→</span> <span>${prefix}${after}</span> <b class="${tone}">${delta > 0 ? '+' : ''}${delta}</b></span>`;
}

/** Строит столбики с общей шкалой и текстовыми подписями для всех категорий. */
function ratingChangeChart(changes: ReadonlyMap<string, RatingChange>): string {
    const bars = changeCounts(changes);
    const description = bars.map(bar => `${bar.description}: ${bar.count}`).join(', ');
    return renderBarChart({
        className: 'rating-change-chart', bars, description: format(i18n.statistics.scoreChangesByNumberOfTitles, { description }),
        barMarkup: ({ change, label, description, count }, height) => `<div class="rating-change-column" data-rating-change="${change}" title="${escapeHtml(`${description}: ${count}`)}">
            <div class="rating-change-track">
              ${count ? `<div class="rating-change-bar" style="height:${height}%"><span class="rating-change-count">${count}</span></div>` : ''}
            </div>
            <span class="rating-change-label">${escapeHtml(label)}</span>
          </div>`,
    });
}

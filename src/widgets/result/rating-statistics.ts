import { title } from '../../entities/anime/anime-card';
import type { Collection } from '../../entities/collection/model';
import type { RatingChange, ResultViewData } from '../../features/collection/result-view-data';
import { scorePairs, topRatedTags } from '../../features/collection/result-view-data';
import { escapeHtml } from '../../shared/lib/escape-html';
import { panelGroupToggle, type PanelGroup } from '../panel-group-toggle';

const buckets = [
    { change: -2, label: '≤-2', description: 'Снизились на 2 и больше' },
    { change: -1, label: '-1', description: 'Снизились на 1' },
    { change: 0, label: '0', description: 'Без изменений' },
    { change: 1, label: '+1', description: 'Выросли на 1' },
    { change: 2, label: '≥+2', description: 'Выросли на 2 и больше' },
    { change: 'new', label: 'Без оценки', description: 'Раньше без оценки' },
] as const satisfies readonly { change: RatingChange; label: string; description: string }[];

/** Оборачивает статистику в сворачиваемую секцию боковой панели. */
export function ratingStatistics(content: string, collapsed: boolean): string {
    return `<section class="panel-section rating-statistics ${collapsed ? 'is-collapsed' : ''}" aria-labelledby="rating-statistics-heading">
    <div class="panel-section-heading"><h2 id="rating-statistics-heading">${panelGroupToggle('statistics', 'Статистика', collapsed)}</h2></div>
    <div id="panel-statistics-options" class="panel-section-content" ${collapsed ? 'hidden' : ''}>
      ${content}
    </div>
  </section>`;
}

/** Показывает диаграмму и самые большие изменения на компьютере и телефоне. */
export function ratingStatisticsContent(collection: Collection, data: ResultViewData, collapsed: Readonly<Record<PanelGroup, boolean>>): string {
    if (!data.changes.size) return '<p class="small muted">Оценки ещё не назначены.</p>';
    const pairs = scorePairs(collection, data);
    return section('ratingChart', 'Диаграмма изменения оценок', ratingChangeChart(data.changes))
        + topChanges(1, 'Топ-5 по росту оценки') + topChanges(-1, 'Топ-5 по снижению оценки')
        + tagList('rankedGenres', topRatedTags(pairs, 'genre'))
        + tagList('rankedThemes', topRatedTags(pairs, 'theme'));

    /** Оставляет заголовок доступным при скрытом содержимом. */
    function section(group: PanelGroup, heading: string, content: string): string {
        return `<h3 class="statistics-title">${panelGroupToggle(group, heading, collapsed[group])}</h3>`
            + (collapsed[group] ? '' : content);
    }

    /** При равной разнице баллов сохраняет итоговый порядок тайтлов. */
    function topChanges(direction: 1 | -1, heading: string): string {
        const top = pairs.filter(item => direction * item.delta > 0)
            .sort((a, b) => direction * (b.delta - a.delta)).slice(0, 5);
        if (!top.length) return '';
        return section(direction === 1 ? 'ratingGains' : 'ratingLosses', heading,
            `<ol class="rating-movers">${top.map(({ work, before, after, delta }) => `<li>
            <button type="button" class="rating-mover-link" data-action="show-result-row" data-work-id="${escapeHtml(work.id)}" title="Показать в рейтинге">
            <span>${escapeHtml(title(work))}</span>
            ${movement(before, after, delta)}
            </button>
          </li>`).join('')}</ol>`);
    }

    /** Сохраняет выбранную длину списка независимо от сворачивания раздела. */
    function tagList(group: 'rankedGenres' | 'rankedThemes', tags: ReturnType<typeof topRatedTags>): string {
        if (!tags.length) return '';
        const genres = group === 'rankedGenres';
        const more = genres ? 'moreGenres' : 'moreThemes';
        const limited = tags.length > 5 && collapsed[more];
        const heading = genres ? (limited ? 'Топ-5 жанров' : 'Все жанры') : (limited ? 'Топ-5 тем' : 'Все темы');
        const toggle = tags.length > 5 ? `<button type="button" class="statistics-more" data-action="toggle-panel-group"
            data-panel-group="${more}" aria-expanded="${!limited}">${limited ? 'Показать все' : 'Скрыть все'}</button>` : '';
        const visible = limited ? tags.slice(0, 5) : tags;
        return section(group, heading, `<ol class="rating-movers tag-movers">
          ${visible.map(({ name, count, before, after }) => `<li>
            <span>${escapeHtml(name)} <span class="muted">(${count})</span></span>
            ${movement(before, after, before - after, '№')}
          </li>`).join('')}</ol>` + toggle);
    }
}

/** Выравнивает исходное значение, новое значение и разницу в отдельных колонках. */
function movement(before: number, after: number, delta: number, prefix = ''): string {
    const tone = delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'muted';
    return `<span class="rating-mover-scores"><span>${prefix}${before}</span> <span>→</span> <span>${prefix}${after}</span> <b class="${tone}">${delta > 0 ? '+' : ''}${delta}</b></span>`;
}

/** Строит столбики с общей шкалой и текстовыми подписями для всех категорий. */
function ratingChangeChart(changes: ReadonlyMap<string, RatingChange>): string {
    const counts = new Map<RatingChange, number>();
    for (const change of changes.values()) counts.set(change, (counts.get(change) ?? 0) + 1);
    const maximum = Math.max(1, ...counts.values());
    const bars = buckets.map(bucket => ({ ...bucket, count: counts.get(bucket.change) ?? 0 }));
    const description = bars.map(bar => `${bar.description}: ${bar.count}`).join(', ');
    return `<figure class="rating-change-chart" role="img" aria-label="${escapeHtml(`Изменения оценок, число тайтлов. ${description}`)}">
    ${bars.map(({ change, label, description, count }) => `<div class="rating-change-column" data-rating-change="${change}" title="${escapeHtml(`${description}: ${count}`)}">
      <div class="rating-change-track">
        ${count ? `<div class="rating-change-bar" style="height:${100 * count / maximum}%"><span class="rating-change-count">${count}</span></div>` : ''}
      </div>
      <span class="rating-change-label">${escapeHtml(label)}</span>
    </div>`).join('')}
  </figure>`;
}

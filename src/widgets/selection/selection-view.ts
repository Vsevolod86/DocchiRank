import { i18n, format, plural } from '../../shared/i18n/i18n';
import { renderEmptyState, renderStatusMessage } from '../../shared/ui/status-message';
import { cardLink, renderWorkCard } from '../../entities/work/work-card';
import { displayTitles, scoreText, statusText, title, type WorkDisplayFields } from '../../entities/work/presentation';
import type { WorksById } from '../../entities/work/work-index';
import { MIN_COMPARISON_TITLES } from '../../config/selection';
import type { Collection } from '../../entities/collection/model';
import type { ListEntry } from '../../entities/work/list-entry';
import type { ListMedia, Work } from '../../entities/work/model';
import type { PopularityById } from '../../entities/classification/popularity';
import { COMPARISON_MINIMUM_HINT } from '../../entities/collection/comparison';
import { tagName, tagOptions } from '../../entities/work/tags';
import { tagRanking } from '../../entities/collection/genres';
import type { TagRanking } from '../../entities/collection/genres';
import { COMPARISON_SCENARIOS, type ComparisonScenario } from '../../features/selection/comparison-scenarios';
import { collectionSummary, importError } from '../../features/import-list/import-feedback';
import type { ImportStatus } from '../../features/import-list/list-import';
import type { DisplayFilters } from '../../features/selection/filters';
import { sortEntries } from '../../features/selection/list-order';
import type { ListSort } from '../../features/selection/list-order';
import { selectionDetails, selectionEstimate } from '../../features/selection/selection';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { renderCard } from '../../shared/ui/card';
import { renderInput } from '../../shared/ui/input';

/** Настройки выборки и состояние, которое показывает виджет набора. */
export interface SelectionViewOptions {
    cardLayout: 'compact' | 'large' | 'list';
    displayFields: Readonly<WorkDisplayFields>;
    filters: DisplayFilters;
    popularity: PopularityById;
    listSort: ListSort;
    scenario: ComparisonScenario;
    tagPickerOpen: boolean;
    selectedTag: Pick<TagRanking, 'kind' | 'tag'> | null;
    canResumeSelection: boolean;
    import: Readonly<ImportStatus>;
    comparisonError: string | null;
    comparisonComplete: boolean;
    remainingEstimate: number | undefined;
}



/** Показывает примерный объём работы, пока точное число вопросов зависит от ответов. */
export function selectionEstimateLabel(collection: Collection, scenario: ComparisonScenario, count: number, remaining?: number): string {
    const estimate = selectionEstimate(collection, scenario, count, remaining);
    if (estimate === 0) return i18n.selection.noComparisonsNeeded;
    return (count === 2 ? '' : '≈ ') + plural(i18n.selection.comparisons, estimate);
}

/** Показывает доступные произведения с независимыми флажками выбора. */
export function selectionView(collection: Collection, state: SelectionViewOptions, canCompare: boolean): string {
    const media = collection.media;
    const details = selectionDetails(collection, state.filters, state.scenario, state.popularity);
    const entries = sortEntries(details.worksById, details.entries, state.listSort);
    const works = details.worksById;
    const refresh = collection.profile.source === 'shikimori' ? renderButton({
        label: i18n.selection.refreshList, variant: 'icon', disabled: state.import.loading,
        attributes: { 'data-action': 'refresh', title: i18n.selection.refreshList },
        iconPaths: '<path d="M20 10a8 8 0 0 0-14-5L3 8m0-5v5h5m-4 6a8 8 0 0 0 14 5l3-3m0 5v-5h-5"/>',
    }) : '';
    return `<section>
    <header class="selection-heading">
      ${collectionSummary(collection.profile.nickname, state.import, i18n.selection.selectionLoaded, refresh)}
      ${importError(state.import)}
      ${state.import.skippedWorks ? renderStatusMessage({
        className: 'import-warning small', text: plural(i18n.import.skippedWorks, state.import.skippedWorks),
      }) : ''}
      <h1 tabindex="-1" data-selection-heading>${i18n.selection.whatShallWeCompare}</h1><p class="lead">${format(i18n.selection.selectionHint, { media: media === 'manga' ? i18n.selection.mangaAndLightNovels : i18n.import.anime })}</p>
    </header>
    ${scenarioCards(collection, state, canCompare)}
    ${state.comparisonError ? `<p class="import-error" role="alert">${escapeHtml(state.comparisonError)}</p>` : ''}
    <div class="selection-content">
    <div class="selection-toolbar">
      <div class="selection-counts">
        <span id="selection-count" role="status">${details.countLabel}</span>
        <span id="selection-estimate" role="status" ${canCompare ? '' : 'hidden'}>${canCompare
            ? selectionEstimateLabel(collection, state.scenario, details.selectedCount, state.remainingEstimate) : ''}</span>
        <span class="filter-count" role="status">${format(i18n.selection.showingOf, { shown: entries.length, total: details.eligibleCount })}</span>
      </div>
      <div class="selection-controls">
        ${renderButton({
          label: details.actionLabel, variant: 'primary', disabled: state.import.loading || entries.length === 0,
          attributes: { 'data-action': 'select-all', title: i18n.selection.toggleAllVisibleTitles },
        })}
        ${layoutControls(state)}
      </div>
    </div>
    ${entries.length === 0 ? renderEmptyState(state.scenario === 'tag' && !tagRanking(collection) ? i18n.selection.chooseAGenreOrThemeIn
        : collection.entries.length === 0 ? i18n.selection.theListIsEmpty : i18n.selection.noMatches) : ''}
    ${state.cardLayout === 'list' ? selectionTable(media, entries, state, works, details.selected) : `<div id="anime-cards" class="anime-grid ${state.cardLayout}">${entries.map(entry => {
        const anime = works.get(entry.workId)!;
        return selectionCard(anime, entry, {
            fields: state.displayFields, media,
            selected: details.selected.has(anime.id), disabled: state.import.loading,
        });
    }).join('')}</div>`}
    </div>
  </section>`;
}

/** Добавляет к карточке произведения флажок выбора. */
export function selectionCard(anime: Work, entry: ListEntry, { fields, media = 'anime', selected, disabled }: {
    fields: Readonly<WorkDisplayFields>; media?: ListMedia; selected: boolean; disabled: boolean;
}): string {
    return renderWorkCard(anime, entry, {
        tag: 'label', fields, media, selected, attributes: { 'data-anime': anime.id },
        coverControl: workSelectionInput(anime, selected, disabled),
    });
}

/** Показывает сценарии и размещает переход внутри выбранной карточки. */
function scenarioCards(collection: Collection, state: SelectionViewOptions, canCompare: boolean): string {
    return `<section class="comparison-scenarios" aria-labelledby="scenario-heading">
    <h2 id="scenario-heading">${i18n.selection.whatWouldYouLikeToDo}</h2>
    <div class="scenario-grid" data-scenarios>
    ${COMPARISON_SCENARIOS.filter(scenario => scenario.key !== 'resume' || state.canResumeSelection).map(scenario => {
        const active = state.scenario === scenario.key;
        const selectionHint = scenario.key === 'tag' && !tagRanking(collection)
            ? i18n.selection.chooseTagFirst : COMPARISON_MINIMUM_HINT();
        const tagOpen = scenario.key === 'tag' && state.tagPickerOpen;
        return renderCard({ tag: 'article', padded: false,
            attributes: { 'data-active-scenario': active ? scenario.key : undefined },
            className: `scenario-card${active ? ' active' : ''}${tagOpen ? ' tag-open' : ''}`, contentMarkup: `
        <label class="scenario-option">${renderInput({
            type: 'radio', name: 'comparison-scenario', value: scenario.key, checked: active, disabled: state.import.loading,
        })}
          <span><strong class="card-title">${scenario.title}</strong><span class="scenario-description">${scenario.description}</span></span></label>
        <div class="scenario-footer">
          ${scenario.key === 'tag' ? tagPicker(collection, state) : ''}
          ${active ? `<div class="scenario-action">
            <p id="selection-hint" class="muted small" ${canCompare ? 'hidden' : ''}>${selectionHint}</p>
            ${renderButton({
              label: scenario.key === 'resume' ? i18n.import.resume
                  : scenario.key === 'tag' && collection.session && !state.comparisonComplete ? i18n.selection.continueComparing : i18n.selection.goToComparison,
              variant: 'primary', disabled: !canCompare || state.import.loading, attributes: { 'data-action': 'start-comparison' },
          })}</div>` : ''}
        </div>
        ` });
    }).join('')}</div>
  </section>`;
}

/** Показывает жанры и темы коллекции с числом тайтлов в каждом варианте. */
function tagPicker(collection: Collection, state: SelectionViewOptions): string {
    const selected = state.selectedTag;
    const groups = state.tagPickerOpen ? (['genre', 'theme'] as const).map(kind => ({
        kind, options: tagOptions(collection.works, kind).filter(option => option.count >= MIN_COMPARISON_TITLES),
    })).filter(group => group.options.length > 0) : [];

    return `<div class="scenario-tag-picker">
      ${renderButton({
        label: selected ? tagName(selected.tag) : i18n.selection.chooseGenreOrTheme, variant: 'secondary', disabled: state.import.loading,
        attributes: { 'data-action': 'toggle-tag-picker', 'aria-expanded': String(state.tagPickerOpen), 'aria-controls': 'tag-options' },
    })}
      <div id="tag-options" ${state.tagPickerOpen ? '' : 'hidden'}>
        ${groups.length ? groups.map(({ kind, options }) => `
          <div class="tag-category-label" id="tag-category-${kind}">${kind === 'genre' ? i18n.media.genres : i18n.media.themes}</div>
          <ul class="scenario-tags" aria-labelledby="tag-category-${kind}">${options.map(option => `<li>
            <button type="button" class="text-button" data-action="select-tag" data-tag-kind="${kind}" data-tag-id="${escapeHtml(option.id)}"
              aria-pressed="${selected?.kind === kind && selected.tag.id === option.id}" ${state.import.loading ? 'disabled' : ''}><span>${escapeHtml(tagName(option))}</span> <span class="tag-count">(${option.count})</span></button>
          </li>`).join('')}</ul>`).join('') : `<p class="muted small">${state.import.loading ? i18n.selection.loadingGenresAndThemes : format(i18n.selection.noGenresOrThemesWithAt, { count: MIN_COMPARISON_TITLES })}</p>`}
      </div>
    </div>`;
}

/** Показывает три сегмента со значками и доступными названиями форматов. */
function layoutControls(state: SelectionViewOptions): string {
    const layouts: { key: SelectionViewOptions['cardLayout']; label: string; icon: string }[] = [
        { key: 'large', label: i18n.selection.largeCards, icon: '<rect x="3" y="3" width="7" height="8" rx="1"/><rect x="14" y="3" width="7" height="8" rx="1"/><rect x="3" y="15" width="7" height="6" rx="1"/><rect x="14" y="15" width="7" height="6" rx="1"/>' },
        { key: 'compact', label: i18n.selection.mediumCards, icon: '<rect x="3" y="4" width="5" height="6" rx="1"/><path d="M11 5h10m-10 4h7"/><rect x="3" y="14" width="5" height="6" rx="1"/><path d="M11 15h10m-10 4h7"/>' },
        { key: 'list', label: i18n.comparison.list, icon: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01"/>' },
    ];
    return `<div class="view-switch" role="group" aria-label="${i18n.selection.displayMode}">${layouts.map(layout =>
        `<button type="button" data-action="set-card-layout" data-layout="${layout.key}" aria-label="${layout.label}" title="${layout.label}" aria-pressed="${state.cardLayout === layout.key}" aria-controls="anime-cards" ${state.import.loading ? 'disabled' : ''}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${layout.icon}</svg>
    </button>`).join('')}</div>`;
}

/** Формирует один и тот же флажок выбора произведения для карточки и таблицы. */
function workSelectionInput(anime: Work, checked: boolean, disabled: boolean, id?: string): string {
    return renderInput({
        type: 'checkbox', name: 'anime', value: anime.id, checked, disabled,
        attributes: { id, 'aria-label': format(i18n.selection.select, { title: title(anime) }) },
    });
}

/** Показывает выбор произведений в таблице без обложек. */
function selectionTable(media: ListMedia, entries: ListEntry[], state: SelectionViewOptions, works: WorksById, selected: ReadonlySet<string>): string {
    const fields = state.displayFields;
    return `<div id="anime-cards" class="anime-table-wrap" role="region" aria-label="${i18n.selection.titleList}" tabindex="0">
    <table class="anime-table" aria-label="${i18n.selection.titleSelection}">
      <colgroup><col class="table-selection"><col>${fields.status ? '<col class="table-status">' : ''}${fields.userScore ? '<col class="table-score">' : ''}${fields.communityScore ? '<col class="table-community-score">' : ''}</colgroup>
      <thead><tr><th scope="col" aria-label="${i18n.selection.selectLabel}"></th>${sortColumn('alphabet', i18n.selection.title, state)}${fields.status ? sortColumn('status', i18n.animeCard.status, state) : ''}${fields.userScore ? sortColumn('my-score', i18n.animeCard.myScore, state) : ''}${fields.communityScore ? sortColumn('community-score', i18n.selection.shikimoriScore, state) : ''}</tr></thead>
      <tbody>${entries.map(entry => {
        const anime = works.get(entry.workId)!;
        const { primary, secondary } = displayTitles(anime, fields);
        const original = fields.russianTitle ? secondary : primary;
        return `<tr class="anime-row ${selected.has(anime.id) ? 'selected' : ''}" data-anime="${escapeHtml(anime.id)}" title="${escapeHtml(title(anime))}">
          <td>${workSelectionInput(anime, selected.has(anime.id), state.import.loading, `list-anime-${anime.id}`)}</td>
          <th scope="row"><div class="table-title"><label for="list-anime-${escapeHtml(anime.id)}">${fields.russianTitle && primary ? `<span data-card-field="russianTitle">${escapeHtml(primary)}</span>` : ''}${original ? `<span class="table-original-title" data-card-field="originalTitle" lang="und">${escapeHtml(original)}</span>` : ''}</label>${fields.shikimoriLink ? cardLink(anime) : ''}</div></th>
          ${fields.status ? `<td data-card-field="status">${statusText(media, entry.status, '—')}</td>` : ''}${fields.userScore ? `<td class="source-score" data-card-field="userScore">${scoreText(entry.originalScore)}</td>` : ''}${fields.communityScore ? `<td class="source-score" data-card-field="communityScore">${scoreText(anime.communityScore)}</td>` : ''}
        </tr>`;
    }).join('')}</tbody>
    </table>
  </div>`;
}

/** Отмечает общий ключ и фактическое направление сортировки в заголовке колонки. */
function sortColumn(key: ListSort['key'], caption: string, state: SelectionViewOptions): string {
    const active = state.listSort.key === key;
    const score = key === 'my-score' || key === 'community-score';
    const ascending = state.listSort.reversed ? score : !score;
    const arrow = !active ? 'M8 2v12m-3-9 3-3 3 3m-6 6 3 3 3-3'
        : ascending ? 'M8 14V2m-3 3 3-3 3 3' : 'M8 2v12m-3-3 3 3 3-3';
    return `<th scope="col" class="sortable-column" ${active ? `aria-sort="${ascending ? 'ascending' : 'descending'}"` : ''}>
    <button type="button" class="column-sort" data-action="sort-by-column" data-sort-key="${key}" title="${active ? i18n.selection.changeSortDirection : format(i18n.selection.sortBy, { caption })}" ${state.import.loading ? 'disabled' : ''}>
      <span>${caption}</span><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${arrow}"/></svg>
    </button>
  </th>`;
}

/** Пропускает обычный клик по названию и отменяет активацию метки при выделении текста. */
export function preventSelectionOnTextHighlight(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return;
  const title = event.target.closest('label .card-title, .table-title label span');
  if (!title) return;
  const selection = title.ownerDocument.getSelection();
  if (selection && !selection.isCollapsed && selection.containsNode(title, true)) event.preventDefault();
}

import { tagRanking } from '../../entities/collection/genres';
import type { TagRanking } from '../../entities/collection/genres';
import type { Collection } from '../../entities/collection/model';
import type { CollectionCommands } from '../../features/collection/collection-commands';
import { mergeRankingSource, openTagRanking, openGeneralRanking } from '../../features/collection/genre-rankings';
import type { ListImport } from '../../features/import-list/list-import';
import { createDisplayFilters, cycleDisplayFilter, toggleFilterGroup, withScoreBound } from '../../features/selection/filters';
import { selectionDetails } from '../../features/selection/selection';
import type { SelectionPersistence } from '../../features/selection/selection-persistence';
import { selectionEstimateLabel } from '../../widgets/selection/selection-view';
import { previewScoreRange, scoreAtPosition, scoreInputBound } from '../../widgets/settings/score-filter';
import type { CollectionStore } from '../../storage/collection-store';
import type { AppRenderer } from '../app-renderer';
import { type AppNavigation, navigationAvailability, screenFromAttribute } from '../navigation';
import { LIST_SORTS } from '../../features/selection/list-order';
import { COMPARISON_SCENARIOS } from '../../features/collection/comparison-scenarios';
import type { ComparisonScenario } from '../../features/collection/comparison-scenarios';
import type { ScreenPreferences } from '../state';

interface SelectionContext {
  root: HTMLElement;
  state: ScreenPreferences['selection'];
  store: CollectionStore;
  commands: Pick<CollectionCommands, 'collection' | 'open' | 'view' | 'setSelected' | 'toggleVisible'>;
  navigation: Pick<AppNavigation, 'screen'>;
  imports: Pick<ListImport, 'importProfile' | 'enrichCollection' | 'status'>;
  persistence: Pick<SelectionPersistence, 'rememberOpened'>;
  renderer: Pick<AppRenderer, 'contentUpdated'>;
  saveSelection(): Promise<void>;
  render(): void;
}

export function selectionController({ root, state, store, commands, navigation, imports, persistence, renderer,
  saveSelection, render }: SelectionContext) {
  const rememberedTags = new Map<string, Pick<TagRanking, 'kind' | 'tag'> & { rankingId: string }>();
  let selectionResumeId: string | null = null;

  function click(target: HTMLElement, event: MouseEvent): void {
    const collection = commands.collection;
    if (!collection) return;
    if (target.dataset.action === 'toggle-tag-picker') {
      showTagPicker(!state.tagPickerOpen);
      return;
    }
    if (target.dataset.action === 'select-tag') {
      const { tagKind, tagId } = target.dataset;
      if ((tagKind !== 'genre' && tagKind !== 'theme') || !tagId) return;
      const ranking = openTagRanking(store, collection, tagKind, tagId);
      if (ranking) {
        switchRanking(ranking);
        root.querySelector<HTMLButtonElement>('[data-action="toggle-tag-picker"]')?.focus({ preventScroll: true });
      }
      return;
    }
    if (target.dataset.action === 'cycle-filter') {
      if (!cycleDisplayFilter(state.filters, target.dataset.filterGroup, target.dataset.filterValue, collection.works)) return;
      render();
      Array.from(root.querySelectorAll<HTMLButtonElement>('[data-filter-value]')).find(button =>
        button.dataset.filterGroup === target.dataset.filterGroup && button.dataset.filterValue === target.dataset.filterValue)?.focus({ preventScroll: true });
      return;
    }
    if (target.dataset.action === 'select-filter-group') {
      if (!toggleFilterGroup(state.filters, target.dataset.filterGroup, collection.media, collection.works)) return;
      render();
      root.querySelector<HTMLButtonElement>(`[data-action="select-filter-group"][data-filter-group="${target.dataset.filterGroup}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (target.dataset.action === 'score-track') {
      const score = scoreAtPosition(target, event.clientX);
      if (score === null) return;
      const { min, max } = state.filters.score;
      applyScoreBound(score <= (min + max) / 2 ? 'min' : 'max', score);
      return;
    }
    if (target.dataset.action === 'reset-filters') {
      state.filters = createDisplayFilters();
      render();
      root.querySelector<HTMLButtonElement>('[data-action="reset-filters"]')?.focus({ preventScroll: true });
      return;
    }
    if (target.dataset.action === 'set-card-layout') {
      const layout = target.dataset.layout;
      if (layout !== 'compact' && layout !== 'large' && layout !== 'list') return;
      state.cardLayout = layout;
      render();
      root.querySelector<HTMLButtonElement>(`[data-action="set-card-layout"][data-layout="${layout}"]`)?.focus();
      return;
    }
    if (target.dataset.action === 'reverse-list-sort') {
      state.listSort.reversed = !state.listSort.reversed;
      render();
      root.querySelector<HTMLButtonElement>('[data-action="reverse-list-sort"]')?.focus({ preventScroll: true });
      return;
    }
    if (target.dataset.action === 'sort-by-column') {
      const option = LIST_SORTS.find(item => item.key === target.dataset.sortKey);
      if (!option) return;
      if (state.listSort.key === option.key) state.listSort.reversed = !state.listSort.reversed;
      state.listSort.key = option.key;
      render();
      root.querySelector<HTMLButtonElement>(`[data-action="sort-by-column"][data-sort-key="${option.key}"]`)?.focus();
      return;
    }
    if (target.dataset.action === 'refresh') {
      if (collection.profile.source === 'shikimori') void imports.importProfile(collection.profile.nickname, collection.media, collection);
      return;
    }
    if (target.dataset.action === 'select-all') {
      if (commands.toggleVisible(state.filters, state.scenario) !== 'data') return;
      void saveSelection();
      render();
      root.querySelector<HTMLButtonElement>(`[data-action="${target.dataset.action}"]`)?.focus();
    }
  }

  /** Показывает жанры и темы, дополняя сохранённый список при необходимости. */
  function showTagPicker(open: boolean): void {
    state.tagPickerOpen = open;
    render();
    if (open) void imports.enrichCollection('missing-tags');
  }

  /** Запоминает последний выбранный жанр или тему для исходной коллекции. */
  function setRankingScenario(collection: Collection, scenario?: ComparisonScenario): void {
    const ranking = tagRanking(collection);
    state.scenario = scenario ?? (ranking ? 'tag' : 'new');
    state.tagPickerOpen = false;
    if (ranking) rememberedTags.set(ranking.sourceCollectionId, { kind: ranking.kind, tag: ranking.tag, rankingId: collection.id });
  }

  /** Переключает набор между независимыми рейтингами. */
  function switchRanking(ranking: Collection, scenario?: ComparisonScenario): void {
    const previous = commands.collection;
    const collection = previous ? mergeRankingSource(ranking, previous) : ranking;
    const changed = commands.open(collection);
    setRankingScenario(collection, scenario);
    if (changed || collection !== ranking) void saveSelection();
    else if (collection.session) persistence.rememberOpened(collection);
    render();
  }

  function change(input: HTMLInputElement): void {
    const collection = commands.collection;
    if (!collection) return;
    if (input.name === 'score-unrated') {
      state.filters.score = { ...state.filters.score, unratedOnly: input.checked };
      render();
      return;
    }
    const scoreBound = scoreInputBound(input, state.filters.score);
    if (scoreBound) {
      applyScoreBound(scoreBound, input.valueAsNumber);
      return;
    }
    if (input.name === 'comparison-scenario') {
      const scenario = COMPARISON_SCENARIOS.find(item => item.key === input.value);
      if (!scenario) return;
      if (scenario.key === 'resume') {
        const previous = selectionResumeId && collection.id !== selectionResumeId ? store.get(selectionResumeId) : collection;
        const resumable = previous?.session ? previous : collection;
        if (!resumable.session) return;
        switchRanking(resumable, 'resume');
      } else if (scenario.key === 'new') {
        switchRanking(openGeneralRanking(store, collection));
      } else if (!tagRanking(collection)) {
        const remembered = rememberedTags.get(collection.id);
        const ranking = remembered && openTagRanking(store, collection, remembered.kind, remembered.tag.id, remembered.rankingId);
        if (ranking) switchRanking(ranking);
        else {
          rememberedTags.delete(collection.id);
          state.scenario = 'tag';
          showTagPicker(true);
        }
      } else {
        state.scenario = 'tag';
        showTagPicker(false);
      }
      root.querySelector<HTMLInputElement>(`input[name="comparison-scenario"][value="${scenario.key}"]`)?.focus();
      return;
    }
    if (input.name === 'title-sort') {
      const option = LIST_SORTS.find(item => item.key === input.value);
      if (!option) return;
      state.listSort.key = option.key;
      render();
      root.querySelector<HTMLInputElement>(`input[name="title-sort"][value="${option.key}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (input.name === 'anime') {
      if (commands.setSelected(input.value, input.checked) !== 'data') return;
      void saveSelection();
      if (state.filters.selection !== 'neutral') {
        const inputs = Array.from(root.querySelectorAll<HTMLInputElement>('input[name="anime"]'));
        const index = inputs.indexOf(input);
        render();
        const remaining = Array.from(root.querySelectorAll<HTMLInputElement>('input[name="anime"]'));
        (remaining.find(item => item.value === input.value) ?? remaining[Math.min(index, remaining.length - 1)]
          ?? root.querySelector<HTMLButtonElement>('[data-action="reset-filters"]'))?.focus();
      } else updateSelection();
    }
  }

  /** Применяет выбранную границу и возвращает фокус к её бегунку после обновления. */
  function applyScoreBound(bound: 'min' | 'max', score: number): void {
    state.filters.score = withScoreBound(state.filters.score, bound, score);
    render();
    root.querySelector<HTMLInputElement>(`#score-${bound}, #score-merged`)?.focus({ preventScroll: true });
  }

  function preview(input: HTMLInputElement): void {
    const bound = scoreInputBound(input, state.filters.score);
    if (!bound) return;
    const range = withScoreBound(state.filters.score, bound, input.valueAsNumber);
    previewScoreRange(input, range, bound);
  }

  /** Обновляет выбор без пересоздания карточек и потери фокуса. */
  function updateSelection(): void {
    const collection = commands.collection;
    if (!collection) return;
    const { selected, selectedCount, countLabel, actionLabel } = selectionDetails(
      collection, state.filters, state.scenario, commands.view.popularity,
    );
    const { screens, canCompare } = navigationAvailability(navigation.screen, collection, state.scenario, imports.status.loading, commands.view);
    const count = root.querySelector('#selection-count');
    if (count) count.textContent = countLabel;
    const estimate = root.querySelector<HTMLElement>('#selection-estimate');
    if (estimate) {
      estimate.hidden = !canCompare;
      estimate.textContent = canCompare ? selectionEstimateLabel(collection, state.scenario, selectedCount, commands.view.sorting?.remainingEstimate) : '';
    }
    const selectAll = root.querySelector<HTMLButtonElement>('[data-action="select-all"]');
    if (selectAll) selectAll.textContent = actionLabel;
    const hint = root.querySelector<HTMLElement>('#selection-hint');
    if (hint) hint.hidden = canCompare;
    root.querySelectorAll<HTMLButtonElement>('[data-action="start-comparison"]').forEach(button => {
      button.disabled = !canCompare;
    });
    root.querySelectorAll<HTMLButtonElement>('.nav-step[data-screen]').forEach(button => {
      const screen = screenFromAttribute(button.dataset.screen);
      if (screen) button.disabled = !screens[screen];
    });
    root.querySelectorAll<HTMLElement>('[data-anime]').forEach(card => {
      card.classList.toggle('selected', selected.has(card.dataset.anime!));
    });
    renderer.contentUpdated(true);
  }

  return {
    click, change, preview, setRankingScenario,
    setResumeId(id: string | null) { selectionResumeId = id; },
    forgetRanking(id: string) {
      if (selectionResumeId === id) selectionResumeId = null;
      rememberedTags.delete(id);
      for (const [source, ranking] of rememberedTags) if (ranking.rankingId === id) rememberedTags.delete(source);
    },
    view(collection: Collection | null) {
      return {
        selectedTag: collection && (tagRanking(collection) ?? rememberedTags.get(collection.id) ?? null),
        canResumeSelection: Boolean(collection?.session || selectionResumeId),
      };
    },
  };
}

/** Передаёт нажатие по свободной области строки её нативному флажку. */
export function activateSelectionRow(event: MouseEvent, target: Element): void {
  if (event.defaultPrevented || event.button !== 0 || target.closest('a, label, input, button')) return;
  const row = target.closest('tr[data-anime]');
  if (!row) return;
  const selection = row.ownerDocument.getSelection();
  if (selection && !selection.isCollapsed && selection.containsNode(row, true)) return;
  row.querySelector<HTMLInputElement>('input[name="anime"]')?.click();
}

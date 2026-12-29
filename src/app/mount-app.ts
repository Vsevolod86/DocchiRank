import { statisticsTops } from '../widgets/result/rating-statistics';
import { COMPARISON_KEYS, SCREEN_DEFAULTS } from '../config/interface';
import { canStartComparison } from '../entities/collection/comparison';
import { tagRanking } from '../entities/collection/genres';
import type { TagRanking } from '../entities/collection/genres';
import type { Collection } from '../entities/collection/model';
import { CollectionBackups, exportBackup } from '../features/backup/collection-backups';
import { CollectionCommands } from '../features/collection/collection-commands';
import { mergeRankingSource, openTagRanking, openGeneralRanking } from '../features/collection/genre-rankings';
import { GROUP_DISPLAYS } from '../features/collection/group-display';
import { canExportShikimori, resultViewData } from '../features/collection/result-view-data';
import { ListImport } from '../features/import-list/list-import';
import type { ImportSources } from '../features/import-list/list-import';
import { createDisplayFilters, cycleDisplayFilter, initialDisplayFilters, toggleFilterGroup, withScoreBound } from '../features/selection/filters';
import { selectAnime, selectionDetails, toggleVisibleSelection } from '../features/selection/selection';
import { SelectionPersistence } from '../features/selection/selection-persistence';
import { downloadJson } from '../shared/lib/download';
import { preventLabelActivationOnCardTitle } from '../shared/ui/card';
import { showDeleteCollectionDialog } from '../widgets/import/delete-collection-dialog';
import { showMissingProfileDialog } from '../widgets/import/import-view';
import { bindResultRatingControls } from '../widgets/result/rating-divider-drag';
import { highlightResultLinks } from '../widgets/result/result-table';
import { openShikimoriExportDialog } from '../widgets/result/shikimori-export-dialog';
import { selectionEstimateLabel } from '../widgets/selection/selection-view';
import { showFirstSelectionNotice } from '../widgets/selection/first-selection-notice';
import { previewScoreRange, scoreAtPosition, scoreInputBound } from '../widgets/settings/score-filter';
import { normalizeShikimoriProfilePaste } from '../widgets/shikimori/profile-field';
import type { CollectionStore } from '../storage/collection-store';
import type { SelectionStore } from '../storage/selection-store';
import type { Answer } from '../entities/sorting/session';
import { AppRenderer } from './app-renderer';
import { prepareAppView } from './app-view';
import { ShareScreen } from './share-screen';
import { AppNavigation, navigationAvailability, screenFromAttribute } from './navigation';
import type { Screen } from './navigation';
import { LIST_SORTS } from '../features/selection/list-order';
import { COMPARISON_SCENARIOS } from '../features/collection/comparison-scenarios';
import type { ComparisonScenario } from '../features/collection/comparison-scenarios';
import type { ScreenPreferences, ViewState } from './state';

/** Соединяет экран и события DOM с командами коллекции и сценариями. */
export function mountApp(root: HTMLElement, sources: ImportSources, store: CollectionStore,
  selections?: SelectionStore, share = new ShareScreen()): void {
  const state: ScreenPreferences = { ...structuredClone(SCREEN_DEFAULTS), filters: createDisplayFilters() };
  const commands = new CollectionCommands();
  const navigation = new AppNavigation(commands);
  const narrowLayout = root.ownerDocument.defaultView?.matchMedia('(max-width: 900px)');
  const isMobileResult = () => navigation.screen === 'result' && narrowLayout?.matches;
  const keyboardScope: EventTarget = root.closest('dialog') ?? root.ownerDocument;
  const pressedAnswers = new Map<string, Element>();
  const rememberedTags = new Map<string, Pick<TagRanking, 'kind' | 'tag'> & { rankingId: string }>();
  let selectionResumeId: string | null = null;
  let firstSelectionNoticeHandled = false;
  const backups = new CollectionBackups(store);
  const persistence = new SelectionPersistence(store, selections, selections?.get() ?? null);
  const renderer = new AppRenderer(root);
  const imports = new ListImport(sources, store, {
    currentCollection: () => commands.collection,
    apply: applyImportedCollection,
    save: saveSelection,
    onProgress: showImportProgress,
    onChange: event => {
      const { method, error } = imports.status;
      const showListLoading = event === 'profile-verified';
      if (showListLoading) navigate('selection');
      const focusHeading = showListLoading
        || event === 'finish' && method !== 'metadata' && !error && navigation.screen === 'selection';
      render(focusHeading);
      if (event === 'finish' && method === 'profile' && error && navigation.screen === 'import') {
        const field = root.querySelector<HTMLInputElement>('#profile-input');
        if (field && error.code === 'not-found') showMissingProfileDialog(field, error.message);
        else field?.focus({ preventScroll: true });
      }
    },
  });

  /** До стандартного раскрытия details отличает открытие группы от закрытия и восстановления черновика. */
  async function loadCollageTags(event: MouseEvent): Promise<void> {
    if (navigation.screen !== 'share' || imports.status.loading || !(event.target instanceof Element)) return;
    if (event.target.closest('button')) return;
    const summary = event.target.closest('.collage-filters :is(.collage-genre, .collage-theme):not([open]) > summary');
    if (!summary) return;
    const request = imports.enrichCollection('ranking-tags');
    if (!imports.status.loading) return;
    summary.setAttribute('aria-busy', 'true');
    showTagStatus(imports.status.message, true);
    await request;
    summary.removeAttribute('aria-busy');
    showTagStatus(imports.status.error?.message ?? imports.status.message, false);
  }

  /** После подгрузки панель может быть заменена вместе со списком жанров. */
  function showTagStatus(message: string, loading: boolean): void {
    const status = root.querySelector<HTMLElement>('.collage-tag-status');
    if (!status) return;
    status.hidden = !message;
    status.querySelector('span')!.textContent = message;
    status.querySelector('button')!.hidden = !loading;
  }

  /** Обрабатывает переходы, выбор набора, обновление и отмену загрузки. */
  async function handleClick(event: MouseEvent): Promise<void> {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest<HTMLElement>('[data-screen], [data-action]');
    if (!target) {
      if (navigation.screen === 'selection') activateSelectionRow(event, event.target);
      return;
    }
    if (target.matches(':disabled')) return;
    if (target.dataset.action === 'score-track' && target !== event.target) return;
    event.preventDefault();
    if (target.dataset.action === 'open-statistics') {
      renderer.showStatistics();
      return;
    }
    if (target.dataset.action === 'show-result-row' && target.dataset.workId) {
      renderer.showResultRow(target.dataset.workId);
      return;
    }
    if (target.dataset.action === 'open-rating-distribution') {
      renderer.showDistribution();
      return;
    }
    if (target.dataset.action === 'open-settings') {
      const groups = state.collapsedGroups;
      if (navigation.screen === 'selection') {
        if (state.selectionSettingsCollapsed) {
          state.selectionSettingsCollapsed = false;
          render();
        }
      } else if (navigation.screen !== 'share' && groups.settings) {
        groups.settings = false;
        groups.display = false;
        render();
      }
      renderer.showSettings();
      return;
    }
    if (target.dataset.action === 'cancel-import') { imports.cancel(); return; }
    if (target.dataset.action === 'toggle-panel-group') {
      const groups = state.collapsedGroups;
      const group = target.dataset.panelGroup as keyof typeof groups | undefined;
      if (!group || !Object.hasOwn(groups, group)) return;
      if (group === 'settings' && navigation.screen === 'selection') {
        state.selectionSettingsCollapsed = !state.selectionSettingsCollapsed;
      } else {
        if (group === 'distribution') renderer.markDistributionOpened();
        groups[group] = !groups[group];
        const child = target.dataset.expandGroup as keyof typeof groups | undefined;
        if (!groups[group] && child && Object.hasOwn(groups, child)) groups[child] = false;
      }
      const dialog = target.closest('dialog');
      const host = dialog ?? target.closest('.filter-panel') ?? root;
      render();
      if (navigation.screen !== 'comparison' || dialog) {
        host.querySelector<HTMLButtonElement>(`[data-action="toggle-panel-group"][data-panel-group="${group}"]`)?.focus({ preventScroll: true });
      }
      if ((group === 'genre' || group === 'theme') && !groups[group] && navigation.screen === 'selection') void imports.enrichCollection('missing-tags');
      return;
    }
    if (imports.status.loading) return;

    if (target.dataset.action === 'resume-selection') { resumeSelection(); return; }
    if (target.dataset.action === 'delete-collection' && navigation.screen === 'import') {
      deleteSavedCollection(target);
      return;
    }
    if (target.dataset.action === 'retry-list-import') {
      await imports.retryProfile();
      return;
    }
    if (target.dataset.action === 'import-backup-copy' || target.dataset.action === 'import-backup-replace') {
      restoreBackup(target.dataset.action === 'import-backup-copy'); return;
    }
    if (target.dataset.action === 'cancel-backup') { cancelBackup(); return; }

    const collection = commands.collection;
    const destination = target.dataset.action === 'edit-selection' ? 'selection' : screenFromAttribute(target.dataset.screen);
    if (destination) {
      const { screens } = navigationAvailability(navigation.screen, collection, state.scenario, imports.status.loading, commands.view);
      if (!screens[destination]) return;
      if (destination === 'comparison' && (!collection?.session || navigation.screen === 'selection')) {
        startComparison();
        return;
      }
      if (destination === 'selection' && navigation.screen !== 'selection' && collection?.session) {
        selectionResumeId = collection.id;
        state.scenario = 'resume';
        state.tagPickerOpen = false;
      }
      navigate(destination);
      imports.resetFeedback();
      render(true);
      return;
    }
    if (target.dataset.action === 'load-demo') {
      const demo = await imports.loadDemo();
      applyImportedCollection(demo, 'demo');
      imports.resetFeedback();
      render(true);
      return;
    }
    if (!collection) return;
    if (handleRatingAction(target)) return;
    if (navigation.screen === 'selection' && target.dataset.action === 'toggle-tag-picker') {
      showTagPicker(!state.tagPickerOpen);
      return;
    }
    if (navigation.screen === 'selection' && target.dataset.action === 'select-tag') {
      const { tagKind, tagId } = target.dataset;
      if ((tagKind !== 'genre' && tagKind !== 'theme') || !tagId) return;
      const ranking = openTagRanking(store, collection, tagKind, tagId);
      if (ranking) {
        switchRanking(ranking);
        root.querySelector<HTMLButtonElement>('[data-action="toggle-tag-picker"]')?.focus({ preventScroll: true });
      }
      return;
    }
    if (target.dataset.action === 'start-comparison') { startComparison(); return; }
    if (target.dataset.action === 'resume-comparison') { resumeComparison(); return; }
    if (target.dataset.action === 'reposition' && target.dataset.reviewId) { startComparison(target.dataset.reviewId); return; }
    if (target.dataset.action === 'export-collection') { exportCollection(); return; }
    if (navigation.screen === 'result' && target.dataset.action === 'export-shikimori-json') {
      const data = resultViewData(collection, commands.view.sorting);
      if (!commands.view.comparisonConflict && canExportShikimori(collection, data)) {
        openShikimoriExportDialog(collection, data.exportGrades, sources.shikimori);
      }
      return;
    }
    if (target.dataset.action === 'revise-pair' && target.dataset.eventId) {
      navigation.openRevision(target.dataset.eventId);
      render(true);
      return;
    }
    if (target.dataset.action === 'answer') {
      const answer = target.dataset.answer;
      if (isAnswer(answer)) runComparisonCommand(() => commands.answer(answer));
      return;
    }
    if (target.dataset.action === 'undo-comparison') { runComparisonCommand(() => commands.undo()); return; }
    if (target.dataset.action === 'cancel-revision' && commands.view.comparisonRevision) {
      navigation.cancelRevision();
      if (initializeResult()) void saveSelection();
      render(true);
      return;
    }
    if (target.dataset.action === 'confirm-revision' && commands.view.comparisonRevision && commands.view.comparisonConflict) {
      runComparisonCommand(() => commands.confirmRevision());
      return;
    }
    if (target.dataset.action === 'cycle-filter') {
      if (!cycleDisplayFilter(state.filters, target.dataset.filterGroup, target.dataset.filterValue, collection.works)) return;
      render();
      root.querySelector<HTMLButtonElement>(`[data-filter-group="${target.dataset.filterGroup}"][data-filter-value="${target.dataset.filterValue}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (target.dataset.action === 'select-filter-group') {
      if (toggleFilterGroup(state.filters, target.dataset.filterGroup, collection.media, collection.works)) render();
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
      await imports.importProfile(collection.profile.nickname, collection.media, collection);
      return;
    }
    if (target.dataset.action === 'select-all') {
      if (!toggleVisibleSelection(collection, state.filters, state.scenario, commands.view.popularity)) return;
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

  /** Открывает выбранный сценарий, сохраняя сессию и стартовые оценки вместе. */
  function startComparison(reviewId?: string): void {
    const collection = commands.collection;
    if (!collection || !reviewId && !canStartComparison(collection, state.scenario)) return;
    if (!reviewId && (state.scenario === 'resume' || state.scenario === 'tag' && collection.session?.progress.current)) {
      resumeComparison();
      return;
    }

    state.tagPickerOpen = false;
    if (commands.startComparison(reviewId)) {
      changeScreen(navigation.comparisonProgressScreen);
      void saveSelection();
    }
    render(true);
  }

  /** Возвращает к сравнению и применяет правки, сделанные на экране набора. */
  function resumeComparison(): void {
    const updated = navigation.screen === 'selection' ? commands.resumeComparison() : null;
    if (updated === true) {
      changeScreen(navigation.comparisonProgressScreen);
      void saveSelection();
    } else if (updated === null) navigate(navigation.screen === 'selection' ? navigation.comparisonProgressScreen : 'comparison');
    render(true);
  }

  /** Запоминает нажатие клавиши ответа и подтверждает выбор при отпускании. */
  function handleComparisonShortcut(event: Event): void {
    if (!root.isConnected) {
      keyboardScope.removeEventListener('keydown', handleComparisonShortcut);
      keyboardScope.removeEventListener('keyup', handleComparisonShortcut);
      return;
    }
    if (!(event instanceof KeyboardEvent)) return;

    const key = event.code || event.key;
    const released = event.type === 'keyup';
    const pressed = pressedAnswers.get(key);
    if (released) {
      pressedAnswers.delete(key);
      if (!pressed?.isConnected) return;
    }
    if (navigation.screen !== 'comparison' || event.defaultPrevented || event.isComposing
      || event.altKey || event.metaKey || event.shiftKey) return;

    const target = event.target;
    if (!(target instanceof Element) || (!root.contains(target) && target !== root.ownerDocument.body)) return;
    if (root.querySelector('.settings-dialog[open]') || target.closest('input:not([type="checkbox"]), textarea')
      || (target instanceof HTMLElement && target.isContentEditable)) return;
    const select = target.closest('select');
    if (select && globalThis.CSS?.supports('selector(select:open)') && select.matches(':open')) return;

    let shortcut = event.key === ' ' ? 'Space' : event.key;
    if (event.ctrlKey) {
      const undo = COMPARISON_KEYS.undo;
      shortcut = event.code === undo.code ? undo.key : `Control+${event.key.toUpperCase()}`;
      if (shortcut !== undo.key) return;
    }
    const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-action][aria-keyshortcuts]:not(:disabled)'))
      .find(button => button.getAttribute('aria-keyshortcuts') === shortcut && !button.closest('[hidden]'));
    if (!button) return;

    const answerScope = button.closest('.comparison-section');
    if (released && answerScope !== pressed) return;
    event.preventDefault();
    if (event.repeat) return;
    select?.blur();
    if (!released && button.dataset.action === 'answer' && answerScope) {
      pressedAnswers.set(key, answerScope);
      return;
    }
    button.click();
  }

  /** Переводит фокус при переходе между сравнением, пересмотром и результатом. */
  function runComparisonCommand(command: () => boolean): void {
    const previousScreen = navigation.screen;
    const revision = commands.view.comparisonRevision;
    if (command()) {
      changeScreen(navigation.comparisonProgressScreen);
      void saveSelection();
    }
    render(previousScreen !== navigation.screen || revision !== commands.view.comparisonRevision);
    if (commands.view.comparisonConflict) root.querySelector<HTMLElement>('#conflict-heading')?.focus();
  }

  /** Повторно открывает предупреждение или подтверждает пересчёт оценок. */
  function handleRatingAction(target: HTMLElement): boolean {
    if (target.dataset.action === 'open-rating-reevaluation') {
      root.querySelector<HTMLDialogElement>('#rating-reevaluation')?.showModal();
      return true;
    }
    if (target.dataset.action !== 'reevaluate-ratings') return false;
    if (commands.reevaluateRatings()) {
      void saveSelection();
      render(true);
    }
    return true;
  }

  /** Передаёт значение поля редактору оценок и восстанавливает фокус. */
  function handleRatingChange(input: HTMLInputElement | HTMLSelectElement): boolean {
    if (!input.name.startsWith('rating-')) return false;
    if (commands.changeRating(input.name, input.value)) void saveSelection();
    const selector = '[name="' + input.name + '"]';
    const container = input.closest('dialog[open]') ?? root;
    render();
    container.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    return true;
  }

  /** Создаёт переносимую копию без загрузки пользовательских данных на сервер. */
  function exportCollection(): void {
    const collection = commands.collection;
    if (!collection) return;
    try {
      const { filename, text } = exportBackup(collection);
      downloadJson(filename, text);
    } catch (error) {
      commands.reportError(error instanceof Error ? error.message : 'Не удалось создать резервную копию.');
      render();
    }
  }

  /** Передаёт чтение файла сценарию и отображает только актуальный предпросмотр. */
  async function readBackup(file: File): Promise<void> {
    if (await backups.read(() => file.text(), render) && navigation.screen === 'import') render();
  }

  /** Закрывает предпросмотр и возвращает фокус к выбору файла. */
  function cancelBackup(): void {
    backups.cancel();
    render();
    root.querySelector<HTMLInputElement>('#collection-backup')?.focus({ preventScroll: true });
  }

  /** Отменяет предпросмотр по Escape, очищая данные выбранного файла. */
  function handleBackupEscape(event: Event): void {
    if (!(event.target instanceof HTMLDialogElement) || event.target.id !== 'backup-preview-dialog') return;
    event.preventDefault();
    cancelBackup();
  }

  /** Открывает коллекцию после выбора пользователем способа восстановления. */
  function restoreBackup(asCopy: boolean): void {
    const restored = backups.restore(asCopy);
    if (!restored) return;
    state.filters = initialDisplayFilters(restored.media);
    imports.setMessage('Коллекция восстановлена.');
    openCollection(restored, true);
    render(true);
  }

  /** Удаляет подтверждённое сохранение и при необходимости закрывает его текущую сессию. */
  function deleteSavedCollection(trigger: HTMLElement): void {
    const collection = persistence.summary().selected;
    if (!collection) return;
    showDeleteCollectionDialog({
      trigger,
      name: collection.name,
      remove: async () => {
        const error = await persistence.remove(collection.id);
        if (error) return error;
        if (selectionResumeId === collection.id) selectionResumeId = null;
        commands.forgetCollection(collection.id);
        render();
        return null;
      },
      fallbackFocus: () => root.querySelector<HTMLElement>('#resume-collection, [data-action="resume-selection"]:enabled')
        ?? root.querySelector<HTMLElement>('#collection-backup'),
    });
  }

  /** Открывает сохранённую коллекцию на текущем шаге. */
  function resumeSelection(): void {
    const stored = persistence.resumeCollection();
    if (!stored) return;
    state.filters = initialDisplayFilters(stored.media);
    imports.resetFeedback(stored.session ? 'Сессия восстановлена.' : 'Набор восстановлен.');
    if (!openCollection(stored)) persistence.rememberOpened(stored);
    render(true);
  }

  /** Применяет готовую коллекцию и обновляет настройки её экрана. */
  function applyImportedCollection(collection: Collection, reason: 'import' | 'ranking' | 'demo' | 'update'): void {
    const previousId = commands.collection?.id;
    const restored = reason === 'ranking';
    // Согласуем оценки до записи импорта, оставив набор доступным для дополнения.
    if (restored) commands.open(collection);
    else commands.replaceCollection(collection);
    if (reason === 'update') return;
    if (restored || reason === 'demo' || previousId !== collection.id) {
      selectionResumeId = restored ? collection.id : null;
      state.filters = initialDisplayFilters(collection.media);
      setRankingScenario(collection, restored ? 'resume' : undefined);
    }
    navigate('selection');
  }

  /** Показывает прогресс, сохраняя фокус и состояние остальной разметки. */
  function showImportProgress(message: string): void {
    if (navigation.screen === 'share') return showTagStatus(message, true);
    const status = root.querySelector<HTMLElement>('#import-status');
    if (status) {
      status.textContent = message;
      status.title = message;
      status.hidden = !message;
      renderer.contentUpdated();
    }
  }
  /** Запускает импорт из соответствующей формы, включая Enter в поле профиля. */
  function handleSubmit(event: SubmitEvent): void {
    if (!(event.target instanceof HTMLFormElement)) return;
    if (event.target.id === 'json-import-form') {
      event.preventDefault();
      const file = event.target.querySelector<HTMLInputElement>('#json-input')?.files?.[0];
      if (file) void imports.importFile(file.name, () => file.text());
      return;
    }
    if (event.target.id !== 'profile-form') return;
    event.preventDefault();
    const input = event.target.querySelector<HTMLInputElement>('#profile-input');
    if (input) void imports.importProfile(input.value);
  }

  /** Обновляет выбор, повторно применяя условия для отмеченных произведений. */
  function handleChange(event: Event): void {
    if (imports.status.loading) return;
    if ((event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) && handleRatingChange(event.target)) return;
    if (event.target instanceof HTMLSelectElement) {
      const select = event.target;
      if (select.name === 'statistics-top' && navigation.screen === 'result') {
        const option = statisticsTops.find(item => item.value === select.value);
        if (!option) return;
        const host = select.closest('dialog') ?? root;
        state.statisticsTop = option.value;
        render();
        host.querySelector<HTMLSelectElement>('[name="statistics-top"]')?.focus({ preventScroll: true });
        return;
      }
      if (select.name === 'import-media') {
        if (select.value === 'anime' || select.value === 'manga') imports.rememberMedia(select.value);
        return;
      }
      if (select.name === 'import-method') {
        const method = select.value;
        if (method !== 'profile' && method !== 'file') return;
        const profileInput = root.querySelector<HTMLInputElement>('#profile-input');
        if (profileInput) imports.rememberInput(profileInput.value);
        state.importMode = method;
        imports.resetFeedback();
        render();
        root.querySelector<HTMLSelectElement>('#import-method')?.focus({ preventScroll: true });
        return;
      }
      if (select.name === 'comparison-group-display' && navigation.screen === 'comparison') {
        if (!select.closest('dialog')) select.blur();
        const option = GROUP_DISPLAYS.find(item => item.key === select.value);
        if (option && option.key !== state.groupDisplay) {
          state.groupDisplay = option.key;
          render();
        }
        return;
      }
      if (select.name === 'resume-collection' && persistence.preferCollection(select.value)) {
        render();
        root.querySelector<HTMLSelectElement>('[name="resume-collection"]')?.focus({ preventScroll: true });
      }
      return;
    }
    if (event.target instanceof HTMLInputElement && event.target.name === 'collection-backup') {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void readBackup(file);
      return;
    }
    const collection = commands.collection;
    if (!(event.target instanceof HTMLInputElement) || !collection) return;
    const input = event.target;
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
    if (input.name === 'show-common-tags' && navigation.screen === 'comparison') {
      state.showCommonTags = input.checked;
      const inDialog = input.closest('dialog');
      render();
      inDialog?.querySelector<HTMLInputElement>('[name="show-common-tags"]')?.focus({ preventScroll: true });
      return;
    }
    if (input.name === 'display-field') {
      const field = input.value;
      if (field !== 'russianTitle' && field !== 'originalTitle' && field !== 'status' && field !== 'userScore' && field !== 'communityScore' && field !== 'shikimoriLink') return;
      const enableResultLinks = field === 'shikimoriLink' && input.checked && !state.displayFields.shikimoriLink
        && navigation.screen === 'result';
      if (field === 'userScore' && isMobileResult()) state.mobileResultUserScore = input.checked;
      else state.displayFields[field] = input.checked;
      render();
      if (enableResultLinks) highlightResultLinks(root);
      if (navigation.screen !== 'comparison' || input.closest('dialog')) {
        root.querySelector<HTMLInputElement>(`[name="display-field"][value="${field}"]`)?.focus({ preventScroll: true });
      }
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
      if (!selectAnime(collection, input.value, input.checked)) return;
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

  /** Запоминает черновик ника и обновляет предпросмотр диапазона без перерисовки. */
  function handleInput(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.id === 'profile-input') {
      if (!imports.status.loading) imports.rememberInput(input.value);
      return;
    }
    const bound = scoreInputBound(input, state.filters.score);
    if (!bound) return;
    const range = withScoreBound(state.filters.score, bound, input.valueAsNumber);
    previewScoreRange(input, range, bound);
  }

  /** Заменяет недоступную обложку, сохраняя работоспособность карточки. */
  function handleImageError(event: Event): void {
    if (!(event.target instanceof HTMLImageElement)) return;
    const placeholder = document.createElement('div');
    placeholder.className = 'cover-placeholder';
    placeholder.setAttribute('role', 'img');
    placeholder.setAttribute('aria-label', 'Нет обложки');
    placeholder.textContent = 'Нет обложки';
    event.target.replaceWith(placeholder);
  }

  /** Передаёт нажатие по свободной области строки её нативному флажку. */
  function activateSelectionRow(event: MouseEvent, target: Element): void {
    if (event.defaultPrevented || event.button !== 0 || target.closest('a, label, input, button')) return;
    const row = target.closest('.anime-row');
    if (!row) return;
    const selection = row.ownerDocument.getSelection();
    if (selection && !selection.isCollapsed && selection.containsNode(row, true)) return;
    row.querySelector<HTMLInputElement>('input[name="anime"]')?.click();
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

  /** Открывает сохранённую коллекцию и при необходимости записывает её один раз. */
  function openCollection(collection: Collection, forceSave = false): boolean {
    selectionResumeId = null;
    const changed = commands.open(collection);
    setRankingScenario(collection);
    const initialized = changeScreen(collection.session ? navigation.comparisonProgressScreen : 'selection');
    if (!forceSave && !changed && !initialized) return false;
    void saveSelection();
    return true;
  }

  /** Применяет переход и сохраняет оценки, созданные при первом открытии результата. */
  function navigate(destination: Screen): void {
    if (changeScreen(destination)) void saveSelection();
  }

  /** Применяет переход и сообщает, нужно ли сохранить стартовые оценки. */
  function changeScreen(destination: Screen): boolean {
    if (navigation.screen === 'share' && destination !== 'share') share.save();
    navigation.show(destination);
    if (destination === 'share') {
      void share.open(() => {
        if (root.isConnected && navigation.screen === 'share') render(true);
      });
    }
    return initializeResult();
  }

  /** Инициализирует оценки при первом показе завершённой сессии. */
  function initializeResult(): boolean {
    return (navigation.screen === 'result' || navigation.screen === 'share') && commands.initializeRatings();
  }

  /** Передаёт коллекцию на запись и показывает актуальный результат в её экране. */
  async function saveSelection(collection = commands.collection): Promise<void> {
    if (!collection) return;
    const error = await persistence.save(collection);
    if (error !== undefined && commands.collection?.id === collection.id) renderer.showSaveError(error);
  }

  /** Собирает состояние экрана из данных независимых сценариев. */
  function prepareView(): ViewState {
    const collection = commands.collection;
    const selectedTag = collection && (tagRanking(collection) ?? rememberedTags.get(collection.id));
    const canResumeSelection = Boolean(collection?.session || selectionResumeId);
    return {
      ...state, ...commands.view, share,
      saveError: collection ? persistence.saveError(collection.id) : null,
      resumeOptions: () => persistence.summary(),
      displayFields: isMobileResult() ? { ...state.displayFields, userScore: state.mobileResultUserScore } : state.displayFields,
      import: imports.status, backup: backups.preview, selectedTag: selectedTag ?? null, canResumeSelection,
    };
  }

  /** Отображает подготовленные данные и восстанавливает фокус или прокрутку. */
  function render(focusHeading = false): void {
    const collection = commands.collection;
    renderer.render(prepareAppView(navigation.screen, collection, prepareView()), focusHeading);
    if (!firstSelectionNoticeHandled && navigation.screen === 'selection' && !imports.status.loading
        && collection && !collection.session && collection.profile.source !== 'demo') {
      firstSelectionNoticeHandled = true;
      showFirstSelectionNotice(root.querySelector<HTMLElement>('.selection-heading h1')!, collection.media);
    }
  }

  narrowLayout?.addEventListener('change', function onLayoutChange() {
    if (!root.isConnected) narrowLayout?.removeEventListener('change', onLayoutChange);
    else if (navigation.screen === 'result') render();
  });
  bindResultRatingControls(root, (score, position) => {
    if (navigation.screen !== 'result' || !commands.moveRatingBoundary(score, position)) return;
    void saveSelection();
    render();
    const grip = root.querySelector<HTMLElement>(`[data-rating-divider="${score}"]`);
    grip?.focus({ preventScroll: true });
    grip?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });
  root.addEventListener('click', loadCollageTags, true);
  root.addEventListener('click', preventLabelActivationOnCardTitle);
  root.addEventListener('click', event => { void handleClick(event); });
  keyboardScope.addEventListener('keydown', handleComparisonShortcut);
  keyboardScope.addEventListener('keyup', handleComparisonShortcut);
  root.addEventListener('submit', handleSubmit);
  root.addEventListener('cancel', handleBackupEscape, true);
  root.addEventListener('paste', normalizeShikimoriProfilePaste);
  root.addEventListener('input', handleInput);
  root.addEventListener('change', handleChange);
  root.addEventListener('error', handleImageError, true);
  render();
}

/** Допускает только ответы, поддерживаемые контрактом движка. */
function isAnswer(value: string | undefined): value is Answer {
  return value === 'left' || value === 'right' || value === 'tie' || value === 'skip';
}


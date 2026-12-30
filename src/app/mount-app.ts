import { applyLocale } from './locale';
import { rememberPage } from './rendering/remember-page';
import { rememberResultTable } from '../widgets/result/result-table';
import { ResultSections } from '../pages/result-sections';
import { Preferences } from '../storage/preferences';
import type { Collection } from '../entities/collection/model';
import { COVER_PLACEHOLDER } from '../entities/work/cover';
import { CollectionCommands } from '../features/comparison/collection-commands';
import type { ImportSources } from '../features/import-list/list-import';
import { SelectionPersistence } from '../features/selection/selection-persistence';
import { preventSelectionOnTextHighlight } from '../widgets/selection/selection-view';
import { showFirstSelectionNotice } from '../widgets/selection/first-selection-notice';
import type { CollectionStore } from '../storage/collection-store';
import type { SelectionStore } from '../storage/selection-store';
import { AppRenderer } from './rendering/app-renderer';
import { prepareAppView } from './rendering/app-view';
import { ShareScreen } from './share-screen';
import { AppNavigation, navigationAvailability, screenFromAttribute } from './navigation';
import type { Screen } from './navigation';
import { screenPreferences, type ViewState } from './state';
import { comparisonController } from './controllers/comparison-controller';
import { importController } from './controllers/import-controller';
import { resultController } from './controllers/result-controller';
import { activateSelectionRow, selectionController } from './controllers/selection-controller';
import { settingsController } from './controllers/settings-controller';
import { loadCollageTags, showTagStatus } from './controllers/share-controller';

/** Соединяет экран и события DOM с командами коллекции и сценариями. */
export function mountApp(root: HTMLElement, sources: ImportSources, store: CollectionStore,
  selections?: SelectionStore, share = new ShareScreen(), preferences = new Preferences()): () => Promise<void> {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const state = screenPreferences();
  const commands = new CollectionCommands();
  const navigation = new AppNavigation(commands);
  const narrowLayout = root.ownerDocument.defaultView?.matchMedia('(max-width: 900px)');
  const isMobileResult = () => navigation.screen === 'result' && !!narrowLayout?.matches;
  const keyboardScope: EventTarget = root.closest('dialog') ?? root.ownerDocument;
  let firstSelectionNoticeHandled = false;
  const persistence = new SelectionPersistence(store, selections, selections?.get() ?? null);
  const sections = new ResultSections();
  const renderer = new AppRenderer(root, preferences);
  const input = importController({
    root, store, sources, persistence, commands, navigation, state, renderer, share, signal,
    showTagStatus: (message, loading) => showTagStatus(root, message, loading),
    setRankingScenario: (collection, scenario) => selection.setRankingScenario(collection, scenario),
    setResumeId: id => selection.setResumeId(id),
    forgetRanking: id => selection.forgetRanking(id),
    openCollection, saveSelection, navigate, render,
  });
  const { imports, backups } = input;
  const selection = selectionController({
    root, state: state.selection, store, commands, navigation, imports, persistence, renderer, saveSelection, render,
  });
  const comparison = comparisonController({
    root, state: state.selection, display: state.comparison, commands, navigation,
    changeScreen, navigate, initializeResult, saveSelection, render,
  });
  const result = resultController({
    root, commands, navigation, source: sources.shikimori, state: state.result, renderer, saveSelection, render, signal, preferences,
  });
  const settings = settingsController({ root, state, navigation, imports, renderer, isMobileResult, render });

  /** Обрабатывает переходы, выбор набора, обновление и отмену загрузки. */
  function handleClick(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest<HTMLElement>('[data-screen], [data-action]');
    if (!target) {
      if (navigation.screen === 'selection' && !imports.status.loading) activateSelectionRow(event, event.target);
      return;
    }
    if (target.matches(':disabled')) return;
    if (target.dataset.action === 'score-track' && target !== event.target) return;
    event.preventDefault();
    const { action } = target.dataset;
    const screen = navigation.screen;
    if (action === 'cancel-import') {
      if (imports.status.cancellable) imports.cancel();
      return;
    }
    if (action === 'toggle-panel-group' || action === 'open-settings') return settings.click(target);
    if (imports.status.loading) return;
    if (action === 'edit-selection' && screen !== 'result' && screen !== 'comparison') return;
    const collection = commands.collection;
    const destination = target.dataset.action === 'edit-selection' ? 'selection' : screenFromAttribute(target.dataset.screen);
    if (destination) {
      const { screens } = navigationAvailability(navigation.screen, collection, state.selection.scenario, imports.status.loading, commands.view);
      if (!screens[destination]) return;
      if (destination === 'comparison' && (!collection?.session || navigation.screen === 'selection')) {
        comparison.startComparison();
        return;
      }
      if (destination === 'selection' && navigation.screen !== 'selection' && collection?.session) {
        selection.setResumeId(collection.id);
        state.selection.scenario = 'resume';
        state.selection.tagPickerOpen = false;
      }
      navigate(destination);
      imports.resetFeedback();
      render(true);
      return;
    }
    if (screen === 'import' || action === 'export-collection' || action === 'retry-list-import') {
      void input.click(target);
      return;
    }
    if (!collection) return;
    if (screen === 'selection' && action !== 'start-comparison') return selection.click(target, event);
    if (screen === 'result' && action !== 'resume-comparison' && action !== 'reposition' && action !== 'revise-pair') {
      return result.click(target);
    }
    if (screen !== 'share') comparison.click(target);
  }

  function handleChange(event: Event): void {
    const field = event.target;
    if (field instanceof HTMLSelectElement && field.matches('[data-locale]')) {
      if (field.value !== 'ru' && field.value !== 'en') return;
      const restore = rememberPage(root);
      const restoreTable = navigation.screen === 'result' ? rememberResultTable(root) : undefined;
      applyLocale(root.ownerDocument, field.value, preferences);
      renderer.refreshLanguage();
      render(false);
      if (navigation.screen === 'share' && imports.status.method === 'metadata') {
        showTagStatus(root, imports.status.error?.message ?? imports.status.message, imports.status.loading);
      }
      for (const dialog of root.ownerDocument.querySelectorAll('dialog[open]')) {
        dialog.dispatchEvent(new Event('docchirank-locale'));
      }
      restoreTable?.(root);
      restore();
      // После выбора языка стрелки снова должны управлять сравнением.
      if (navigation.screen === 'comparison' && field === root.ownerDocument.activeElement) {
        root.querySelector<HTMLElement>('.screen-content h1')?.focus({ preventScroll: true });
      }
      return;
    }
    if (imports.status.loading || !(field instanceof HTMLSelectElement || field instanceof HTMLInputElement) || field.disabled) return;
    if (field instanceof HTMLInputElement && field.name === 'display-field') return settings.change(field);
    switch (navigation.screen) {
      case 'import': return input.change(field);
      case 'selection': if (field instanceof HTMLInputElement) selection.change(field); return;
      case 'comparison': return comparison.change(field);
      case 'result': return result.change(field);
    }
  }

  /** Заменяет недоступную обложку, сохраняя работоспособность карточки. */
  function handleImageError(event: Event): void {
    if (!(event.target instanceof HTMLImageElement)) return;
    event.target.outerHTML = COVER_PLACEHOLDER();
  }

  /** Открывает сохранённую коллекцию и при необходимости записывает её один раз. */
  function openCollection(collection: Collection, forceSave = false): boolean {
    selection.setResumeId(null);
    const changed = commands.open(collection);
    selection.setRankingScenario(collection);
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
    navigation.show(destination);
    if (destination === 'share') {
      void share.open(() => {
        if (root.isConnected && navigation.screen === 'share') render(true);
      }, preferences);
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
    if (!signal.aborted && error !== undefined && commands.collection?.id === collection.id) renderer.showSaveError(error);
  }

  /** Собирает состояние экрана из данных независимых сценариев. */
  function prepareView(): ViewState {
    const collection = commands.collection;
    const { displayFields } = state.shared;
    return {
      ...state.shared, ...state.selection, ...state.comparison, ...state.result, ...commands.view, ...selection.view(collection),
      share, importMode: state.importMode,
      saveError: collection ? persistence.saveError(collection.id) : null,
      resumeOptions: () => persistence.summary(),
      displayFields: isMobileResult() ? { ...displayFields, userScore: state.result.mobileResultUserScore } : displayFields,
      import: imports.status, backup: backups.preview,
    };
  }

  /** Отображает подготовленные данные и восстанавливает фокус или прокрутку. */
  function render(focusHeading = false): void {
    if (signal.aborted) return;
    const collection = commands.collection;
    renderer.render(prepareAppView(navigation.screen, collection, prepareView(), sections), focusHeading);
    if (!firstSelectionNoticeHandled && navigation.screen === 'selection' && !imports.status.loading
        && collection && !collection.session && collection.profile.source !== 'demo') {
      firstSelectionNoticeHandled = true;
      showFirstSelectionNotice(root.querySelector<HTMLElement>('[data-selection-heading]')!, collection.media, preferences, signal);
    }
  }

  renderer.placeLanguagePicker(!!narrowLayout?.matches);
  narrowLayout?.addEventListener('change', () => {
    renderer.placeLanguagePicker(narrowLayout.matches);
    if (!narrowLayout.matches) renderer.closeMobileDialogs();
    if (navigation.screen === 'result') render();
  }, { signal });
  root.addEventListener('click', event => {
    if (navigation.screen === 'share') void loadCollageTags(root, imports, event, signal);
    preventSelectionOnTextHighlight(event);
  }, { capture: true, signal });
  root.addEventListener('click', handleClick, { signal });
  keyboardScope.addEventListener('keydown', comparison.shortcut, { signal });
  keyboardScope.addEventListener('keyup', comparison.shortcut, { signal });
  root.addEventListener('submit', event => {
    if (navigation.screen !== 'import') return;
    if (imports.status.loading) event.preventDefault();
    else input.submit(event);
  }, { signal });
  root.addEventListener('cancel', input.cancel, { capture: true, signal });
  root.addEventListener('paste', input.paste, { signal });
  root.addEventListener('input', event => {
    const field = event.target;
    if (imports.status.loading || !(field instanceof HTMLInputElement)) return;
    if (navigation.screen === 'import' && field.id === 'profile-input') imports.rememberInput(field.value);
    if (navigation.screen === 'selection') selection.preview(field);
  }, { signal });
  root.addEventListener('change', handleChange, { signal });
  root.addEventListener('error', handleImageError, { capture: true, signal });
  render();

  return async () => {
    if (!signal.aborted) {
      lifetime.abort();
      imports.dispose();
      backups.cancel();
      renderer.dispose();
    }
    await persistence.flush();
  };
}

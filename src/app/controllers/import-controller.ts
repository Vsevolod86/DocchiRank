import { userMessage, i18n } from '../../shared/i18n/i18n';
import type { Collection } from '../../entities/collection/model';
import { CollectionBackups, exportBackup } from '../../features/backup/collection-backups';
import type { CollectionCommands } from '../../features/comparison/collection-commands';
import { ListImport } from '../../features/import-list/list-import';
import type { ImportSources } from '../../features/import-list/list-import';
import { initialDisplayFilters } from '../../features/selection/filters';
import type { SelectionPersistence } from '../../features/selection/selection-persistence';
import { downloadJson } from '../../shared/lib/download';
import { showDeleteCollectionDialog } from '../../widgets/import/delete-collection-dialog';
import { showMissingProfileDialog } from '../../widgets/import/import-view';
import { normalizeShikimoriProfilePaste } from '../../widgets/shikimori/profile-field';
import type { CollectionStore } from '../../storage/collection-store';
import type { AppRenderer } from '../rendering/app-renderer';
import type { ShareScreen } from '../share-screen';
import type { AppNavigation } from '../navigation';
import type { ScreenPreferences } from '../state';

interface ImportContext {
  root: HTMLElement;
  store: CollectionStore;
  sources: ImportSources;
  persistence: SelectionPersistence;
  commands: Pick<CollectionCommands, 'collection' | 'open' | 'replaceCollection' | 'forgetCollection' | 'reportError'>;
  navigation: Pick<AppNavigation, 'screen'>;
  state: Pick<ScreenPreferences, 'selection' | 'importMode'>;
  renderer: Pick<AppRenderer, 'contentUpdated'>;
  share: Pick<ShareScreen, 'forget'>;
  showTagStatus(message: string, loading: boolean): void;
  setRankingScenario(collection: Collection, scenario?: 'resume'): void;
  setResumeId(id: string | null): void;
  forgetRanking(id: string): void;
  openCollection(collection: Collection, forceSave?: boolean): boolean;
  saveSelection(collection: Collection): Promise<void>;
  navigate(screen: 'selection'): void;
  render(focusHeading?: boolean): void;
  signal: AbortSignal;
}

export function importController({ root, store, sources, persistence, commands, navigation, state, renderer, share,
  showTagStatus, setRankingScenario, setResumeId, forgetRanking, openCollection, saveSelection, navigate, render, signal }: ImportContext) {
  const backups = new CollectionBackups(store);
  const imports = new ListImport(sources, store, {
    currentCollection: () => commands.collection,
    apply: applyImportedCollection,
    save: saveSelection,
    onProgress: showImportProgress,
    onChange: event => {
      if (signal.aborted) return;
      const { method, error } = imports.status;
      const showListLoading = event === 'profile-verified';
      if (showListLoading) navigate('selection');
      const focusHeading = showListLoading
        || event === 'finish' && method !== 'metadata' && !error && navigation.screen === 'selection';
      render(focusHeading);
      if (event === 'finish' && method === 'profile' && error && navigation.screen === 'import') {
        const field = root.querySelector<HTMLInputElement>('#profile-input');
        if (field && error.code === 'not-found') showMissingProfileDialog(field, signal);
        else field?.focus({ preventScroll: true });
      }
    },
  });
  let demoPending = false;
  async function click(target: HTMLElement): Promise<void> {
    if (target.dataset.action === 'export-collection') { exportCollection(); return; }
    if (target.dataset.action === 'retry-list-import' && navigation.screen === 'selection' && !commands.collection) {
      await imports.retryProfile();
      return;
    }
    if (navigation.screen !== 'import') return;
    if (target.dataset.action === 'resume-selection') { resumeSelection(); return; }
    if (target.dataset.action === 'delete-collection') {
      deleteSavedCollection(target);
      return;
    }
    if (target.dataset.action === 'import-backup-copy' || target.dataset.action === 'import-backup-replace') {
      restoreBackup(target.dataset.action === 'import-backup-copy'); return;
    }
    if (target.dataset.action === 'cancel-backup') { cancelBackup(); return; }
    if (target.dataset.action === 'load-demo' && !demoPending) {
      demoPending = true;
      try {
        const demo = await imports.loadDemo(signal);
        if (signal.aborted || navigation.screen !== 'import' || imports.status.loading) return;
        applyImportedCollection(demo, 'demo');
        void saveSelection(demo);
        imports.resetFeedback();
        render(true);
      } catch {
        if (signal.aborted || navigation.screen !== 'import' || imports.status.loading) return;
        imports.resetFeedback(() => i18n.errors.couldNotLoadTheDemo);
        render();
      } finally {
        demoPending = false;
      }
    }
  }

  /** Создаёт переносимую копию без загрузки пользовательских данных на сервер. */
  function exportCollection(): void {
    const collection = commands.collection;
    if (!collection) return;
    try {
      const { filename, text } = exportBackup(collection);
      downloadJson(filename, text);
    } catch (error) {
      commands.reportError(userMessage(error, () => i18n.errors.couldNotCreateABackup));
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
    state.selection.filters = initialDisplayFilters(restored.media);
    imports.setMessage(() => i18n.backup.collectionRestored);
    openCollection(restored, true);
    render(true);
  }

  /** Удаляет подтверждённое сохранение и при необходимости закрывает его текущую сессию. */
  function deleteSavedCollection(trigger: HTMLElement): void {
    const collection = persistence.summary().selected;
    if (!collection) return;
    showDeleteCollectionDialog({
      trigger, signal,
      name: collection.name,
      remove: async () => {
        const error = await persistence.remove(collection.id);
        if (signal.aborted) return null;
        if (error) return error;
        forgetRanking(collection.id);
        commands.forgetCollection(collection.id);
        share.forget(collection.id);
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
    state.selection.filters = initialDisplayFilters(stored.media);
    imports.resetFeedback(() => stored.session ? i18n.backup.sessionRestored : i18n.backup.selectionRestored);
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
      setResumeId(restored ? collection.id : null);
      state.selection.filters = initialDisplayFilters(collection.media);
      setRankingScenario(collection, restored ? 'resume' : undefined);
    }
    navigate('selection');
  }

  /** Показывает прогресс, сохраняя фокус и состояние остальной разметки. */
  function showImportProgress(message: string): void {
    if (signal.aborted) return;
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

  function change(input: HTMLSelectElement | HTMLInputElement): void {
    if (input instanceof HTMLSelectElement) {
      const select = input;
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
      if (select.name === 'resume-collection' && persistence.preferCollection(select.value)) {
        render();
        root.querySelector<HTMLSelectElement>('[name="resume-collection"]')?.focus({ preventScroll: true });
      }
      return;
    }
    if (input instanceof HTMLInputElement && input.name === 'collection-backup') {
      const file = input.files?.[0];
      input.value = '';
      if (file) void readBackup(file);
      return;
    }
  }

  return { imports, backups, click, change, submit: handleSubmit, cancel: handleBackupEscape, paste: normalizeShikimoriProfilePaste };
}

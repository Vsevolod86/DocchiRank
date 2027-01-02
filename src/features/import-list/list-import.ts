import { i18n, format, plural } from '../../shared/i18n/i18n';
import { DEFAULT_IMPORT_MEDIA } from '../../config/interface';
import { createCollection } from '../../entities/collection/collection';
import { restoreImportedRanking } from '../../entities/collection/comparison';
import type { Collection } from '../../entities/collection/model';
import type { ListMedia } from '../../entities/work/model';
import type { SourceSnapshot } from '../../entities/collection/list';
import { mergeImportedList } from '../../entities/collection/reimport';
import type { ListMetadataSource, ListSource, ImportOptions, ImportProgress } from '../../integrations/list-source';
import { ImportError, parseProfileInput } from '../../integrations/shikimori/api-data';
import type { ImportErrorCode } from '../../integrations/shikimori/api-data';
import type { CollectionStore } from '../../storage/collection-store';

/** Данные операции импорта или подгрузки метаданных. */
export interface ImportStatus {
  method: 'profile' | 'metadata';
  media: ListMedia;
  profileInput: string;
  loading: boolean;
  cancellable: boolean;
  message: string;
  skippedWorks?: number;
  error: Readonly<{ message: string; code?: ImportErrorCode }> | null;
}

/** Источники списка для реального профиля и автономной демонстрации. */
export interface ImportSources {
  demo: ListSource;
  shikimori: ListMetadataSource;
}

/** Связывает сценарий с активной коллекцией, сохранением и уведомлениями. */
interface ImportCallbacks {
  currentCollection(): Collection | null;
  apply(collection: Collection, reason: 'import' | 'ranking' | 'update'): void;
  save(collection: Collection): Promise<void>;
  onChange(event: 'start' | 'profile-verified' | 'finish'): void;
  onProgress(message: string): void;
}

/** Выполняет импорт списка и отменяемую подгрузку метаданных. */
export class ListImport {
  private disposed = false;
  private controller: AbortController | null = null;
  private refreshId: string | null = null;
  private progress: ImportProgress | null = null;
  private messages: (() => string)[] = [];
  private state: Omit<ImportStatus, 'message'> = {
    method: 'profile', media: DEFAULT_IMPORT_MEDIA, profileInput: '',
    loading: false, cancellable: false, error: null,
  };

  /** Принимает источники, хранилище и операции с коллекцией. */
  constructor(private readonly sources: ImportSources, private readonly store: CollectionStore, private readonly callbacks: ImportCallbacks) {}

  /** Возвращает состояние текущей операции. */
  get status(): Readonly<ImportStatus> {
    const message = this.progress ? progressMessage(this.progress) : this.messages.map(render => render()).join(' ');
    return { ...this.state, message };
  }

  /** Сохраняет черновик ника между обновлениями экрана импорта. */
  rememberInput(input: string): void { this.state.profileInput = input; }

  /** Запоминает категорию для импорта по нику и повторной загрузки. */
  rememberMedia(media: ListMedia): void { this.state.media = media; }

  /** Убирает ошибку и задаёт новое сообщение. */
  resetFeedback(message?: () => string): void {
    this.progress = null;
    delete this.state.skippedWorks;
    this.state.error = null;
    this.messages = message ? [message] : [];
  }

  /** Обновляет сообщение, сохраняя состояние последнего импорта. */
  setMessage(message: () => string): void { this.messages = [message]; }

  /** Закрывает сценарий, включая источники, которые не поддерживают отмену. */
  dispose(): void {
    this.disposed = true;
    this.controller?.abort();
    this.controller = null;
  }

  /** Отменяет текущую сетевую операцию. */
  cancel(): void { this.controller?.abort(); }

  /** Восстанавливает демонстрацию из памяти или создаёт её из исходного набора. */
  async loadDemo(signal: AbortSignal): Promise<Collection> {
    const snapshot = await this.sources.demo.load('demo', { signal });
    return this.store.get('demo') ?? createCollection(snapshot, snapshot.entries.map(entry => entry.workId), 'demo');
  }

  /** Загружает новый профиль или обновляет явно переданную текущую коллекцию. */
  async importProfile(input: string, media = this.state.media, refresh?: Collection): Promise<void> {
    if (this.state.loading) return;
    this.refreshId = refresh?.id ?? null;
    this.state.media = media;
    let nickname: string;
    try { nickname = parseProfileInput(input); }
    catch (error) {
      if (!(error instanceof ImportError)) throw error;
      this.messages = [];
      this.state = { ...this.state, method: 'profile', profileInput: input, error };
      this.callbacks.onChange('finish');
      return;
    }
    this.state.profileInput = nickname;
    const options = this.start('profile');
    let skippedWorks = 0;
    try {
      const snapshot = await this.sources.shikimori.load(nickname, {
        ...options, media,
        onSkippedWorks: count => { skippedWorks = count; },
        onProfileVerified: profile => {
          if (options.signal !== this.controller?.signal || options.signal?.aborted) return;
          this.state.profileInput = profile.nickname;
          this.progress = { stage: 'access', loaded: 0 };
          this.callbacks.onChange('profile-verified');
        },
      });
      if (this.disposed || options.signal?.aborted) return;
      await this.applyImportedList(snapshot, refresh);
      if (skippedWorks) this.state.skippedWorks = skippedWorks;
    } catch (error) {
      this.messages = [];
      if (error instanceof ImportError && error.code === 'cancelled') this.messages = [() => error.message];
      else if (error instanceof ImportError) this.state.error = error;
      else {
        console.error(error);
        this.state.error = { get message() { return i18n.import.loadFailed; } };
      }
    } finally {
      this.finish();
    }
  }

  /** Повторяет загрузку с тем же намерением обновить или создать коллекцию. */
  retryProfile(): Promise<void> {
    const current = this.callbacks.currentCollection();
    return this.importProfile(this.state.profileInput, this.state.media,
      current && current.id === this.refreshId ? current : undefined);
  }

  /** Открывает импорт в отдельной коллекции или применяет явное обновление списка. */
  private async applyImportedList(snapshot: SourceSnapshot, refresh?: Collection): Promise<void> {
    const imported = refresh ? mergeImportedList(refresh, snapshot) : this.createImportedCollection(snapshot);
    const ranking = restoreImportedRanking(imported);
    const next = ranking ?? imported;
    this.callbacks.apply(next, ranking ? 'ranking' : 'import');
    this.state.profileInput = snapshot.profile.nickname;
    const count = snapshot.entries.length;
    const key = refresh ? 'listUpdated' : 'listLoaded';
    this.messages = [ranking ? () => i18n.import.rankingRestored : () => format(i18n.import[key], { count })];
    await this.callbacks.save(next);
  }

  /** Различает повторные импорты одного источника, сохраняя его прежние коллекции. */
  private createImportedCollection(snapshot: SourceSnapshot): Collection {
    const { id: profileId, source: sourceKind } = snapshot.profile;
    const media = snapshot.media;
    const defaultId = media === 'manga' ? `manga:${sourceKind}:${profileId}` : `${sourceKind}:${profileId}`;
    const summaries = this.store.listSummaries();
    if (!summaries.some(item => item.id === defaultId)) return createCollection(snapshot, [], defaultId);

    const next = createCollection(snapshot, [], `collection:${crypto.randomUUID()}`);
    const names = new Set(summaries.filter(item => item.media === media).map(item => item.name));
    let number = 2;
    while (names.has(`${next.name} (${number})`)) number++;
    next.name += ` (${number})`;
    return next;
  }

  /** Дополняет импортированный или восстановленный список, сохраняя успешно загруженные пакеты. */
  async enrichCollection(scope: 'missing-tags' | 'ranking-tags'): Promise<void> {
    const current = this.callbacks.currentCollection();
    if (this.disposed || !current || current.profile.source === 'demo' || this.state.loading) return;

    const ranked = scope === 'ranking-tags' ? new Set(current.orderedIds) : null;
    const works = current.works.filter(work =>
      (!ranked || ranked.has(work.id)) && (work.genres === undefined || work.themes === undefined));
    if (works.length === 0) return;
    const ids = new Set(works.map(work => work.id));
    const input = { ...current, works, entries: current.entries.filter(entry => ids.has(entry.workId)) };
    const options = this.start('metadata', () => i18n.import.loadingTitleDetails);
    try {
      const result = await this.sources.shikimori.enrich(input, options);
      if (this.disposed) return;
      const updated = mergeImportedList(current, result.snapshot);
      this.callbacks.apply(updated, 'update');
      await this.callbacks.save(updated);
      const counts = { matched: result.matched, total: works.length };
      this.messages = [() => format(i18n.import.titleDetailsReceivedOf, counts)];
      if (result.error instanceof ImportError && result.error.code === 'cancelled') {
        this.messages.push(() => i18n.import.metadataCancelled);
      } else if (result.error) {
        const cause = result.error;
        if (!(cause instanceof ImportError)) console.error(cause);
        this.state.error = { get message() { return scope === 'ranking-tags' ? i18n.import.partialTags
          : format(i18n.import.partialMetadata, { reason: cause instanceof ImportError ? cause.message : i18n.import.loadFailed }); } };
      } else if (result.matched < works.length) {
        const missing = works.length - result.matched;
        this.messages.push(() => plural(i18n.import.missingMetadata, missing));
      }
    } catch (error) {
      console.error(error);
      this.messages = [];
      this.state.error = { get message() { return scope === 'ranking-tags' ? i18n.import.tagsFailed
        : i18n.import.metadataFailed; } };
    } finally {
      this.finish();
    }
  }

  /** Начинает операцию и принимает прогресс только от её источника. */
  private start(method: ImportStatus['method'], message?: () => string): ImportOptions {
    this.resetFeedback(message);
    this.state = { ...this.state, method, loading: true, cancellable: true };
    const controller = new AbortController();
    this.controller = controller;
    this.callbacks.onChange('start');
    return { signal: controller.signal, onProgress: progress => {
      if (this.controller !== controller) return;
      this.progress = { ...progress };
      this.callbacks.onProgress(this.status.message);
    } };
  }

  /** Завершает операцию до следующего импорта или подгрузки. */
  private finish(): void {
    this.progress = null;
    this.state.loading = false;
    this.state.cancellable = false;
    this.controller = null;
    if (!this.disposed) this.callbacks.onChange('finish');
  }
}

/** Переводит стадии интеграции в короткие сообщения, полезные при ожидании. */
function progressMessage(progress: ImportProgress): string {
  switch (progress.stage) {
    case 'profile': return ''; // Проверка уже обозначена на кнопке импорта.
    case 'access': return i18n.import.checkingListAccess;
    case 'entries': return format(i18n.import.entriesProgress, { loaded: progress.loaded });
    case 'metadata': return format(i18n.import.progress, { loaded: progress.loaded, total: progress.total ?? progress.loaded });
    case 'waiting': return format(i18n.import.rateLimitProgress, { seconds: progress.waitSeconds ?? 1, loaded: progress.loaded });
  }
}

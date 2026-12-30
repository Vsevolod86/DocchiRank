import { DEFAULT_IMPORT_MEDIA, SCREEN_DEFAULTS } from '../../config/interface';
import { mergeListMetadata } from '../../entities/collection/list-metadata';
import { createCollection } from '../../entities/collection/collection';
import { restoreImportedRanking } from '../../entities/collection/comparison';
import type { Collection } from '../../entities/collection/model';
import type { ListMedia } from '../../entities/work/model';
import type { SourceSnapshot } from '../../entities/collection/list';
import { mergeImportedList } from '../../entities/collection/reimport';
import type { ListMetadataSource, ListSource, ImportOptions, ImportProgress } from '../../integrations/list-source';
import { ImportError, parseProfileInput } from '../../integrations/shikimori/api-data';
import type { ImportErrorCode } from '../../integrations/shikimori/api-data';
import { parseShikimoriExport } from '../../integrations/shikimori/list-json';
import type { CollectionStore } from '../../storage/collection-store';

/** Данные операции импорта или подгрузки метаданных. */
export interface ImportStatus {
  method: ImportMethod | 'metadata';
  media: ListMedia;
  profileInput: string;
  loading: boolean;
  cancellable: boolean;
  message: string;
  error: Readonly<{ message: string; code?: ImportErrorCode }> | null;
}

/** Доступные в карточке способы импорта списка Shikimori. */
export type ImportMethod = 'profile' | 'file';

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
  private state: ImportStatus = {
    method: SCREEN_DEFAULTS.importMode, media: DEFAULT_IMPORT_MEDIA, profileInput: '',
    loading: false, cancellable: false, message: '', error: null,
  };

  /** Принимает источники, хранилище и операции с коллекцией. */
  constructor(private readonly sources: ImportSources, private readonly store: CollectionStore, private readonly callbacks: ImportCallbacks) {}

  /** Возвращает состояние текущей операции. */
  get status(): Readonly<ImportStatus> { return this.state; }

  /** Сохраняет черновик ника между обновлениями экрана импорта. */
  rememberInput(input: string): void { this.state.profileInput = input; }

  /** Запоминает категорию для импорта по нику и повторной загрузки. */
  rememberMedia(media: ListMedia): void { this.state.media = media; }

  /** Убирает ошибку и задаёт новое сообщение. */
  resetFeedback(message = ''): void {
    this.state.error = null;
    this.state.message = message;
  }

  /** Обновляет сообщение, сохраняя состояние последнего импорта. */
  setMessage(message: string): void { this.state.message = message; }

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
      this.state = { ...this.state, method: 'profile', profileInput: input, message: '', error };
      this.callbacks.onChange('finish');
      return;
    }
    return this.importList('profile', options => this.sources.shikimori.load(nickname, {
      ...options, media,
      onProfileVerified: profile => {
        if (options.signal !== this.controller?.signal || options.signal?.aborted) return;
        this.state.profileInput = profile.nickname;
        this.state.message = progressMessage({ stage: 'access', loaded: 0 });
        this.callbacks.onChange('profile-verified');
      },
    }), nickname, refresh);
  }

  /** Повторяет загрузку с тем же намерением обновить или создать коллекцию. */
  retryProfile(): Promise<void> {
    const current = this.callbacks.currentCollection();
    return this.importProfile(this.state.profileInput, this.state.media,
      current && current.id === this.refreshId ? current : undefined);
  }

  /** Читает выгрузку Shikimori и передаёт её в общий процесс импорта. */
  importFile(filename: string, readText: () => Promise<string>): Promise<void> {
    return this.importList('file', async () => parseShikimoriExport(await readText(), filename), this.state.profileInput);
  }

  /** Сохраняет полный список и дополняет публичными полями только JSON-выгрузку. */
  private async importList(method: ImportMethod, read: (options: ImportOptions) => Promise<SourceSnapshot>,
    input: string, refresh?: Collection): Promise<void> {
    if (this.state.loading) return;
    this.state.profileInput = input;
    const message = method === 'file' ? 'Читаю JSON-файл…' : '';
    const options = this.start(method, message, method !== 'file');
    try {
      const snapshot = await read(options);
      if (this.disposed || options.signal?.aborted) return;
      await this.applyImportedList(snapshot, refresh);
    } catch (error) {
      this.state.message = '';
      if (error instanceof ImportError && error.code === 'cancelled') this.state.message = error.message;
      else this.state.error = error instanceof Error ? error : { message: 'Не удалось загрузить список. Попробуй ещё раз.' };
      return;
    } finally {
      this.finish();
    }
    if (method === 'file') await this.enrichCollection();
  }

  /** Открывает импорт в отдельной коллекции или применяет явное обновление списка. */
  private async applyImportedList(snapshot: SourceSnapshot, refresh?: Collection): Promise<void> {
    const imported = refresh ? mergeImportedList(refresh, snapshot) : this.createImportedCollection(snapshot);
    const ranking = restoreImportedRanking(imported);
    const next = ranking ?? imported;
    this.callbacks.apply(next, ranking ? 'ranking' : 'import');
    if (this.state.method === 'profile') this.state.profileInput = snapshot.profile.nickname;
    this.state.message = ranking ? 'Рейтинг восстановлен.'
      : `${refresh ? 'Список обновлён' : 'Список загружен'}. Получено записей: ${snapshot.entries.length}.`;
    await this.callbacks.save(next);
  }

  /** Различает повторные импорты одного источника, сохраняя его прежние коллекции. */
  private createImportedCollection(snapshot: SourceSnapshot): Collection {
    const { id: profileId, source: sourceKind } = snapshot.profile;
    const media = snapshot.media;
    const defaultId = media === 'manga' ? `manga:${sourceKind}:${profileId}` : `${sourceKind}:${profileId}`;
    const summaries = this.store.listSummaries();
    if (!summaries.some(item => item.id === defaultId)) return createCollection(snapshot, [], defaultId);

    const saved = sourceKind === 'shikimori-json' ? this.store.get(defaultId) : null;
    const source = saved ? mergeListMetadata(snapshot, saved.works) : snapshot;
    const next = createCollection(source, [], `collection:${crypto.randomUUID()}`);
    const names = new Set(summaries.filter(item => item.media === media).map(item => item.name));
    let number = 2;
    while (names.has(`${next.name} (${number})`)) number++;
    next.name += ` (${number})`;
    return next;
  }

  /** Дополняет импортированный или восстановленный список, сохраняя успешно загруженные пакеты. */
  async enrichCollection(scope: 'all' | 'missing-tags' | 'ranking-tags' = 'all'): Promise<void> {
    const current = this.callbacks.currentCollection();
    if (this.disposed || !current || current.profile.source === 'demo' || this.state.loading) return;

    const ranked = scope === 'ranking-tags' ? new Set(current.orderedIds) : null;
    const works = scope === 'all' ? current.works : current.works.filter(work =>
      (!ranked || ranked.has(work.id)) && (work.genres === undefined || work.themes === undefined));
    if (works.length === 0) return;
    const ids = new Set(works.map(work => work.id));
    const input = scope === 'all' ? current : { ...current, works, entries: current.entries.filter(entry => ids.has(entry.workId)) };
    const restoredMessage = this.state.method === 'file' && current.session ? this.state.message : '';
    const options = this.start('metadata', 'Подгружаю сведения о тайтлах…', true);
    try {
      const result = await this.sources.shikimori.enrich(input, options);
      if (this.disposed) return;
      const updated = mergeImportedList(current, result.snapshot);
      this.callbacks.apply(updated, 'update');
      await this.callbacks.save(updated);
      this.state.message = `Получены сведения о тайтлах: ${result.matched} из ${works.length}.`;
      if (result.error instanceof ImportError && result.error.code === 'cancelled') {
        this.state.message += ' Подгрузка отменена; список и полученные сведения сохранены.';
      } else if (result.error) {
        this.state.error = { message: scope === 'ranking-tags' ? 'Не удалось загрузить все жанры и темы. Раскрой группу ещё раз.'
          : `Подгрузка завершена не полностью. ${result.error.message} Чтобы повторить её, импортируй тот же JSON.` };
      } else if (result.matched < works.length) {
        this.state.message += ` Для ${works.length - result.matched} произведений Shikimori не вернул сведения; они остались в наборе.`;
      }
    } catch {
      this.state.message = '';
      this.state.error = { message: scope === 'ranking-tags' ? 'Не удалось загрузить жанры и темы. Раскрой группу ещё раз.'
        : 'Не удалось подгрузить сведения о тайтлах. Чтобы повторить подгрузку, импортируй тот же JSON.' };
    } finally {
      if (restoredMessage) this.state.message = (restoredMessage + ' ' + this.state.message).trimEnd();
      this.finish();
    }
  }

  /** Начинает операцию и принимает прогресс только от её источника. */
  private start(method: ImportStatus['method'], message: string, cancellable: boolean): ImportOptions {
    this.state = { ...this.state, method, loading: true, cancellable, message, error: null };
    const controller = new AbortController();
    this.controller = controller;
    this.callbacks.onChange('start');
    return { signal: controller.signal, onProgress: progress => {
      if (this.controller !== controller) return;
      this.state.message = progressMessage(progress);
      this.callbacks.onProgress(this.state.message);
    } };
  }

  /** Завершает операцию до следующего импорта или подгрузки. */
  private finish(): void {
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
    case 'access': return 'Проверяю доступ к списку…';
    case 'entries': return `Загружаю список. Получено записей: ${progress.loaded}.`;
    case 'metadata': return `Подгружаю данные тайтлов. Обработано: ${progress.loaded} из ${progress.total ?? progress.loaded}.`;
    case 'waiting': return `Ожидаю разрешённого времени запроса: до ${progress.waitSeconds ?? 1} с. Получено записей: ${progress.loaded}.`;
  }
}

import type { Collection } from '../entities/collection/model';
import { copyCollectionForStorage } from './collection-backup';
import { deleteCollectionRecord, openCollectionDatabase, readCollectionRecords, writeCollectionRecord } from './collection-database';
import type { CollectionRevision } from './collection-database';

export type CollectionSaveResult = 'saved' | 'conflict' | 'failed';
export type CollectionRemovalResult = 'removed' | 'conflict' | 'failed';

/** Сведения для выбора сохранения без списка тайтлов и истории сравнений. */
export interface CollectionSummary extends Pick<Collection, 'id' | 'name' | 'media'> {
  nickname: string;
  source: Collection['profile']['source'];
  selectedCount: number;
}

function summarize({ id, name, media, profile, selectedIds }: Collection): CollectionSummary {
  return { id, name, media, nickname: profile.nickname, source: profile.source, selectedCount: selectedIds.length };
}

/** Граница хранения коллекций: читатель и хранилище владеют разными копиями данных. */
export interface CollectionStore {
  /** Возвращает независимую копию коллекции либо null при её отсутствии. */
  get(id: string): Collection | null;
  /** Обновляет копию в памяти и сообщает результат постоянной записи после её завершения. */
  set(collection: Collection): Promise<CollectionSaveResult>;
  /** Удаляет одну коллекцию и сообщает результат после удаления из кэша. */
  remove(id: string): Promise<CollectionRemovalResult>;
  /** Перечисляет рабочие копии в порядке хранилища, включая ещё не записанные изменения. */
  listSummaries(): CollectionSummary[];
  /** Возвращает независимые копии всех известных коллекций. */
  list(): Collection[];
}

/** Временное хранилище демонстрации, действующее до перезагрузки страницы. */
export class MemoryCollectionStore implements CollectionStore {
  private readonly collections = new Map<string, Collection>();

  /** Возвращает независимую копию коллекции либо null при её отсутствии. */
  get(id: string): Collection | null {
    const collection = this.collections.get(id);
    return collection ? structuredClone(collection) : null;
  }

  /** Сохраняет данные без общей изменяемой памяти с вызывающим кодом. */
  async set(collection: Collection): Promise<CollectionSaveResult> {
    this.collections.set(collection.id, structuredClone(collection));
    return 'saved';
  }

  /** Удаляет временную коллекцию из памяти. */
  async remove(id: string): Promise<CollectionRemovalResult> {
    this.collections.delete(id);
    return 'removed';
  }

  listSummaries(): CollectionSummary[] {
    return Array.from(this.collections.values(), summarize);
  }

  /** Перечисляет коллекции без общей изменяемой памяти. */
  list(): Collection[] {
    return Array.from(this.collections.values(), collection => structuredClone(collection));
  }
}

/** Хранит рабочие копии коллекций и версии, на основе которых вкладка вносит изменения. */
export class BrowserCollectionStore implements CollectionStore {
  private readonly collections = new Map<string, Collection>();
  private readonly revisions = new Map<string, CollectionRevision>();
  private readonly writes = new Map<string, Promise<CollectionSaveResult>>();
  private readonly removals = new Set<string>();

  /** Связывает рабочие копии с одним соединением IndexedDB. */
  private constructor(private readonly database: IDBDatabase | null) {}

  /** Загружает сохранения или открывает временное хранилище при недоступности базы. */
  static async open(factory?: IDBFactory): Promise<BrowserCollectionStore> {
    let database: IDBDatabase | null = null;
    try {
      database = await openCollectionDatabase(factory ?? globalThis.indexedDB);
      const store = new BrowserCollectionStore(database);
      for (const { collection, revision } of await readCollectionRecords(database)) {
        store.collections.set(collection.id, collection);
        store.revisions.set(collection.id, revision);
      }
      return store;
    } catch {
      database?.close();
      return new BrowserCollectionStore(null);
    }
  }

  /** Возвращает независимую копию последнего известного состояния. */
  get(id: string): Collection | null {
    const collection = this.collections.get(id);
    return collection ? structuredClone(collection) : null;
  }

  /** Ставит снимок в очередь своей коллекции, сохраняя актуальную копию при отказе или конфликте. */
  async set(collection: Collection): Promise<CollectionSaveResult> {
    if (this.removals.has(collection.id)) return 'conflict';
    let cached: Collection;
    try {
      cached = copyCollectionForStorage(collection);
    } catch {
      return 'failed';
    }
    const demo = cached.profile.source === 'demo';
    if (demo) cached.works = structuredClone(collection.works);
    // Очередь и кэш только читают снимок. Следующий set заменяет его, а get и list выдают копии.
    this.collections.set(cached.id, cached);
    if (demo) return 'saved';
    const database = this.database;
    if (!database) return 'failed';

    const { id } = cached;
    const write = (this.writes.get(id) ?? Promise.resolve()).then(async (): Promise<CollectionSaveResult> => {
      try {
        const result = await writeCollectionRecord(database, cached, this.revisions.get(id) ?? null);
        if (typeof result === 'string') return result;
        this.revisions.set(id, result.revision);
        return 'saved';
      } catch {
        return 'failed';
      }
    });
    this.writes.set(id, write);
    try {
      return await write;
    } finally {
      if (this.writes.get(id) === write) this.writes.delete(id);
    }
  }

  /** Дожидается очереди записи и удаляет рабочую копию после подтверждения транзакции. */
  async remove(id: string): Promise<CollectionRemovalResult> {
    const collection = this.collections.get(id);
    if (!collection) return 'removed';
    if (this.removals.has(id)) return 'failed';

    this.removals.add(id);
    try {
      await this.writes.get(id);
      if (this.database && collection.profile.source !== 'demo') {
        const result = await deleteCollectionRecord(this.database, id, this.revisions.get(id) ?? null);
        if (result !== 'removed') return result;
      }
      this.collections.delete(id);
      this.revisions.delete(id);
      return 'removed';
    } catch {
      return 'failed';
    } finally {
      this.removals.delete(id);
    }
  }

  listSummaries(): CollectionSummary[] {
    return Array.from(this.collections.values(), summarize);
  }

  /** Перечисляет коллекции, включая текущее несохранённое состояние после ошибки записи. */
  list(): Collection[] {
    return Array.from(this.collections.values(), collection => structuredClone(collection));
  }
}

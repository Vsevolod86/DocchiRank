import { SORTING_SETTINGS } from '../config/sorting';
import type { Collection } from '../entities/collection/model';
import { BACKUP_SCHEMA_VERSION } from './backup';
import type { BackupFile } from './backup';
import { comparisonHistorySize, packCollection, readCollectionBackup } from './collection-backup';

// Имя базы служит постоянным идентификатором сохранённых коллекций в браузере.
const DATABASE = 'tiersort';
const COLLECTIONS = 'collections';

// Числовые версии читаются из существующего кэша. Новые версии уникальны даже после повторного создания записи.
export type CollectionRevision = number | string;

/** Версия записи нужна для обнаружения параллельных изменений одной коллекции. */
export interface CollectionRecord extends BackupFile {
  revision: CollectionRevision;
}

type RecordChangeFailure = 'conflict' | 'failed';

/** Открывает базу и создаёт хранилище коллекций при первом запуске. */
export function openCollectionDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Другая вкладка блокирует открытие хранилища коллекций.'));
    };
    request.onupgradeneeded = () => {
      const transaction = request.transaction!;
      if (blocked) {
        transaction.abort();
        return;
      }
      request.result.createObjectStore(COLLECTIONS, { keyPath: 'collection.id' });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) database.close();
      else {
        database.onversionchange = () => database.close();
        resolve(database);
      }
    };
  });
}

/** Читает валидные записи и сворачивает слишком длинные журналы без изменения их ревизий. */
export function readCollectionRecords(database: IDBDatabase): Promise<{ collection: Collection; revision: CollectionRevision }[]> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(COLLECTIONS, 'readwrite');
    const store = transaction.objectStore(COLLECTIONS);
    const request = store.getAll();
    const records: { collection: Collection; revision: CollectionRevision }[] = [];
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve(records);
    request.onsuccess = () => {
      for (const value of request.result as CollectionRecord[]) {
        if (!validRevision(value?.revision)) continue;
        try {
          const collection = readCollectionBackup(value);
          if (collection.profile.source === 'demo') continue;
          records.push({ revision: value.revision, collection });
          if (comparisonHistorySize(value.collection) > SORTING_SETTINGS.historyLimit) {
            const update = store.put({ ...packCollection(collection), revision: value.revision } satisfies CollectionRecord);
            update.onerror = event => event.preventDefault();
          }
        } catch {
          // Ошибка одной записи не должна скрыть остальные коллекции.
        }
      }
    };
  });
}

/** Сохраняет снимок при совпадении версии и возвращает новую версию после записи. */
export function writeCollectionRecord(database: IDBDatabase, collection: Collection, expectedRevision: CollectionRevision):
  Promise<Pick<CollectionRecord, 'revision'> | RecordChangeFailure> {
  return changeCollectionRecord(database, collection.id, expectedRevision, store => {
    const revision = crypto.randomUUID();
    store.put({ ...packCollection(collection), revision } satisfies CollectionRecord);
    return { revision };
  });
}

/** Удаляет только ту версию сохранения, которую открыла вкладка. */
export function deleteCollectionRecord(database: IDBDatabase, id: string, expectedRevision: CollectionRevision):
  Promise<'removed' | RecordChangeFailure> {
  return changeCollectionRecord(database, id, expectedRevision, store => {
    store.delete(id);
    return 'removed' as const;
  });
}

/** Сверяет версию и возвращает результат изменения после завершения транзакции. */
function changeCollectionRecord<Result>(database: IDBDatabase, id: string, expectedRevision: CollectionRevision,
  change: (store: IDBObjectStore) => Result): Promise<Result | RecordChangeFailure> {
  return new Promise(resolve => {
    const transaction = database.transaction(COLLECTIONS, 'readwrite');
    const store = transaction.objectStore(COLLECTIONS);
    const request = store.get(id);
    let result: Result | RecordChangeFailure = 'failed';
    transaction.onabort = () => resolve('failed');
    transaction.oncomplete = () => resolve(result);
    request.onsuccess = () => {
      const previous = request.result as CollectionRecord | undefined;
      if (previous && (previous.schemaVersion !== BACKUP_SCHEMA_VERSION || !validRevision(previous.revision))) return;
      if ((previous?.revision ?? 0) !== expectedRevision) {
        result = 'conflict';
        return;
      }
      try {
        result = change(store);
      } catch {
        transaction.abort();
      }
    };
  });
}

/** Принимает уникальную версию записи и числовые версии из ранее созданных сохранений. */
function validRevision(value: unknown): value is CollectionRevision {
  return typeof value === 'string' ? /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    : typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

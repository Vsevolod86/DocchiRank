import { i18n } from '../shared/i18n/i18n';
import type { Collection } from '../entities/collection/model';
import { supportsSessionVersion } from '../entities/sorting/session';
import { BACKUP_SCHEMA_VERSION } from './backup';
import type { BackupFile } from './backup';
import { packCollection, readCollectionBackup } from './collection-backup';

// Имя базы служит постоянным идентификатором сохранённых коллекций в браузере.
const DATABASE = 'docchirank';
const COLLECTIONS = 'collections';

/** Уникальная ревизия записи, в том числе после удаления и повторного создания. */
export type CollectionRevision = string;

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
      reject(new Error(i18n.backup.storageBlocked));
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

/** Читает коллекции актуального формата из IndexedDB. */
export function readCollectionRecords(database: IDBDatabase): Promise<{ collection: Collection; revision: CollectionRevision }[]> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(COLLECTIONS);
    const request = transaction.objectStore(COLLECTIONS).getAll();
    const records: { collection: Collection; revision: CollectionRevision }[] = [];
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve(records);
    request.onsuccess = () => {
      for (const value of request.result as CollectionRecord[]) {
        if (!canOpenRecord(value)) continue;
        try {
          const collection = readCollectionBackup(value);
          if (collection.profile.source === 'demo') continue;
          records.push({ revision: value.revision, collection });
        } catch {
          // Ошибка одной записи не должна скрыть остальные коллекции.
        }
      }
    };
  });
}

/** Сохраняет снимок при совпадении версии и возвращает новую версию после записи. */
export function writeCollectionRecord(database: IDBDatabase, collection: Collection, expectedRevision: CollectionRevision | null):
  Promise<Pick<CollectionRecord, 'revision'> | RecordChangeFailure> {
  return changeCollectionRecord(database, collection.id, expectedRevision, store => {
    const revision = crypto.randomUUID();
    store.put({ ...packCollection(collection), revision } satisfies CollectionRecord);
    return { revision };
  });
}

/** Удаляет только ту версию сохранения, которую открыла вкладка. */
export function deleteCollectionRecord(database: IDBDatabase, id: string, expectedRevision: CollectionRevision | null):
  Promise<'removed' | RecordChangeFailure> {
  return changeCollectionRecord(database, id, expectedRevision, store => {
    store.delete(id);
    return 'removed' as const;
  });
}

/** Сверяет версию и возвращает результат изменения после завершения транзакции. */
function changeCollectionRecord<Result>(database: IDBDatabase, id: string, expectedRevision: CollectionRevision | null,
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
      if (previous && !canOpenRecord(previous)) return;
      if ((previous?.revision ?? null) !== expectedRevision) {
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

/** Даже при совпадении UUID не заменяем и не удаляем сессии неизвестной версии. */
function canOpenRecord(record: CollectionRecord): boolean {
  if (record?.schemaVersion !== BACKUP_SCHEMA_VERSION || !validRevision(record.revision) || !record.collection) return false;
  const { session, archivedSessions } = record.collection;
  return (session === null || supportsSessionVersion(session))
    && (archivedSessions === undefined || Array.isArray(archivedSessions) && archivedSessions.every(supportsSessionVersion));
}

/** Проверяет строковое представление UUID ревизии. */
function validRevision(value: unknown): value is CollectionRevision {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

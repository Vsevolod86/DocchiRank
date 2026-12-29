import { scaleFromCutoffs } from '../entities/rating/ratings';
import { describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { createCollection } from '../entities/collection/collection';
import type { Collection } from '../entities/collection/model';
import { PairwiseSorterEngine } from '../entities/sorting/engine';
import { storedSortingSession } from '../entities/sorting/session';
import type { Item } from '../entities/sorting/session';
import { BACKUP_SCHEMA_VERSION } from './backup';
import { BrowserCollectionStore, MemoryCollectionStore } from './collection-store';
import { parseCollectionBackup, serializeCollectionBackup } from './collection-backup';
import { deleteCollectionRecord, openCollectionDatabase, writeCollectionRecord } from './collection-database';

it('изолирует коллекции по ID и возвращает отдельные копии', () => {
  const collection = createCollection({
    media: 'anime',
    profile: { id: 'demo', nickname: 'Demo', url: null, source: 'demo' },
    works: [], entries: [],
  }, [], 'first');
  const store = new MemoryCollectionStore();
  store.set(collection);
  collection.name = 'Changed after saving';
  expect(store.get('first')!.name).not.toBe(collection.name);

  const loaded = store.get('first')!;
  loaded.name = 'Changed after reading';
  store.set({ ...collection, id: 'second' });
  expect(store.get('first')!.name).not.toBe(loaded.name);
  expect(store.get('second')!.name).toBe(collection.name);
  expect(store.get('missing')).toBeNull();
  const listed = store.list();
  listed[0]!.name = 'Changed list copy';
  expect(store.get('first')!.name).not.toBe(listed[0]!.name);
});

it.each(['memory', 'indexedDB'])('возвращает только скалярные сводки в порядке сохранений (%s)', async kind => {
  const store = kind === 'memory' ? new MemoryCollectionStore() : await BrowserCollectionStore.open(new IDBFactory());
  const first = collection('z');
  const demo = collection('a');
  demo.profile.source = 'demo';
  await store.set(first);
  await store.set(demo);
  first.selectedIds.pop();
  const pending = store.set(first);
  const summaries = store.listSummaries();
  expect(summaries).toEqual([
    { id: 'z', name: 'Profile', nickname: 'Profile', source: 'shikimori', media: 'anime', selectedCount: 3 },
    { id: 'a', name: 'Profile', nickname: 'Profile', source: 'demo', media: 'anime', selectedCount: 4 },
  ]);
  summaries[0]!.name = 'Изменено снаружи';
  expect(await pending).toBe('saved');
  expect(store.get('z')!.name).toBe('Profile');
  await store.remove('z');
  expect(store.listSummaries().map(item => item.id)).toEqual(['a']);
});

describe('постоянные коллекции и резервная копия', () => {
  it('восстанавливает независимые коллекции после перезагрузки и не записывает демонстрацию', async () => {
    const database = new IDBFactory();
    const store = await BrowserCollectionStore.open(database);
    const first = collection('first');
    expect(await store.set(first)).toBe('saved');
    first.name = 'Changed outside';
    expect(await store.set(collection('second'))).toBe('saved');
    const demo = collection('demo');
    demo.profile.source = 'demo';
    demo.works[0]!.coverUrl = 'data:image/svg+xml;base64,AAAA';
    expect(await store.set(demo)).toBe('saved');
    expect(store.get('demo')!.works[0]!.coverUrl).toContain('data:image');

    const restored = await BrowserCollectionStore.open(database);
    expect(restored.list().map(value => value.id)).toEqual(['first', 'second']);
    expect(restored.get('first')!.name).toBe('Profile');
    restored.get('first')!.selectedIds.pop();
    expect(restored.get('first')!.selectedIds).toEqual(['1', '2', '3', '4']);
    expect(restored.get('demo')).toBeNull();
  });

  it('при отказе записи сохраняет новое состояние в памяти и прежнюю постоянную копию целиком', async () => {
    const database = new IDBFactory();
    const store = await BrowserCollectionStore.open(database);
    expect(await store.set(collection('first'))).toBe('saved');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const changed = collection('first');
    changed.name = 'Unsaved changes';
    try {
      expect(await store.set(changed)).toBe('failed');
      expect(await store.set(collection('second'))).toBe('failed');
    } finally {
      put.mockRestore();
    }
    expect(store.get('first')!.name).toBe('Unsaved changes');
    expect(store.listSummaries().map(item => item.name)).toEqual(['Unsaved changes', 'Profile']);
    const restored = await BrowserCollectionStore.open(database);
    expect(restored.get('first')!.name).toBe('Profile');
    expect(restored.get('second')).toBeNull();
    expect(await store.set(changed)).toBe('saved');
  });

  it('открывает рабочую копию в памяти, если браузер запрещает доступ к indexedDB', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true, get() { throw new DOMException('Доступ запрещён', 'SecurityError'); },
    });
    try {
      const store = await BrowserCollectionStore.open();
      const value = collection('temporary');
      expect(await store.set(value)).toBe('failed');
      expect(store.get(value.id)?.selectedIds).toEqual(value.selectedIds);
    } finally {
      if (original) Object.defineProperty(globalThis, 'indexedDB', original);
      else Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  });

  it('загружает исправные записи по обе стороны от повреждённой и несовместимых', async () => {
    const factory = new IDBFactory();
    const database = await openCollectionDatabase(factory);
    const record = (id: string) => {
      const value = collection(id);
      const engine = new PairwiseSorterEngine({ known: [], pending: items() });
      engine.answer('left');
      setSession(value, engine);
      return { ...JSON.parse(serializeCollectionBackup(value)), revision: crypto.randomUUID() };
    };
    const broken = record('broken');
    broken.collection.session.history[0].leftId = 'missing';
    const future = record('future');
    future.schemaVersion++;
    const algorithm = record('algorithm');
    algorithm.collection.session.algorithmVersion++;
    const archive = record('archive');
    archive.collection.archivedSessions = [{ ...archive.collection.session, sessionId: 'old', schemaVersion: 999 }];
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collections', 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      const records = transaction.objectStore('collections');
      for (const item of [record('a'), broken, future, algorithm, archive, record('z')]) records.put(item);
    });

    const restored = await BrowserCollectionStore.open(factory);
    expect(restored.list().map(item => item.id)).toEqual(['a', 'z']);
    expect(await restored.set(restored.get('z')!)).toBe('saved');
    for (const item of [future, algorithm, archive]) {
      const id = item.collection.id;
      expect(await writeCollectionRecord(database, collection(id), item.revision), id).toBe('failed');
      expect(await deleteCollectionRecord(database, id, item.revision), id).toBe('failed');
      const saved = await new Promise<unknown>((resolve, reject) => {
        const request = database.transaction('collections').objectStore('collections').get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      expect(saved).toEqual(item);
    }
    database.close();
  });

  it('принимает текущие записи с UUID и пропускает записи со слишком длинным журналом или числовой ревизией', async () => {
    const factory = new IDBFactory();
    const database = await openCollectionDatabase(factory);
    const value = collection('long-history');
    for (const anime of value.works) anime.kind = null;
    const input = { known: [], pending: items() };
    const prior = new PairwiseSorterEngine(input);
    const active = new PairwiseSorterEngine(input);
    for (let step = 0; step < 12; step += 1) {
      expect(prior.answer('skip').ok).toBe(true);
      expect(active.answer('skip').ok).toBe(true);
    }
    value.archivedSessions = [prior.getState()];
    setSession(value, active);
    expect(await writeCollectionRecord(database, value, null)).toBe('failed');
    expect(() => serializeCollectionBackup(value)).toThrow('Журнал коллекции превышает допустимый предел.');
    const current = collection('current');
    expect(await (await BrowserCollectionStore.open(factory)).set(current)).toBe('saved');
    const numericRevision = { ...JSON.parse(serializeCollectionBackup(collection('old-revision'))), revision: 1 };

    const { session, archivedSessions, orderedIds: _orderedIds, ...metadata } = value;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collections', 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      const records = transaction.objectStore('collections');
      records.put(numericRevision);
      records.put({
        schemaVersion: BACKUP_SCHEMA_VERSION,
        revision: crypto.randomUUID(),
        collection: { ...metadata, session: storedSortingSession(session!), archivedSessions: archivedSessions.map(storedSortingSession) },
      });
    });

    const restored = await BrowserCollectionStore.open(factory);
    expect(restored.list().map(record => record.id)).toEqual([current.id]);
    database.close();
  });

  it('сохраняет одновременные записи разных коллекций и отклоняет устаревшую версию одной', async () => {
    const database = new IDBFactory();
    const firstTab = await BrowserCollectionStore.open(database);
    const secondTab = await BrowserCollectionStore.open(database);
    expect(await Promise.all([firstTab.set(collection('first')), secondTab.set(collection('second'))])).toEqual(['saved', 'saved']);

    const staleTab = await BrowserCollectionStore.open(database);
    const first = firstTab.get('first')!;
    const stale = staleTab.get('first')!;
    first.name = 'Latest';
    stale.name = 'Unsaved in second tab';
    expect(await Promise.all([firstTab.set(first), staleTab.set(stale)])).toEqual(['saved', 'conflict']);
    const restored = await BrowserCollectionStore.open(database);
    expect(restored.get('first')!.name).toBe('Latest');
    expect(restored.get('second')).not.toBeNull();
    expect(staleTab.get('first')!.name).toBe('Unsaved in second tab');
    expect(staleTab.listSummaries().find(item => item.id === first.id)?.name).toBe('Unsaved in second tab');
  });

  it('удаляет одну коллекцию после ожидающей записи и защищает заново созданную коллекцию от старой вкладки', async () => {
    const database = new IDBFactory();
    const store = await BrowserCollectionStore.open(database);
    await store.set(collection('first'));
    await store.set(collection('keep'));
    const stale = await BrowserCollectionStore.open(database);
    const changed = store.get('first')!;
    changed.name = 'Последняя версия';
    const writing = store.set(changed);
    const removing = store.remove('first');
    expect(await writing).toBe('saved');
    expect(await removing).toBe('removed');
    expect(store.get('first')).toBeNull();

    const reopened = await BrowserCollectionStore.open(database);
    expect(reopened.list().map(item => item.id)).toEqual(['keep']);
    expect(await reopened.set(changed)).toBe('saved');
    expect(await stale.remove('first')).toBe('conflict');
    expect(await stale.set(collection('first'))).toBe('conflict');
    expect((await BrowserCollectionStore.open(database)).get('first')?.name).toBe('Последняя версия');
  });

  it('сохраняет запись после отказа транзакции удаления и позволяет повторить удаление', async () => {
    const database = new IDBFactory();
    const store = await BrowserCollectionStore.open(database);
    await store.set(collection('first'));
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(() => {
      throw new DOMException('blocked', 'InvalidStateError');
    });
    expect(await store.remove('first')).toBe('failed');
    expect(store.get('first')).not.toBeNull();
    expect((await BrowserCollectionStore.open(database)).get('first')).not.toBeNull();
    expect(await store.remove('first')).toBe('removed');
    vi.restoreAllMocks();
  });

  it('изолирует вложенные данные очереди от изменений исходника и прочитанных копий', async () => {
    const database = new IDBFactory();
    const store = await BrowserCollectionStore.open(database);
    const original = collection('first');
    original.works[0]!.genres = [{ id: '1', name: 'Drama' }];
    const engine = new PairwiseSorterEngine({ known: [], pending: items() });
    engine.answer('left');
    setSession(original, engine);
    const expected = serializeCollectionBackup(original);
    const pending = store.set(original);
    for (const copy of [original, store.get(original.id)!, store.list()[0]!]) {
      copy.works[0]!.genres![0]!.name = 'Changed';
      copy.entries[0]!.originalScore = 1;
      copy.selectedIds.pop();
      copy.session!.history.pop();
    }
    expect(await pending).toBe('saved');
    expect(serializeCollectionBackup(store.get(original.id)!)).toBe(expected);
    const reopened = await BrowserCollectionStore.open(database);
    expect(serializeCollectionBackup(reopened.get(original.id)!)).toBe(expected);
  });

  it('сохраняет последовательные изменения одной вкладки в порядке вызовов', async () => {
    const database = new IDBFactory();
    const store = await BrowserCollectionStore.open(database);
    const first = collection('first');
    const pending = store.set(first);
    first.name = 'Latest';
    expect(await Promise.all([pending, store.set(first)])).toEqual(['saved', 'saved']);
    expect((await BrowserCollectionStore.open(database)).get('first')!.name).toBe('Latest');
  });

  it('экспортирует и продолжает сессию с прежней очередью после обновления оценок', () => {
    const pending = items();
    pending[1]!.userScore = 4;
    pending[0]!.franchise = 'initial-series';
    pending[0]!.tagIds = ['8', 'theme:40'];
    const engine = new PairwiseSorterEngine({ known: [], pending }, { sessionId: 'current-session', random: () => 0 });
    engine.answer('tie');
    const value = collection('first');
    setSession(value, engine);
    value.entries[0]!.originalScore = 2;
    value.works[0]!.coverUrl = 'data:image/png;base64,AAAA';
    value.works[0]!.completedCount = 0;
    value.works[0]!.releaseDate = '2008-03';
    value.works[0]!.franchise = 'example-series';
    value.works[0]!.themes = [{ id: '23', name: 'Школа' }];
    const backup = serializeCollectionBackup(value);
    const saved = JSON.parse(backup).collection;
    expect(saved.orderedIds).toBeUndefined();
    expect(saved.session.progress).toBeUndefined();
    expect(saved.session.algorithmVersion).toBe(7);
    expect(saved.session.input).toEqual({
      known: [], pending: ['1', '2', '3', '4'], queue: ['2', '3', '4', '1'],
      hints: { '1': [8.8, 'initial-series', ['8', 'theme:40']], '2': [4.8, null], '3': [8.8, null], '4': [8.8, null] },
    });
    const restored = parseCollectionBackup(backup);
    expect(restored.works[0]!.coverUrl).toBeNull();
    expect(restored.works[0]!.completedCount).toBe(0);
    expect(restored.works[0]!.releaseDate).toBe('2008-03');
    expect(restored.works[0]!.franchise).toBe('example-series');
    expect(restored.works[0]!.themes).toEqual([{ id: '23', name: 'Школа' }]);
    expect(restored.session).toEqual(engine.getState());
    expect(restored.entries[0]!.originalScore).toBe(2);

    const previous = JSON.parse(backup);
    previous.collection.session.algorithmVersion = 6;
    expect(() => parseCollectionBackup(JSON.stringify(previous))).toThrow('Неизвестная версия сессии.');

    const resumed = PairwiseSorterEngine.restore(restored.session);
    finish(engine);
    finish(resumed);
    expect(resumed.getState()).toEqual(engine.getState());
    setSession(value, engine);
    const next = new PairwiseSorterEngine({ known: [], pending: items() }, { sessionId: 'next-session' });
    const complete = parseCollectionBackup(serializeCollectionBackup(value));
    expect(complete.session).toEqual(engine.getState());
    value.archivedSessions = [value.session!];
    setSession(value, next);
    expect(parseCollectionBackup(serializeCollectionBackup(value)).archivedSessions).toEqual([complete.session]);
  });

  it('отклоняет несовместимые версии, повреждённую сессию и несогласованные ссылки до записи', async () => {
    const valid = collection('first');
    const engine = new PairwiseSorterEngine({ known: [], pending: items() });
    setSession(valid, engine);
    const backup = serializeCollectionBackup(valid);
    const unsupported = JSON.parse(backup);
    unsupported.schemaVersion = 2;
    expect(() => parseCollectionBackup(JSON.stringify(unsupported))).toThrow();
    const withoutMedia = JSON.parse(backup);
    delete withoutMedia.collection.media;
    expect(() => parseCollectionBackup(JSON.stringify(withoutMedia))).toThrow('Резервная копия содержит неверные данные списка.');
    const withoutRatingSet = JSON.parse(backup);
    delete withoutRatingSet.collection.ratingSetIds;
    expect(() => parseCollectionBackup(JSON.stringify(withoutRatingSet))).toThrow('Неверный набор для экспорта оценок.');
    const expanded = JSON.parse(backup);
    expanded.collection.session.progress = valid.session!.progress;
    expect(() => parseCollectionBackup(JSON.stringify(expanded))).toThrow(/Развёрнутый снимок/);
    delete expanded.collection.session.progress;
    expanded.collection.orderedIds = valid.orderedIds;
    expect(() => parseCollectionBackup(JSON.stringify(expanded))).toThrow(/из журнала/);
    const broken = JSON.parse(backup);
    broken.collection.session.input.queue[0] = '999';
    expect(() => parseCollectionBackup(JSON.stringify(broken))).toThrow();
    const missing = JSON.parse(backup);
    missing.collection.selectedIds.push('999');
    expect(() => parseCollectionBackup(JSON.stringify(missing))).toThrow();
    const unsafe = JSON.parse(backup);
    unsafe.collection.works[0].coverUrl = 'javascript:alert(1)';
    expect(() => parseCollectionBackup(JSON.stringify(unsafe))).toThrow();

    const database = new IDBFactory();
    const store = await BrowserCollectionStore.open(database);
    expect(await store.set(valid)).toBe('saved');
    const before = store.get(valid.id);
    valid.orderedIds.push('999');
    expect(await store.set(valid)).toBe('failed');
    expect((await BrowserCollectionStore.open(database)).get(valid.id)).toEqual(before);
  });

  it('сохраняет границы без перерасчёта, пока их опоры заново размещаются в сессии', () => {
    const value = collection('first');
    const engine = new PairwiseSorterEngine({ known: [], pending: items() }, { random: () => .99 });
    setSession(value, engine);
    value.ratings = scaleFromCutoffs([['1'], ['2'], ['3'], ['4']], { 10: 0, 9: 3, 8: 4, 7: 4, 6: 4, 5: 4, 4: 4, 3: 4, 2: 4 });
    expect(value.session!.progress.pendingIds).toContain('4');
    expect(parseCollectionBackup(serializeCollectionBackup(value)).ratings).toEqual(value.ratings);
    finish(engine);
    setSession(value, engine);
    expect(parseCollectionBackup(serializeCollectionBackup(value)).ratings).toEqual(value.ratings);
  });

  it('сохраняет шкалу с раздельными оценками бывшей группы и проверяет выбор интервалов', () => {
    const value = collection('first');
    const known = items();
    const engine = new PairwiseSorterEngine({ known: [[known[0]!, known[1]!], [known[2]!], [known[3]!]], pending: [] });
    setSession(value, engine);
    const singletons = value.orderedIds.map(id => [id]);
    value.ratings = scaleFromCutoffs(singletons, { 10: 0, 9: 2, 8: 2, 7: 4, 6: 4, 5: 4, 4: 4, 3: 4, 2: 4 });
    value.ratingTransition = { scores: { '1': 9, '2': 9, '4': 7 }, changedIds: ['3'] };
    const json = serializeCollectionBackup(value);
    expect(parseCollectionBackup(json).ratingTransition).toEqual(value.ratingTransition);
    const invalid = JSON.parse(json);
    invalid.collection.ratingTransition.scores['1'] = '9';
    expect(() => parseCollectionBackup(JSON.stringify(invalid))).toThrow();
    invalid.collection.ratingTransition.scores['1'] = 9;
    invalid.collection.ratingTransition.changedIds = ['999'];
    expect(() => parseCollectionBackup(JSON.stringify(invalid))).toThrow();
    delete value.ratingTransition;
    value.ratings = scaleFromCutoffs(singletons, { 10: 0, 9: 1, 8: 1, 7: 4, 6: 4, 5: 4, 4: 4, 3: 4, 2: 4 });
    expect(parseCollectionBackup(serializeCollectionBackup(value)).ratings).toEqual(value.ratings);
    value.ratings.boundaries[1] = { aboveId: '2', belowId: '1', scoreBelow: 8 };
    expect(() => serializeCollectionBackup(value)).toThrow();
  });
});

/** Фиксирует набор вместе со снимком сессии. */
function setSession(collection: Collection, engine: PairwiseSorterEngine): void {
  collection.session = engine.getState();
  collection.orderedIds = collection.session.progress.orderedIds;
  collection.comparisonSelection = { ids: [...collection.selectedIds], scenario: 'new' };
  collection.ratingSetIds = [...collection.selectedIds];
}

/** Создаёт полный список с проверяемыми HTTP-ссылками и датами импорта. */
function collection(id: string): Collection {
  return createCollection({
    media: 'anime',
    profile: { id: 'profile', nickname: 'Profile', url: 'https://shikimori.io/Profile', source: 'shikimori' },
    works: items().map(item => ({ id: item.id, name: item.title, russian: null, coverUrl: null, communityScore: item.communityScore, url: `https://shikimori.io/animes/${item.id}` })),
    entries: items().map(item => ({ id: `rate-${item.id}`, workId: item.id, status: 'completed', originalScore: 9, importedAt: '2026-11-19T00:00:00Z' })),
  }, ['1', '2', '3', '4'], id);
}

/** Создаёт одни и те же априорные оценки для выявления подмены исходных данных сессии. */
function items(): Item[] {
  return ['1', '2', '3', '4'].map(id => ({ id, title: `Anime ${id}`, userScore: 9, communityScore: 8 }));
}

/** Доводит сессию до согласованного порядка, не меняя уже подтверждённые ничьи. */
function finish(engine: PairwiseSorterEngine): void {
  let questions = 0;
  while (engine.getView().current) {
    if (++questions > 40) throw new Error('Сессия не завершается.');
    const { leftId, rightId } = engine.getView().current!;
    engine.answer(Number(leftId) < Number(rightId) ? 'left' : 'right');
  }
  expect(engine.getView().status).toBe('complete');
}

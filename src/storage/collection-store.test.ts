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
import { openCollectionDatabase, writeCollectionRecord } from './collection-database';

it('изолирует коллекции по ID и возвращает отдельные копии', () => {
  const collection = createCollection({
    profile: { id: 'demo', nickname: 'Demo', url: null, source: 'demo' },
    animes: [], entries: [],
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
    demo.animes[0]!.coverUrl = 'data:image/svg+xml;base64,AAAA';
    expect(await store.set(demo)).toBe('saved');
    expect(store.get('demo')!.animes[0]!.coverUrl).toContain('data:image');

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
    expect(store.list()).toHaveLength(2);
    const restored = await BrowserCollectionStore.open(database);
    expect(restored.get('first')!.name).toBe('Profile');
    expect(restored.get('second')).toBeNull();
    expect(await store.set(changed)).toBe('saved');
  });

  it('сворачивает прежний кэш до 20 действий суммарно для текущей и архивной сессий', async () => {
    const factory = new IDBFactory();
    const database = await openCollectionDatabase(factory);
    const value = collection('long-history');
    for (const anime of value.animes) anime.kind = null;
    const input = { known: [], pending: items() };
    const prior = new PairwiseSorterEngine(input);
    const active = new PairwiseSorterEngine(input);
    for (let step = 0; step < 12; step += 1) {
      expect(prior.answer('skip').ok).toBe(true);
      expect(active.answer('skip').ok).toBe(true);
    }
    value.archivedSessions = [prior.getState()];
    value.session = active.getState();
    value.orderedIds = value.session.progress.orderedIds;
    expect(await writeCollectionRecord(database, value, 0)).toBe('failed');
    const exported = parseCollectionBackup(serializeCollectionBackup(value));
    expect(exported.session?.history).toHaveLength(12);
    expect(exported.archivedSessions?.[0]?.history).toHaveLength(8);

    const { session, archivedSessions, orderedIds: _orderedIds, ...metadata } = value;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('collections', 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore('collections').put({
        schemaVersion: BACKUP_SCHEMA_VERSION,
        revision: 1,
        collection: { ...metadata, session: storedSortingSession(session), archivedSessions: archivedSessions.map(storedSortingSession) },
      });
    });

    const restored = (await BrowserCollectionStore.open(factory)).get(value.id)!;
    expect(restored.session).toEqual(value.session);
    expect(restored.archivedSessions?.[0]?.history).toHaveLength(8);
    expect(restored.archivedSessions?.[0]?.progress).toEqual(value.archivedSessions[0]!.progress);
    const saved = await new Promise<IDBRequest['result']>((resolve, reject) => {
      const request = database.transaction('collections').objectStore('collections').get(value.id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(saved.revision).toBe(1);
    expect(saved.collection.archivedSessions[0].history).toHaveLength(8);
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
    pending[0]!.genreIds = ['8'];
    const engine = new PairwiseSorterEngine({ known: [], pending }, { sessionId: 'current-session', random: () => 0 });
    engine.answer('tie');
    const value = collection('first');
    value.session = engine.getState();
    value.orderedIds = value.session.progress.orderedIds;
    value.entries[0]!.originalScore = 2;
    value.animes[0]!.coverUrl = 'data:image/png;base64,AAAA';
    value.animes[0]!.releaseDate = '2008-03';
    value.animes[0]!.franchise = 'example-series';
    const backup = serializeCollectionBackup(value);
    const saved = JSON.parse(backup).collection;
    expect(saved.orderedIds).toBeUndefined();
    expect(saved.session.progress).toBeUndefined();
    expect(saved.session.algorithmVersion).toBe(6);
    expect(saved.session.input).toEqual({
      known: [], pending: ['1', '2', '3', '4'], queue: ['2', '3', '4', '1'],
      hints: { '1': [8.8, 'initial-series', ['8']], '2': [4.8, null], '3': [8.8, null], '4': [8.8, null] },
    });
    const restored = parseCollectionBackup(backup);
    expect(restored.animes[0]!.coverUrl).toBeNull();
    expect(restored.animes[0]!.releaseDate).toBe('2008-03');
    expect(restored.animes[0]!.franchise).toBe('example-series');
    expect(restored.session).toEqual(engine.getState());
    expect(restored.entries[0]!.originalScore).toBe(2);

    const legacy = JSON.parse(backup);
    legacy.collection.session.algorithmVersion = 2;
    delete legacy.collection.session.input.hints;
    const migrated = parseCollectionBackup(JSON.stringify(legacy));
    expect(migrated.session).toMatchObject({
      algorithmVersion: 3, replayAfter: 1, input: { queue: ['2', '3', '4', '1'], hints: { '1': [8, 'example-series'] } },
      history: restored.session!.history,
    });

    const resumed = PairwiseSorterEngine.restore(restored.session);
    finish(engine);
    finish(resumed);
    expect(resumed.getState()).toEqual(engine.getState());
    value.session = engine.getState();
    value.orderedIds = value.session.progress.orderedIds;
    const next = new PairwiseSorterEngine({ known: [], pending: items() }, { sessionId: 'next-session' });
    const complete = parseCollectionBackup(serializeCollectionBackup(value));
    expect(complete.session).toEqual(engine.getState());
    value.archivedSessions = [value.session];
    value.session = next.getState();
    value.orderedIds = value.session.progress.orderedIds;
    expect(parseCollectionBackup(serializeCollectionBackup(value)).archivedSessions).toEqual([complete.session]);
  });

  it('отклоняет несовместимые версии, повреждённую сессию и несогласованные ссылки до записи', async () => {
    const valid = collection('first');
    const engine = new PairwiseSorterEngine({ known: [], pending: items() });
    valid.session = engine.getState();
    valid.orderedIds = valid.session.progress.orderedIds;
    const backup = serializeCollectionBackup(valid);
    const unsupported = JSON.parse(backup);
    unsupported.schemaVersion = 1;
    expect(() => parseCollectionBackup(JSON.stringify(unsupported))).toThrow();
    const expanded = JSON.parse(backup);
    expanded.collection.session.progress = valid.session.progress;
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
    unsafe.collection.animes[0].coverUrl = 'javascript:alert(1)';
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
    value.session = engine.getState();
    value.orderedIds = value.session.progress.orderedIds;
    value.ratings = { topScore: 9, boundaries: [{ aboveId: '2', belowId: '4', scoreBelow: 8 }] };
    expect(value.session.progress.pendingIds).toContain('4');
    expect(parseCollectionBackup(serializeCollectionBackup(value)).ratings).toEqual(value.ratings);
    finish(engine);
    value.session = engine.getState();
    value.orderedIds = value.session.progress.orderedIds;
    expect(parseCollectionBackup(serializeCollectionBackup(value)).ratings).toEqual(value.ratings);
  });

  it('сохраняет шкалу с раздельными оценками бывшей группы и проверяет выбор интервалов', () => {
    const value = collection('first');
    const known = items();
    const engine = new PairwiseSorterEngine({ known: [[known[0]!, known[1]!], [known[2]!], [known[3]!]], pending: [] });
    value.session = engine.getState();
    value.orderedIds = value.session.progress.orderedIds;
    value.ratings = { topScore: 9, boundaries: [{ aboveId: '2', belowId: '3', scoreBelow: 7 }] };
    value.ratingTransition = { scores: { '1': 9, '2': 9, '4': 7 }, changedIds: ['3'], choices: { '3': 9 } };
    const json = serializeCollectionBackup(value);
    expect(parseCollectionBackup(json).ratingTransition).toEqual(value.ratingTransition);
    const invalid = JSON.parse(json);
    invalid.collection.ratingTransition.choices['3'] = '9';
    expect(() => parseCollectionBackup(JSON.stringify(invalid))).toThrow();
    invalid.collection.ratingTransition.choices = { '999': 8 };
    expect(() => parseCollectionBackup(JSON.stringify(invalid))).toThrow();
    delete value.ratingTransition;
    value.ratings.boundaries[0] = { aboveId: '1', belowId: '2', scoreBelow: 7 };
    expect(parseCollectionBackup(serializeCollectionBackup(value)).ratings).toEqual(value.ratings);
    value.ratings.boundaries[0] = { aboveId: '2', belowId: '1', scoreBelow: 7 };
    expect(() => serializeCollectionBackup(value)).toThrow();
  });
});

/** Создаёт полный список с проверяемыми HTTP-ссылками и датами импорта. */
function collection(id: string): Collection {
  return createCollection({
    profile: { id: 'profile', nickname: 'Profile', url: 'https://shikimori.io/Profile', source: 'shikimori' },
    animes: items().map(item => ({ id: item.id, name: item.title, russian: null, coverUrl: null, communityScore: item.communityScore, url: `https://shikimori.io/animes/${item.id}` })),
    entries: items().map(item => ({ id: `rate-${item.id}`, animeId: item.id, status: 'completed', originalScore: 9, importedAt: '2026-11-19T00:00:00Z' })),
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

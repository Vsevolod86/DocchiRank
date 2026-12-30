import { expect, it, vi } from 'vitest';
import { createCollection } from '../../entities/collection/collection';
import { MemoryCollectionStore } from '../../storage/collection-store';
import { SelectionPersistence } from './selection-persistence';

function collection(id: string) {
  return createCollection({
    media: 'anime', works: [], entries: [],
    profile: { id, nickname: id, url: null, source: 'shikimori' },
  }, [], id);
}

it('исключает демо из продолжения даже при сохранённом указателе на него', async () => {
  const store = new MemoryCollectionStore();
  const demo = collection('demo');
  demo.profile.source = 'demo';
  await store.set(demo);
  const persistence = new SelectionPersistence(store, undefined, { collectionId: demo.id });
  expect(persistence.summary()).toEqual({ collections: [], selected: null });
  await store.set(collection('first'));
  expect(persistence.preferCollection(demo.id)).toBe(false);
  expect(persistence.summary().selected?.id).toBe('first');
  expect(persistence.resumeCollection()?.id).toBe('first');
});

it('не меняет указатель после запоздалой записи другой коллекции', async () => {
  const store = new MemoryCollectionStore();
  const selections = { get: () => null, set: vi.fn(() => true) };
  const persistence = new SelectionPersistence(store, selections, null);
  const first = collection('first');
  await store.set(first);
  let finish!: () => void;
  vi.spyOn(store, 'set').mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve('saved');
  }));
  const pending = persistence.save(first);
  await persistence.save(collection('second'));
  finish();
  await pending;
  expect(selections.set).toHaveBeenCalledOnce();
  expect(selections.set).toHaveBeenCalledWith({ collectionId: 'second' });
  expect(persistence.summary().selected?.id).toBe('second');
});

it('показывает ошибку только последней записи для соответствующего ID', async () => {
  const store = new MemoryCollectionStore();
  const persistence = new SelectionPersistence(store, undefined, null);
  const current = collection('current');
  let finish!: () => void;
  vi.spyOn(store, 'set').mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve('failed');
  })).mockResolvedValueOnce('conflict');
  const pending = persistence.save(current);
  const error = await persistence.save(current);
  expect(error).toContain('другой вкладке');
  finish();
  expect(await pending).toBeUndefined();
  expect(persistence.saveError(current.id)).toBe(error);
  expect(persistence.saveError('other')).toBeNull();
  await persistence.save(current);
  expect(persistence.saveError(current.id)).toBeNull();
});

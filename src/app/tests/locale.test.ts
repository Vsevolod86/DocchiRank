// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { applyLocale, browserLocale, restoreLocale } from '../locale';
import { Preferences } from '../../storage/preferences';
import { locale, setLocale } from '../../shared/i18n/i18n';
import { mergeImportedList } from '../../entities/collection/reimport';
import { topRatedTags } from '../../features/rating/result-view-data';
import { tagOptions, tagName } from '../../entities/work/tags';
import { cardLink } from '../../entities/work/work-card';
import { cover } from '../../entities/work/cover';
import { createCollection } from '../../entities/collection/collection';
import { parseCollectionBackup, serializeCollectionBackup } from '../../storage/collection-backup';
import { validWorkTag } from '../../storage/snapshot';
import { ImportError } from '../../integrations/shikimori/api-data';
import { LIST_FIXTURE } from './list-fixture';

afterEach(() => setLocale('ru'));

it('выбирает язык браузера и учитывает сохранённый выбор', () => {
  expect(browserLocale(['de', 'RU-ru', 'en-US'])).toBe('ru');
  expect(browserLocale(['en-GB', 'ru'])).toBe('en');
  expect(browserLocale(['ja'])).toBe('en');
  const fallback = browserLocale(navigator.languages);
  const manual = fallback === 'en' ? 'ru' : 'en';
  let saved = 'broken';
  const preferences = new Preferences({
    getItem: () => saved,
    setItem(key, value) {
      expect(key).toBe('docchirank.locale');
      saved = value;
    },
  });
  restoreLocale(document, preferences);
  expect(locale).toBe(fallback);
  applyLocale(document, manual, preferences);
  setLocale(fallback);
  restoreLocale(document, preferences);
  expect(locale).toBe(manual);
  expect(document.documentElement.lang).toBe(manual);
  const denied = new Preferences({
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  });
  restoreLocale(document, denied);
  expect(locale).toBe(fallback);
  applyLocale(document, manual, denied);
  restoreLocale(document, denied);
  expect(locale).toBe(manual);
});

it('читает оба формата тегов и сохраняет идентификаторы при переводе', () => {
  const collection = createCollection(LIST_FIXTURE, ['5114'], 'sample');
  const work = collection.works[0]!;
  work.genres = [{ id: '1', name: 'Drama', russian: 'Драма' }];
  work.themes = [{ id: '1', name: 'Школа' }];
  const saved = serializeCollectionBackup(collection);
  const restored = parseCollectionBackup(saved);
  const genre = restored.works[0]!.genres![0]!;
  const theme = restored.works[0]!.themes![0]!;
  expect(tagName(genre)).toBe('Драма');
  expect(tagName(theme)).toBe('Школа');
  setLocale('en');
  expect(tagName(genre)).toBe('Drama');
  expect(tagName(theme)).toBe('Школа');
  expect(serializeCollectionBackup(restored)).toBe(saved);
  expect(validWorkTag({ ...genre, russian: 1 })).toBe(false);
  expect(validWorkTag({ ...genre, russian: null })).toBe(true);
});

it('экранирует название один раз и переводит уже полученную ошибку', () => {
  const error = new ImportError('server', { key: 'server', params: { status: 503 } });
  expect(error.message).toContain('недоступен');
  const work = { ...LIST_FIXTURE.works[0]!, russian: '"<&>"', coverUrl: 'https://example.org/a' };
  const host = document.createElement('div');
  setLocale('en');
  host.innerHTML = cardLink(work) + cover(work);
  expect(host.querySelector('a')!.getAttribute('aria-label')).toBe('Shikimori page: "<&>"');
  expect(host.querySelector('img')!.alt).toBe('Cover: "<&>"');
  expect(error.message).toContain('unavailable (HTTP 503)');
});

it('предпочитает обновлённые названия тегов независимо от порядка пакетов', () => {
  const collection = createCollection(LIST_FIXTURE, [], 'ranking');
  const old = { id: '1', name: 'Драма' };
  const fresh = { ...old, name: 'Drama', russian: 'Драма' };
  collection.genreRanking = { sourceCollectionId: 'original', genre: old };
  collection.works[0]!.genres = [fresh];
  collection.works[1]!.genres = [old];
  collection.works[2]!.genres = [{ ...fresh, russian: null }];
  const merged = mergeImportedList(collection, collection);
  expect(merged.genreRanking!.genre).toEqual(fresh);
  expect(tagOptions(merged.works, 'genre').map(tagName)).toEqual(['Драма']);
  setLocale('en');
  const works = merged.works.reverse();
  expect(tagOptions(works, 'genre')).toEqual([{ ...fresh, count: 3 }]);
  expect(
    topRatedTags(
      works.map((work) => ({ work, before: 7, after: 8, delta: 1 })),
      'genre',
    )[0]?.name,
  ).toBe('Drama');
});

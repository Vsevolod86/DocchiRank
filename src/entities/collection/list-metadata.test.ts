import { expect, it } from 'vitest';
import { mergeListMetadata } from './list-metadata';
import { parseShikimoriExport } from '../../integrations/shikimori/list-json';

it('дополняет поля по ID без изменения названий, статусов и личных оценок из файла', () => {
  const source = parseShikimoriExport(JSON.stringify([
    { target_id: 1, target_type: 'Anime', target_title: 'From file', target_title_ru: 'Из файла', score: 4, status: 'dropped' },
    { target_id: 2, target_type: 'Anime', target_title: 'Second', score: 0, status: 'planned' },
    { target_id: 3, target_type: 'Anime', target_title: 'Missing', score: 7, status: 'completed' },
  ]), 'list.json');
  const before = structuredClone(source);
  const details = [2, 1].map(id => ({
    id: String(id), name: 'From API', russian: 'Название API', coverUrl: 'https://example.com/cover.jpg',
    communityScore: 8.56, completedCount: 42, releaseDate: '2003', themes: [{ id: '40', name: 'Психологическое' }], url: `https://shikimori.io/animes/${id}-canonical`,
  }));
  const result = mergeListMetadata(source, details);
  expect(result.entries).toEqual(source.entries);
  expect(result.profile).toEqual(source.profile);
  expect(result.works[0]).toMatchObject({ name: 'From file', russian: 'Из файла', communityScore: 8.56, coverUrl: details[1]!.coverUrl, url: details[1]!.url });
  expect(result.works[1]).toMatchObject({ name: 'Second', russian: 'Название API', communityScore: 8.56, completedCount: 42, releaseDate: '2003' });
  expect(result.works[0]!.themes).toEqual(details[1]!.themes);
  result.works[0]!.themes![0]!.name = 'Изменённая тема';
  expect(details[1]!.themes[0]!.name).toBe('Психологическое');
  expect(result.works[2]).toEqual(source.works[2]);
  expect(source).toEqual(before);
  result.entries[0]!.originalScore = 9;
  expect(source.entries[0]!.originalScore).toBe(4);
});

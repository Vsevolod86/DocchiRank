// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { SCREEN_DEFAULTS } from '../../config/interface';
import type { ListEntry } from '../../entities/work/list-entry';
import type { Work } from '../../entities/work/model';
import { isWorkDisplayField, scoreLabel, statusText, titleById } from '../../entities/work/presentation';
import { createWorkIndex } from '../../entities/work/work-index';
import { resultTableCells } from '../result/result-table-cells';
import { selectionCard } from '../selection/selection-view';

const work: Work = { id: '1', name: 'Title', russian: 'Перевод', coverUrl: null, communityScore: null, url: '' };
const entry: ListEntry = { id: '2', workId: '1', status: 'completed', originalScore: null, importedAt: '' };

it.each([
  { russian: 'Перевод', russianTitle: true, originalTitle: true, expected: ['Перевод', 'Title'] },
  { russian: 'Title', russianTitle: true, originalTitle: true, expected: ['Title'] },
  { russian: null, russianTitle: true, originalTitle: true, expected: ['Title'] },
  { russian: null, russianTitle: true, originalTitle: false, expected: ['Title'] },
  { russian: 'Перевод', russianTitle: false, originalTitle: true, expected: ['Title'] },
  { russian: 'Перевод', russianTitle: false, originalTitle: false, expected: [] },
])('карточка и результат выводят $expected при RU=$russianTitle и оригинале=$originalTitle, перевод $russian',
  ({ russian, russianTitle, originalTitle, expected }) => {
    const item = { ...work, russian };
    const fields = { ...SCREEN_DEFAULTS.displayFields, russianTitle, originalTitle, status: true };
    const card = document.createElement('div');
    card.innerHTML = selectionCard(item, entry, { fields, selected: true, disabled: false, media: 'manga' });
    const row = document.createElement('tr');
    row.innerHTML = resultTableCells(item, entry, fields, 'manga');
    for (const host of [card, row]) {
      const titles = host.querySelectorAll('[data-card-field="russianTitle"], [data-card-field="originalTitle"]');
      expect(Array.from(titles, node => node.textContent)).toEqual(expected);
      expect(host.querySelector('[data-card-field="status"]')!.textContent).toBe('Прочитано');
      expect(host.querySelector('.cover-placeholder')!.getAttribute('aria-label')).toBe('Нет обложки');
    }
  });

it('различает каталог, отсутствие оценки и неизвестное поле из DOM', () => {
  expect(statusText('anime', 'watching')).toBe('Смотрю');
  expect(statusText('manga', 'watching')).toBe('Читаю');
  expect(scoreLabel(null)).toBe('Без оценки');
  expect(scoreLabel(10)).toBe('10 / 10');
  expect(isWorkDisplayField('userScore')).toBe(true);
  expect(isWorkDisplayField('mobileResultUserScore')).toBe(false);
  expect(isWorkDisplayField('constructor')).toBe(false);
});

it('использует актуальные данные после замены метаданных, смены каталога и возврата к рейтингу с тем же ID', () => {
  const anime = { works: [work], entries: [entry] };
  const manga = { works: [{ ...work, russian: 'Манга' }], entries: [{ ...entry, originalScore: 7 as const }] };
  const first = createWorkIndex(anime);
  anime.works[0] = { ...work, russian: 'Новое название' };
  const other = createWorkIndex(manga);
  const reopened = createWorkIndex(anime);
  expect(titleById(first.worksById, '1')).toBe('Перевод');
  expect(titleById(other.worksById, '1')).toBe('Манга');
  expect(other.entriesByWorkId.get('1')!.originalScore).toBe(7);
  expect(titleById(reopened.worksById, '1')).toBe('Новое название');
  expect(reopened.entriesByWorkId.get('1')!.originalScore).toBeNull();
  expect(titleById(reopened.worksById, '9')).toBe('Тайтл #9');
});

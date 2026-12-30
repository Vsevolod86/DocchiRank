// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { LIST_KINDS, type Work } from '../../entities/work/model';
import type { Popularity } from '../../entities/classification/popularity';
import type { WorkFilterGroup } from '../../entities/classification/filters';
import { createDisplayFilters, visibleEntries } from '../../features/selection/filters';
import { filterCollageTitles } from '../../features/share/collage-selection';
import { bindCollageFilters, collageFilters, readCollageFilters, updateCollageFilters } from '../share/collage-filters';

const tag = (id: string) => ({ id, name: id });
const metadata = [
  { id: '1', kind: 'tv', releaseDate: '1999', genres: [tag('A')], themes: [tag('X')] },
  { id: '2', kind: 'movie', releaseDate: '2000', genres: [tag('B')], themes: [tag('X'), tag('Y')] },
  { id: '3', kind: 'tv', releaseDate: '2022', genres: [tag('A'), tag('B')], themes: [tag('Y')] },
  { id: '4' },
] satisfies (Pick<Work, 'id' | 'kind' | 'releaseDate' | 'genres' | 'themes'>)[];
const works: Work[] = metadata.map(item => ({
  ...item, name: item.id, russian: null, communityScore: null, coverUrl: null, url: '',
}));
const popularity = new Map<string, Popularity>([
  ['1', { group: 'niche', index: 0 }], ['2', { group: 'medium', index: 50 }], ['3', { group: 'popular', index: 100 }],
]);

type Choices = Partial<Record<WorkFilterGroup, string[]>>;

function compare(choices: Choices, expected: string, items = works, coverage = popularity) {
  const entries = items.map(({ id }) => ({ id, workId: id, status: null, originalScore: null, importedAt: '' }));
  const filters = createDisplayFilters();
  const ranked = items.map((item, place) => ({
    ...item, kind: item.kind ?? ('unknown' as const), year: Number(item.releaseDate),
    place, franchise: null, ratings: null, popularity: coverage.get(item.id)?.group, popularityIndex: coverage.get(item.id)?.index,
  }));
  const form = document.createElement('form');
  form.innerHTML = collageFilters(ranked, 'anime', false);
  for (const [group, values] of Object.entries(choices)) {
    const flags: Record<string, boolean> = filters[group as keyof Choices];
    for (const value of values) {
      flags[value] = true;
      form.querySelector<HTMLInputElement>(`[name="collage-${group}"][value="${value}"]`)!.checked = true;
    }
  }
  const visible = visibleEntries({ media: 'anime', entries, works: items, selectedIds: [] }, filters, coverage);
  const result = filterCollageTitles(readCollageFilters(new FormData(form)), ranked);
  updateCollageFilters(form, result);
  expect(visible.map(item => item.workId)).toEqual([...expected]);
  expect(result.filtered.map(item => item.id)).toEqual([...expected]);
  return form;
}

const cases: [Choices, string][] = [
  [{}, '1234'],
  [{ kind: ['tv'] }, '13'],
  [{ kind: ['unknown'] }, '4'],
  [{ kind: [...LIST_KINDS.anime, 'unknown'] }, '1234'],
  [{ era: ['ancient'] }, '1'],
  [{ era: ['old', 'recent'] }, '23'],
  [{ era: ['recent', 'ancient', 'old'] }, '1234'],
  [{ popularity: ['medium'] }, '2'],
  [{ popularity: ['niche', 'medium', 'popular'] }, '123'],
  [{ genre: ['A'] }, '13'],
  [{ genre: ['A', 'B'] }, '123'],
  [{ theme: ['X'] }, '12'],
  [{ theme: ['X', 'Y'] }, '123'],
  [{ genre: ['A', 'B'], theme: ['Y'], kind: ['tv'], era: ['recent'], popularity: ['popular'] }, '3'],
];
it.each(cases)('набор и коллаж при %j оставляют тайтлы %s', (choices, expected) => { compare(choices, expected); });

it('не ограничивает выборку без метаданных и не предлагает отсутствующие варианты коллажа', () => {
  const form = compare({}, '4', works.slice(3), new Map());
  expect(form.querySelectorAll('.collage-filters input')).toHaveLength(LIST_KINDS.anime.length + 1);
});

afterEach(() => document.body.replaceChildren());

it('возвращает неизвестные даты, переключает всю группу и сбрасывает только фильтры', () => {
  const form = compare({ era: ['old'] }, '2');
  document.body.append(form);
  const heading = document.createElement('input');
  heading.value = 'Мой топ';
  form.append(heading);
  bindCollageFilters(form, () => {});
  const all = form.querySelector<HTMLInputElement>('[data-all-eras]')!;
  expect(all.checked).toBe(false);
  all.click();
  expect(readCollageFilters(new FormData(form)).era).toEqual([]);
  const toggle = form.querySelector<HTMLButtonElement>('.collage-genre button')!;
  toggle.click();
  expect(readCollageFilters(new FormData(form)).genre).toEqual(new Set(['A', 'B']));
  toggle.click();
  expect(readCollageFilters(new FormData(form)).genre.size).toBe(0);
  toggle.click();
  form.querySelector<HTMLButtonElement>('[data-reset-collage-filters]')!.click();
  expect(readCollageFilters(new FormData(form)).genre.size).toBe(0);
  expect(heading.value).toBe('Мой топ');
});

it('считает охват коллажа после остальных условий, до фильтра популярности', () => {
  const form = compare({ genre: ['A'], popularity: ['niche'] }, '1');
  expect(Array.from(form.querySelectorAll('.collage-count'), node => node.textContent)).toEqual(['1', '0', '1']);
});

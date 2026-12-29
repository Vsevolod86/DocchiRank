import { describe, expect, it } from 'vitest';
import { beginComparison, canStartComparison, updateComparisonSelection } from './comparison';
import { createCollection } from './collection';
import type { Collection } from './model';
import { PairwiseSorterEngine } from '../sorting/engine';
import { ratingAssignments, scaleFromCutoffs } from '../rating/ratings';

describe('сценарии коллекции', () => {
  it('начинает новое сравнение с отмеченными тайтлами и сохраняет прошлые циклы в архиве', () => {
    const original = collection();
    const prior = new PairwiseSorterEngine({ known: [[item('1'), item('2')], [item('3')]], pending: [] });
    original.session = prior.getState();
    const older = new PairwiseSorterEngine({ known: [[item('4')]], pending: [] }).getState();
    original.archivedSessions = [older];
    original.orderedIds = ['1', '2', '3'];
    original.comparisonSelection = { ids: ['1', '2', '3'], scenario: 'new' };
    original.ratingSetIds = ['1', '2', '3'];
    original.selectedIds = ['1', '4'];
    original.works[0]!.genres = [{ id: '8', name: 'Драма' }];
    original.works[0]!.themes = [{ id: '23', name: 'Школа' }];
    const before = structuredClone(original);
    const next = beginComparison(original, 'new');
    expect(original).toEqual(before);
    expect(next.session!.input).toMatchObject({ known: [], pending: ['1', '4'] });
    expect(next.ratingSetIds).toEqual(['1', '4']);
    expect(next.session!.input.hints['1']?.[2]).toEqual(['8', 'theme:23']);
    expect(next.archivedSessions).toEqual([older, prior.getState()]);
    next.archivedSessions![0]!.input.known[0]![0] = 'changed';
    expect(original.archivedSessions[0]!.input.known[0]![0]).toBe('4');
  });

  it('пересматривает отдельного члена класса без изменения порядка остальных и без назначения оценок', () => {
    const original = collection();
    original.session = new PairwiseSorterEngine({ known: [[item('1'), item('2')], [item('3')], [item('4')]], pending: [] }).getState();
    original.orderedIds = ['1', '2', '3', '4'];
    const next = beginComparison(original, 'review', ['2']);
    expect(next.session!.input.known).toEqual([['1'], ['3'], ['4']]);
    expect(next.session!.input.pending).toEqual(['2']);
    expect(next.session!.progress.current).toEqual({ leftId: '2', rightId: '3' });
    expect(next.ratings).toEqual(original.ratings);
    expect(original.orderedIds).toEqual(['1', '2', '3', '4']);
  });

  it.each(['new', 'tag'] as const)('для сценария %s требует пару при запуске и продолжении', scenario => {
    const original = collection();
    if (scenario === 'tag') {
      const genre = { id: '8', name: 'Драма' };
      original.works[0]!.genres = [genre];
      original.works[1]!.genres = [genre];
      original.genreRanking = { sourceCollectionId: 'general', genre };
    }

    original.selectedIds = ['1'];
    expect(canStartComparison(original, scenario)).toBe(false);
    expect(() => beginComparison(original, 'new')).toThrow('Отметь хотя бы 2 тайтла.');

    original.selectedIds = ['1', '2'];
    expect(canStartComparison(original, scenario)).toBe(true);
    const started = beginComparison(original, 'new');
    expect(started.session!.progress.current).not.toBeNull();
    expect(canStartComparison(started, 'resume')).toBe(true);

    started.selectedIds = ['1'];
    expect(canStartComparison(started, 'resume')).toBe(false);
    expect(() => updateComparisonSelection(started)).toThrow('Отметь хотя бы 2 тайтла.');
  });

  it('сохраняет оценки и последний применённый набор при пересмотре одного места', () => {
    const original = collection();
    original.session = new PairwiseSorterEngine({ known: [[item('1')], [item('2')], [item('3')]], pending: [] }).getState();
    original.orderedIds = ['1', '2', '3'];
    original.ratingSetIds = ['2', '3'];
    original.ratings = scaleFromCutoffs([['1'], ['2'], ['3']], { 10: 0, 9: 2, 8: 2, 7: 3, 6: 3, 5: 3, 4: 3, 3: 3, 2: 3 });
    const expected = ratingAssignments([['1'], ['2'], ['3']], original.ratings);
    const reviewing = beginComparison(original, 'review', ['2']);
    expect(reviewing.ratingTransition).toEqual({ scores: expected, changedIds: ['2'] });
    expect(reviewing.ratings).toEqual(original.ratings);
    expect(reviewing.ratingSetIds).toEqual(['2', '3']);
    expect(() => beginComparison(reviewing, 'review', ['1', '3'])).toThrow('один тайтл');
  });

  it('после пересмотра места исключает снятые отметки из стартовой базы и сохраняет ответы', () => {
    const original = collection();
    original.session = new PairwiseSorterEngine({ known: [[item('1')], [item('2')], [item('3')]], pending: [] }).getState();
    original.orderedIds = ['1', '2', '3'];
    original.selectedIds = ['1', '2', '3'];
    const reviewing = beginComparison(original, 'review', ['2']);
    const review = PairwiseSorterEngine.restore(reviewing.session);
    expect(review.getView().current?.rightId).toBe('3');
    expect(review.answer('left').ok).toBe(true);
    reviewing.session = review.getState();
    reviewing.orderedIds = reviewing.session.progress.orderedIds;
    reviewing.selectedIds = ['2', '3', '4'];

    const updated = updateComparisonSelection(reviewing);
    expect(updated.session!.input.known).toEqual([['3']]);
    expect(updated.session!.input.pending).toEqual(['2', '4']);
    expect(updated.ratingSetIds).toEqual(['2', '3', '4']);
    expect(PairwiseSorterEngine.restore(updated.session).getView().activeAnswers).toContainEqual(expect.objectContaining({
      type: 'reuse', leftId: '2', rightId: '3', answer: 'left',
    }));
  });

  it('обновляет набор для экспорта только при применении новых отметок', () => {
    const original = collection();
    original.selectedIds = ['1', '2', '3'];
    const comparing = beginComparison(original, 'new');
    comparing.selectedIds = ['1', '3', '4'];
    expect(comparing.ratingSetIds).toEqual(['1', '2', '3']);
    expect(updateComparisonSelection(comparing).ratingSetIds).toEqual(['1', '3', '4']);
  });
});

/** Создаёт небольшой исходный список без порядка и интервальных оценок. */
function collection(): Collection {
  return createCollection({
    media: 'anime',
    profile: { id: '42', nickname: 'User', source: 'shikimori', url: null },
    works: ['1', '2', '3', '4'].map(id => ({ id, name: id, russian: null, coverUrl: null, communityScore: 8, url: `https://shikimori.io/animes/${id}` })),
    entries: ['1', '2', '3', '4'].map(id => ({ id, workId: id, status: 'completed', originalScore: 8, importedAt: '2026-11-19T00:00:00Z' })),
  }, ['1', '2', '3', '4'], 'collection');
}

/** Представляет подтверждённый элемент K независимо от текущих полей коллекции. */
function item(id: string): { id: string; title: string; userScore: number; communityScore: number } {
  return { id, title: id, userScore: 8, communityScore: 8 };
}

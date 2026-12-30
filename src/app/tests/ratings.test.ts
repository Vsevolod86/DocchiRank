// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RESULT_RATING_DRAG } from '../../config/interface';
import {
  fixedRatingCutoffs,
  presetRatingCutoffs,
  ratingAssignments,
  scaleFromCutoffs,
} from '../../entities/rating/ratings';
import { PairwiseSorterEngine } from '../../entities/sorting/engine';
import { parseCollectionBackup, serializeCollectionBackup } from '../../storage/collection-backup';
import { RatingApp } from './rating-app';
let app: RatingApp;
beforeEach(async ({ onTestFinished }) => {
  app = new RatingApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('границы оценок результата', () => {
  it('записывает стартовые оценки и изменение по одному разу, сохраняя таблицу при сворачивании', async () => {
    await app.persisted;
    expect(app.store.set).toHaveBeenCalledTimes(1);
    const table = app.root.querySelector('[data-ordered-result]');
    expect(table).not.toBeNull();
    app.button('[data-panel-group="history"]').click();
    app.button('[data-panel-group="statistics"]').click();
    expect(app.root.querySelector('[data-ordered-result]')).toBe(table);
    expect(app.store.set).toHaveBeenCalledTimes(1);
    app.change('rating-method', 'uniform');
    expect(app.store.set).toHaveBeenCalledTimes(2);
  });
  it('переводит дробные значения без изменения центра распределения', () => {
    const language = app.root.querySelector<HTMLSelectElement>('[data-locale]')!;
    const center = () => app.root.querySelector<HTMLSelectElement>('[name="rating-center"]')!;
    app.change('rating-center', '5.5');
    expect(center().selectedOptions[0]!.textContent).toBe('5,5');
    language.value = 'en';
    language.dispatchEvent(new Event('change', { bubbles: true }));
    expect(center().selectedOptions[0]!.textContent).toBe('5.5');
    expect(center().value).toBe('5.5');
    language.value = 'ru';
    language.dispatchEvent(new Event('change', { bubbles: true }));
    expect(center().value).toBe('5.5');
  });
  it('начинает с колокола вокруг 6 и сохраняет ручные оценки при повторном открытии', async () => {
    const original = app.store.get('ratings')!;
    expect(Object.keys(app.grades())).toHaveLength(4);
    expect(app.root.querySelector('#mobile-distribution-dialog [name="rating-method"]')).toBeNull();
    expect(app.root.querySelector('.filter-panel .rating-editor')).not.toBeNull();
    expect(app.root.querySelector('[name="rating-position-range"], .rating-gap')).toBeNull();
    const method = app.root.querySelector<HTMLSelectElement>('[name="rating-method"]')!;
    expect(Array.from(method.options, (option) => option.value)).toEqual(['manual', 'uniform', 'bell']);
    expect(method.value).toBe('bell');
    expect(app.root.querySelector<HTMLSelectElement>('[name="rating-center"]')!.value).toBe('6');
    const writes = vi.mocked(app.store.set).mock.calls.length;
    expect(writes).toBe(1);
    app.button('[data-panel-group="distribution"]').click();
    app.button('[data-panel-group="distribution"]').click();
    expect(vi.mocked(app.store.set).mock.calls).toHaveLength(writes);
    expect(Array.from(app.root.querySelectorAll('.filter-panel h2'), (item) => item.textContent!.trim())).toEqual([
      'Распределение оценок',
      'Статистика',
      'Настройки',
      'История сравнений',
    ]);
    expect(app.root.querySelector<HTMLElement>('#panel-display-options')!.hidden).toBe(true);
    expect(app.root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(true);
    expect(app.root.querySelector('.result-table thead')!.querySelectorAll('th')).toHaveLength(7);
    expect(app.root.querySelector('.result-table select')).toBeNull();
    expect(app.root.querySelectorAll('.result-score-badge')).toHaveLength(4);
    expect(app.root.querySelectorAll('.result-review-button.primary')).toHaveLength(4);

    app.change('rating-method', 'bell');
    app.change('rating-center', '10');
    app.moveBoundary(8, 1);
    expect(app.root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe('manual');
    app.moveBoundary(7, 3);
    app.moveBoundary(9, 0);
    expect(app.grades()).toEqual({ [app.ids[0]!]: 9, [app.ids[1]!]: 8, [app.ids[2]!]: 8, [app.ids[3]!]: 7 });
    expect(
      Array.from(app.root.querySelectorAll('[data-result-score]'), (item) => item.getAttribute('data-result-score')),
    ).toEqual(['10', '9', '8', '7', '6', '5', '4', '3', '2', '1']);
    expect(app.root.querySelectorAll('[data-result-body="8"] tr')).toHaveLength(2);
    expect(app.button('[data-result-fold="8"]').textContent).toContain('Отлично');
    app.button('[data-result-fold="8"]').click();
    app.moveBoundary(6, 3);
    expect(app.button('[data-result-fold="8"]').getAttribute('aria-expanded')).toBe('false');
    expect(app.root.querySelectorAll('[data-result-body="8"][hidden]')).toHaveLength(2);
    app.moveBoundary(6, 4);
    expect(
      Array.from(app.root.querySelectorAll('[data-ordered-id]'), (row) => row.getAttribute('data-ordered-id')),
    ).toEqual(app.ids);
    expect(app.store.get('ratings')!.session).toEqual(original.session);
    expect(app.store.get('ratings')!.entries).toEqual(original.entries);
    const backup = parseCollectionBackup(serializeCollectionBackup(app.store.get('ratings')!));
    expect(backup.ratings).toEqual(app.store.get('ratings')!.ratings);
    await app.startApp();
    expect(vi.mocked(app.store.set)).not.toHaveBeenCalled();
    expect(app.root.querySelectorAll('.result-rank-group tr')).toHaveLength(4);
    expect(app.grades()[app.ids[3]!]).toBe(7);
  });

  it('сворачивает распределение, сохраняя способ и оценки при переходах между вкладками', () => {
    app.change('rating-method', 'uniform');
    const before = app.store.get('ratings')!.ratings;
    app.button('[data-panel-group="distribution"]').click();
    expect(app.root.querySelector<HTMLElement>('#panel-distribution-options')!.hidden).toBe(true);
    app.button('[data-screen="selection"]').click();
    app.button('[data-screen="result"]').click();
    expect(app.root.querySelector<HTMLElement>('#panel-distribution-options')!.hidden).toBe(true);
    expect(app.store.get('ratings')!.ratings).toEqual(before);
    app.button('[data-panel-group="distribution"]').click();
    expect(app.root.querySelector<HTMLElement>('#panel-distribution-options')!.hidden).toBe(false);
    expect(app.root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe('uniform');
  });

  it('без прежних опор назначает колокол с центром 6 без предупреждения', async () => {
    app.rateAll(3);
    await app.persisted;
    const collection = app.store.get('ratings')!;
    collection.ratingTransition = { scores: app.grades(), changedIds: [...app.ids] };
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    await app.persisted;

    const singletonGroups = app.ids.map((id) => [id]);
    const expected = scaleFromCutoffs(singletonGroups, presetRatingCutoffs(singletonGroups, 'bell', 6));
    expect(app.store.get('ratings')!.ratings).toEqual(expected);
    expect(app.store.get('ratings')!.orderedIds).toEqual(app.ids);
    expect(app.store.get('ratings')!.ratingTransition).toBeUndefined();
    expect(app.root.querySelector('.rating-reevaluation-dialog')).toBeNull();
    expect(app.root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe('bell');
    expect(app.root.querySelector<HTMLSelectElement>('[name="rating-center"]')!.value).toBe('6');
    expect(app.button('[data-action="export-shikimori-json"]').disabled).toBe(false);
  });

  it('после Escape позволяет вернуться к пересчёту только конфликтующих оценок', async () => {
    app.prepareRatingDrag();
    await app.persisted;
    const collection = app.store.get('ratings')!;
    const originalGrades = app.grades();
    const [first, second, third, last] = app.ids as [string, string, string, string];
    const newOrder = [first, third, second, last];
    app.setOrder(
      collection,
      newOrder.map((id) => [id]),
    );
    collection.ratingTransition = { scores: originalGrades, changedIds: [] };
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();

    const dialog = app.root.querySelector<HTMLDialogElement>('.rating-reevaluation-dialog')!;
    expect(dialog.open).toBe(true);
    const titles = [third, second].map((id) => collection.works.find((work) => work.id === id)!.russian);
    expect([...dialog.querySelectorAll('li')].map((item) => item.textContent)).toEqual(titles);
    expect(dialog.querySelectorAll('[data-action="reevaluate-ratings"]')).toHaveLength(1);
    const beforeClose = app.store.get('ratings');
    // В happy-dom имитируем стандартное закрытие по Escape после события cancel.
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    expect(dialog.open).toBe(false);
    const reopen = app.button('[data-action="open-rating-reevaluation"]');
    expect(reopen).not.toBeNull();
    await vi.waitFor(() => expect(document.activeElement === reopen).toBe(true));
    expect(reopen.getAttribute('aria-controls')).toBe(dialog.id);
    app.button('[data-panel-group="settings"]').click();
    expect(app.root.querySelector('.rating-reevaluation-dialog[open]')).toBeNull();
    expect(app.root.querySelector('[name="rating-method"]')).toBeNull();
    expect(app.button('.nav-step[data-screen="share"]').disabled).toBe(true);
    expect(app.store.get('ratings')).toEqual(beforeClose);
    expect(app.store.set).not.toHaveBeenCalled();
    app.button('[data-action="open-rating-reevaluation"]').click();
    expect(dialog.open).toBe(true);
    expect([...dialog.querySelectorAll('li')].map((item) => item.textContent)).toEqual(titles);
    app.button('[data-close-reevaluation]').click();
    await vi.waitFor(() => expect(document.activeElement === reopen).toBe(true));
    expect(app.store.set).not.toHaveBeenCalled();
    reopen.click();
    expect(app.button('[data-action="export-shikimori-json"]').disabled).toBe(true);
    app.button('[data-action="reevaluate-ratings"]').click();
    await app.persisted;

    expect(app.root.querySelector('.rating-reevaluation-dialog')).toBeNull();
    expect(app.root.querySelector('[data-action="open-rating-reevaluation"]')).toBeNull();
    expect(app.root.querySelector('[name="rating-method"]')).not.toBeNull();
    expect(app.button('.nav-step[data-screen="share"]').disabled).toBe(false);
    expect(app.store.set).toHaveBeenCalledOnce();
    expect(app.store.get('ratings')!.orderedIds).toEqual(newOrder);
    expect(app.store.get('ratings')!.ratingTransition).toBeUndefined();
    const confirmed = { [first]: originalGrades[first], [third]: 10, [second]: 10, [last]: originalGrades[last] };
    expect(app.grades()).toEqual(confirmed);
    expect(app.button('[data-action="export-shikimori-json"]').disabled).toBe(false);
    await app.startApp();
    expect(app.root.querySelector('.rating-reevaluation-dialog')).toBeNull();
    expect(app.grades()).toEqual(confirmed);
  });

  it('перемещает границы между бывшими членами группы и объединяет одинаковые баллы в таблицу', () => {
    app.rateAll(7);
    app.moveBoundary(8, 2);
    expect(app.grades()).toEqual({ [app.ids[0]!]: 9, [app.ids[1]!]: 9, [app.ids[2]!]: 7, [app.ids[3]!]: 7 });
    expect(app.root.querySelectorAll('[data-result-body="9"] tr')).toHaveLength(2);
    app.moveBoundary(2, 2);
    expect(app.grades()).toEqual({ [app.ids[0]!]: 9, [app.ids[1]!]: 9, [app.ids[2]!]: 2, [app.ids[3]!]: 2 });
    app.moveBoundary(1, 0);
    expect(Object.values(app.grades())).toEqual([1, 1, 1, 1]);
    expect(app.root.querySelectorAll('.result-table')).toHaveLength(1);
    expect(app.root.querySelectorAll('.result-rank-group tr')).toHaveLength(4);
    expect(
      Array.from(app.root.querySelectorAll<HTMLTableCellElement>('.result-rank'), (cell) => [
        cell.textContent,
        cell.rowSpan,
      ]),
    ).toEqual([
      ['1', 1],
      ['2', 1],
      ['3', 1],
      ['4', 1],
    ]);
    expect([...app.root.querySelectorAll('.result-score-badge')].map((badge) => badge.textContent)).toEqual([
      '1',
      '1',
      '1',
      '1',
    ]);
    expect(app.root.querySelector('[data-distribution-score="1"]')!.getAttribute('title')).toBe('1 / 10: 4 тайтла');
    expect(app.root.querySelector('[data-distribution-score="1"] .rating-bar')!.getAttribute('style')).toBe(
      'height:100%',
    );
  });

  it('переносит границу через несколько оценок и сохраняет места тайтлов', async () => {
    app.prepareRatingDrag();
    app.button('[data-result-fold="9"]').click();
    const before = app.store.get('ratings')!;
    const grip = app.button('[data-rating-divider="7"]');

    app.ratingPointer(grip, 'pointerdown', 320);
    app.ratingPointer(grip, 'pointermove', 170);
    expect(app.root.querySelector('.result-rating-drop-line')).not.toBeNull();
    expect(app.grades()).toEqual({ [app.ids[0]!]: 10, [app.ids[1]!]: 9, [app.ids[2]!]: 8, [app.ids[3]!]: 7 });
    app.ratingPointer(grip, 'pointerup', 170);
    await app.persisted;

    expect(app.grades()).toEqual({ [app.ids[0]!]: 10, [app.ids[1]!]: 7, [app.ids[2]!]: 7, [app.ids[3]!]: 7 });
    expect(app.store.get('ratings')!.orderedIds).toEqual(app.ids);
    expect(app.store.get('ratings')!.session).toEqual(before.session);
    expect(app.root.querySelectorAll('.result-table')).toHaveLength(1);
    expect(app.root.querySelectorAll('[data-result-score]')).toHaveLength(10);
    expect(app.root.querySelector('.result-rating-drop-line')).toBeNull();
  });

  it('на сенсорном экране начинает перенос только после удержания ручки', async () => {
    app.prepareRatingDrag();
    const grip = app.button('[data-rating-divider="7"]');
    vi.useFakeTimers();

    app.ratingPointer(grip, 'pointerdown', 320, 'touch');
    app.ratingPointer(grip, 'pointermove', 170, 'touch');
    app.ratingPointer(grip, 'pointerup', 170, 'touch');
    expect(app.root.querySelector('.result-rating-drop-line')).toBeNull();
    expect(app.grades()[app.ids[1]!]).toBe(9);

    app.ratingPointer(grip, 'pointerdown', 320, 'touch');
    vi.advanceTimersByTime(RESULT_RATING_DRAG.holdMs);
    app.ratingPointer(grip, 'pointermove', 170, 'touch');
    expect(app.root.querySelector('.result-rating-drop-line')).not.toBeNull();
    app.ratingPointer(grip, 'pointerup', 170, 'touch');

    vi.useRealTimers();
    await app.persisted;
    expect(app.grades()[app.ids[1]!]).toBe(7);
  });

  it('применяет пресеты по выбору способа к раздельным местам', () => {
    const before = app.store.get('ratings')!.ratings;
    app.change('rating-method', 'manual');
    expect(app.store.get('ratings')!.ratings).toEqual(before);
    for (const preset of ['uniform', 'bell']) {
      app.change('rating-method', preset);
      expect(app.root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe(preset);
      expect(Object.keys(app.grades())).toHaveLength(4);
    }
  });

  it('меняет центр колокола, а переключение на ручной режим сохраняет оценки', () => {
    expect(app.root.querySelector<HTMLSelectElement>('[name="rating-center"]')!.value).toBe('6');
    app.change('rating-method', 'bell');
    app.change('rating-center', '3');
    const lower = Object.values(app.grades()).reduce((sum, score) => sum + score, 0);
    app.change('rating-center', '8');
    expect(Object.values(app.grades()).reduce((sum, score) => sum + score, 0)).toBeGreaterThan(lower);
    expect(app.grades()[app.ids[1]!]).toBe(app.grades()[app.ids[2]!]);
    app.change('rating-method', 'uniform');
    const uniform = app.store.get('ratings')!.ratings;
    app.change('rating-method', 'manual');
    expect(app.store.get('ratings')!.ratings).toEqual(uniform);
    expect(app.root.querySelector('[name="rating-center"]')).toBeNull();
    app.change('rating-method', 'bell');
    app.change('rating-center', '1');
    expect(Object.values(app.grades())).toEqual([1, 1, 1, 1]);
  });

  it('оставляет незавершённый результат без редактора границ', async () => {
    const collection = app.store.get('ratings')!;
    const item = (id: string) => ({ id, title: id, userScore: 8, communityScore: 8 });
    const engine = new PairwiseSorterEngine({ known: [[item(app.ids[0]!)]], pending: app.ids.slice(1).map(item) });
    collection.session = engine.getState();
    collection.orderedIds = engine.getView().orderedGroups.flat();
    collection.ratings = { topScore: null, boundaries: [] };
    expect(await app.store.set(collection)).toBe('saved');
    await app.openIntermediate();
    app.button('[data-action="resume-selection"]').click();
    app.button('[data-screen="result"]').click();
    expect(app.root.querySelector('h1')!.textContent).toBe('Промежуточный рейтинг');
    const exports = app.root.querySelectorAll<HTMLButtonElement>('[data-action="export-shikimori-json"]');
    expect([...exports].map((button) => button.disabled)).toEqual([true, true]);
    expect(app.root.querySelector('[name="rating-method"], [data-rating-divider]')).toBeNull();
    expect(app.button('#mobile-distribution-toggle').hidden).toBe(true);
    expect(app.root.querySelector('.rating-gap')).toBeNull();
    expect(app.store.get('ratings')!.ratings.topScore).toBeNull();
  });

  it('завершает перенос оценок при открытии коллекции и назначает больший соседний балл', async () => {
    const collection = app.store.get('ratings')!;
    const added = collection.entries.slice(4, 6).map((entry) => entry.workId);
    const oldScores = {
      [app.ids[0]!]: 9 as const,
      [app.ids[1]!]: 7 as const,
      [app.ids[2]!]: 7 as const,
      [app.ids[3]!]: 7 as const,
    };
    collection.ratings = scaleFromCutoffs(app.groups, { 10: 0, 9: 1, 8: 1, 7: 4, 6: 4, 5: 4, 4: 4, 3: 4, 2: 4 });
    collection.ratingTransition = { scores: oldScores, changedIds: added };
    app.setOrder(collection, [[app.ids[0]!], [added[0]!], [added[1]!], ...app.groups.slice(1)]);
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    expect(app.store.get('ratings')!.ratingTransition).toBeUndefined();
    expect(app.grades()).toEqual({ ...oldScores, [added[0]!]: 9, [added[1]!]: 9 });
    expect(app.root.querySelector('.filter-panel [name="rating-method"]')).not.toBeNull();
  });

  it('пересматривает место двоичным поиском и сохраняет оценки остальных', async () => {
    app.rateAll(7);
    app.moveBoundary(8, 1);
    const original = app.store.get('ratings')!;
    const moved = app.ids[3]!;
    const expectedOrder = [app.ids[0]!, moved, app.ids[1]!, app.ids[2]!];
    for (const work of original.works) if (work.id === moved || work.id === app.ids[0]) work.franchise = 'same-series';
    await app.persisted;
    expect(await app.store.set(original)).toBe('saved');
    await app.startApp();

    app.button(`[data-action="reposition"][data-review-id="${moved}"]`).click();
    const session = () => app.store.get('ratings')!.session!;
    expect(app.store.get('ratings')!.ratingTransition!.scores[moved]).toBe(7);
    expect(session().input.initialOpponents).toEqual({ [moved]: app.ids[2] });
    const backup = parseCollectionBackup(serializeCollectionBackup(app.store.get('ratings')!));
    expect(backup.session!.progress.current).toEqual({ leftId: moved, rightId: app.ids[2] });
    expect(app.root.querySelector('[data-action="edit-selection"]')).toBeNull();
    app.button('.comparison-tools [data-screen="result"]').click();
    expect(app.root.querySelector('[data-action="edit-selection"]')).toBeNull();
    app.button('[data-action="resume-comparison"]').click();
    app.button('[data-action="answer"][data-answer="left"]').click();
    expect(session().progress.position.phase).toBe('binary');
    expect(session().progress.current).toEqual({ leftId: moved, rightId: app.ids[0] });
    for (let index = 0; index < 30; index++) {
      const current = PairwiseSorterEngine.restore(app.store.get('ratings')!.session).getView().current;
      if (!current) break;
      const answer = expectedOrder.indexOf(current.leftId) < expectedOrder.indexOf(current.rightId) ? 'left' : 'right';
      app.button(`[data-action="answer"][data-answer="${answer}"]`).click();
    }
    expect(PairwiseSorterEngine.restore(app.store.get('ratings')!.session).getView().status).toBe('complete');
    expect(app.store.get('ratings')!.ratingTransition).toBeUndefined();
    expect(app.store.get('ratings')!.orderedIds).toEqual(expectedOrder);
    expect(app.root.querySelector('[data-action="edit-selection"]')).not.toBeNull();
    expect(app.grades()).toEqual({ [app.ids[0]!]: 9, [moved]: 9, [app.ids[1]!]: 7, [app.ids[2]!]: 7 });
    expect(app.store.get('ratings')!.entries).toEqual(original.entries);
    app.moveBoundary(7, 1);
    expect(app.grades()[moved]).toBe(7);
  });

  it('восстанавливает оценки и ручной режим при замене коллекции резервной копией', async () => {
    app.change('rating-method', 'uniform');
    const replacement = app.store.get('ratings')!;
    const reversed = [...app.groups].reverse();
    app.setOrder(replacement, reversed);
    replacement.ratings = scaleFromCutoffs(reversed, fixedRatingCutoffs(reversed, 6));
    app.button('[data-screen="import"]').click();
    const input = app.root.querySelector<HTMLInputElement>('[name="collection-backup"]')!;
    Object.defineProperty(input, 'files', {
      value: [new File([serializeCollectionBackup(replacement)], 'ratings.json', { type: 'application/json' })],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => {
      expect(app.root.querySelector('.backup-preview')).not.toBeNull();
    });
    app.button('[data-action="import-backup-replace"]').click();
    expect(app.root.querySelector<HTMLSelectElement>('[name="rating-method"]')!.value).toBe('manual');
    expect(
      Object.values(ratingAssignments(replacement.session!.progress.orderedGroups, app.store.get('ratings')!.ratings)),
    ).toEqual([6, 6, 6, 6]);
  });
});

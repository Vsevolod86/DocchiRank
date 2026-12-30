// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCollection } from '../../entities/collection/collection';
import { PairwiseSorterEngine } from '../../entities/sorting/engine';
import { parseCollectionBackup, serializeCollectionBackup } from '../../storage/collection-backup';
import { ComparisonApp } from './comparison-app';
let app: ComparisonApp;
beforeEach(async ({ onTestFinished }) => {
  app = new ComparisonApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('сравнение реальной коллекции', () => {
  it('открывает размещённые тайтлы и возвращается к той же паре', async () => {
    await app.startDemoComparison();
    app.button('[data-action="answer"][data-answer="tie"]').click();
    const compareLeft = () => app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left');
    const left = compareLeft();
    const placed = app.button('.comparison-tools [data-screen="result"]');
    expect(placed.textContent).toContain('Посмотреть размещённые');
    placed.click();
    expect(app.root.querySelectorAll('[data-ordered-id]')).toHaveLength(2);
    app.button('[data-action="resume-comparison"]').click();
    expect(compareLeft()).toBe(left);
    expect(app.root.querySelector('.comparison-progress-label strong')?.textContent).toBe('1');
  });

  it('сохраняет свёрнутую историю после обычных ответов', async () => {
    await app.importAndStart();
    expect(app.root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(true);
    app.button('[data-action="answer"][data-answer="left"]').click();
    app.button('[data-action="answer"][data-answer="left"]').click();
    expect(app.root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(true);
    app.button('[data-panel-group="history"]').click();
    expect(app.root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(false);
    expect(app.root.querySelectorAll('.history-loser')).toHaveLength(2);
  });

  it('скачивает копию из заголовка свёрнутой истории в сравнении и результате', async () => {
    await app.importAndStart();
    app.button('[data-action="answer"][data-answer="left"]').click();
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:collection-backup');
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const selector = '.comparison-panel-history .panel-section-heading [data-action="export-collection"]';
    const shortcut = app.button(selector);
    expect(shortcut.getAttribute('aria-label')).toBe('Скачать историю');
    expect(shortcut.querySelector('svg')).not.toBeNull();
    shortcut.click();
    expect(app.root.querySelector<HTMLElement>('#panel-history-options')!.hidden).toBe(true);
    const [blob] = createUrl.mock.calls[0]!;
    expect(blob).toBeInstanceOf(Blob);
    const backup = parseCollectionBackup(await (blob as Blob).text());
    expect(backup.session?.history).toEqual(app.store.get('shikimori:42')!.session?.history);

    app.finishComparison();
    app.button(selector).click();
    expect(download).toHaveBeenCalledTimes(2);
    expect(app.root.querySelector('main [data-action="export-collection"]:not([hidden])')).toBeNull();
  });

  it('продолжает ту же пару после перезапуска и отменяет пропуск с восстановлением поиска', async () => {
    await app.importAndStart();
    app.button('[data-action="answer"][data-answer="left"]').click();
    const beforeSkip = app.store.get('shikimori:42')!.session!;
    app.button('[data-action="answer"][data-answer="skip"]').click();
    const skipped = app.store.get('shikimori:42')!.session!;
    expect(skipped.progress.current).not.toEqual(beforeSkip.progress.current);
    const shownLeft = app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left');
    await app.startApp();
    app.button('[data-action="resume-selection"]').click();
    expect(app.store.get('shikimori:42')!.session).toEqual(skipped);
    expect(app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(shownLeft);
    app.button('[data-action="undo-comparison"]').click();
    const undone = app.store.get('shikimori:42')!.session!;
    expect(undone.progress).toEqual(beforeSkip.progress);
    expect(undone.history.length).toBeGreaterThan(skipped.history.length);
  });

  it('после пропусков показывает неразмещённый тайтл слева и сохраняет выбор этой стороны', async () => {
    const snapshot = await app.source.load('public-user');
    const ids = snapshot.works.map((work) => work.id);
    const collection = createCollection(snapshot, ids, 'shikimori:42');
    const engine = new PairwiseSorterEngine({ known: [], pending: ids, queue: ids, hints: {} });
    expect(engine.answer('skip').ok).toBe(true);
    collection.session = engine.getState();
    collection.comparisonSelection = { ids: [...collection.selectedIds], scenario: 'new' };
    collection.ratingSetIds = [...collection.selectedIds];
    collection.orderedIds = collection.session.progress.orderedIds;
    const placed = ids[0]!;
    const pending = ids[2]!;
    expect(collection.orderedIds).toEqual([placed]);
    expect(collection.session.progress.current).toEqual({ leftId: pending, rightId: placed });
    expect(await app.store.set(collection)).toBe('saved');

    await app.startApp();
    app.button('[data-action="resume-selection"]').click();
    expect(app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(pending);
    expect(app.root.querySelector('[data-comparison-right]')?.getAttribute('data-comparison-right')).toBe(placed);
    expect(app.pressKey('ArrowLeft')).toBe(true);
    expect(app.store.get(collection.id)!.session!.history.at(-1)).toMatchObject({
      leftId: pending,
      rightId: placed,
      answer: 'left',
    });
  });

  it.each(['comparison', 'result'] as const)(
    'со страницы %s открывает продолжение и сохраняет ответы после правки набора',
    async (origin) => {
      await app.importAndStart();
      app.button('[data-action="answer"][data-answer="left"]').click();
      app.button('[data-action="answer"][data-answer="left"]').click();
      const before = app.store.get('shikimori:42')!.session!;
      const [first, retained] = before.history;
      const removed = [first!.leftId, first!.rightId].find(
        (id) => id !== retained!.leftId && id !== retained!.rightId,
      )!;

      if (origin === 'result') app.button('.comparison-tools [data-screen="result"]').click();
      app.button('[data-action="edit-selection"]').click();
      expect(app.root.querySelector('input[name="comparison-scenario"]:checked')?.getAttribute('value')).toBe('resume');
      expect(app.store.get('shikimori:42')!.session).toEqual(before);
      app.root.querySelector<HTMLInputElement>(`input[name="anime"][value="${removed}"]`)!.click();
      app.button('.scenario-card.active [data-action="start-comparison"]').click();

      const collection = app.store.get('shikimori:42')!;
      const updated = collection.session!;
      const engine = PairwiseSorterEngine.restore(updated);
      expect(updated.input.pending).not.toContain(removed);
      expect(engine.getView().activeAnswers).toEqual([
        expect.objectContaining({
          type: 'reuse',
          leftId: retained!.leftId,
          rightId: retained!.rightId,
          answer: retained!.answer,
        }),
      ]);
      expect(app.root.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('1');
      expect(
        app.root.querySelector(`[data-comparison-left="${removed}"], [data-comparison-right="${removed}"]`),
      ).toBeNull();
      expect(parseCollectionBackup(serializeCollectionBackup(collection)).session).toEqual(updated);

      await app.startApp();
      app.button('[data-action="resume-selection"]').click();
      expect(app.store.get(collection.id)!.session).toEqual(updated);
      expect(app.button('[data-action="undo-comparison"]').disabled).toBe(false);
      app.button('[data-action="undo-comparison"]').click();
      expect(PairwiseSorterEngine.restore(app.store.get(collection.id)!.session).getView().activeAnswers).toEqual([]);
    },
  );

  it('строит реальный результат и пересматривает место, сохраняя порядок остальных и прежний журнал', async () => {
    await app.importAndStart();
    app.finishComparison();
    const completed = app.store.get('shikimori:42')!;
    const view = PairwiseSorterEngine.restore(completed.session).getView();
    expect(view.comparisonTotal).toBe(6);
    expect(view.directComparisonCount + view.inferredComparisonCount).toBe(view.comparisonTotal);
    expect(app.root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('result');
    expect(app.root.querySelector('.comparison-section')).toBeNull();
    expect(document.activeElement).toBe(app.root.querySelector('h1'));
    expect(app.root.querySelectorAll('[data-ordered-id]')).toHaveLength(4);
    expect(completed.ratings.topScore).not.toBeNull();

    const saves = vi.mocked(app.store.set).mock.calls.length;
    app.button('[data-screen="comparison"]').click();
    expect(app.root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('comparison');
    expect(app.root.querySelector('h1')!.textContent).toBe('Сравнение завершено');
    expect(app.root.querySelector('.comparison-progress-label')?.textContent).toBe(
      `${view.directComparisonCount} из ${view.directComparisonCount}`,
    );
    expect(app.root.querySelector('[role="progressbar"]')?.getAttribute('data-progress-percent')).toBe('100%');
    expect(app.root.querySelector('[data-action="answer"]')).toBeNull();
    expect(document.activeElement).toBe(app.root.querySelector('h1'));
    const result = app.button('.comparison-tools [data-screen="result"]');
    expect(result.textContent).toBe('К результатам');
    result.click();
    expect(app.root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('result');
    expect(vi.mocked(app.store.set).mock.calls).toHaveLength(saves);
    expect(app.store.get('shikimori:42')).toEqual(completed);

    const moved = completed.orderedIds[0]!;
    app.button(`[data-action="reposition"][data-review-id="${moved}"]`).click();
    expect(app.store.get('shikimori:42')!.archivedSessions).toEqual([completed.session]);
    app.finishComparison();
    expect(app.store.get('shikimori:42')!.orderedIds.filter((id) => id !== moved)).toEqual(
      completed.orderedIds.filter((id) => id !== moved),
    );
  });

  it('показывает общую историю после пересмотра места и восстановления коллекции', async () => {
    await app.importAndStart();
    app.button('[data-action="answer"][data-answer="left"]').click();
    app.button('[data-action="answer"][data-answer="left"]').click();
    app.button('[data-action="undo-comparison"]').click();
    app.button('[data-panel-group="history"]').click();
    const beforeRevision = app.store.get('shikimori:42')!.session!;
    const decision = beforeRevision.history[0]!;
    const edit = `[data-action="revise-pair"][data-event-id="${decision.id}"]`;
    app.button(edit).click();
    expect(app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(
      decision.leftId,
    );
    expect(app.root.querySelector('[data-comparison-right]')?.getAttribute('data-comparison-right')).toBe(
      decision.rightId,
    );
    expect(app.button('[data-action="answer"][data-answer="left"]').disabled).toBe(true);
    expect(app.store.get('shikimori:42')!.session).toEqual(beforeRevision);
    app.button('[data-action="cancel-revision"]').click();
    expect(app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(
      beforeRevision.progress.current!.leftId,
    );
    expect(app.store.get('shikimori:42')!.session).toEqual(beforeRevision);
    app.button(edit).click();
    app.button('[data-action="answer"][data-answer="tie"]').click();
    expect(app.store.get('shikimori:42')!.session!.history.at(-1)).toMatchObject({
      type: 'revise',
      targetEventId: decision.id,
      answer: 'tie',
    });
    app.finishComparison();

    const first = app.store.get('shikimori:42')!;
    app.button(`[data-action="reposition"][data-review-id="${first.orderedIds[0]}"]`).click();
    const archived = app.root.querySelectorAll('.comparison-history-session')[1]!;
    const entries = Array.from(archived.querySelectorAll('.history-row'));
    const revised = entries.find((entry) => entry.querySelector('.history-sequence')?.textContent === '1');
    expect(revised?.querySelector('.history-relation')?.textContent).toBe('=');
    const originalPair = first.session!.history[0]!;
    for (const id of [originalPair.leftId, originalPair.rightId]) {
      const anime = first.works.find((item) => item.id === id)!;
      expect([...revised!.querySelectorAll<HTMLElement>('.history-poster')].map((poster) => poster.title)).toContain(
        anime.russian || anime.name,
      );
    }
    expect(entries.some((entry) => entry.querySelector('.history-sequence')?.textContent === '2')).toBe(false);
    expect(app.root.querySelector('[data-action="revise-pair"]')).toBeNull();

    app.finishComparison();
    await app.startApp();
    app.button('[data-action="resume-selection"]').click();
    app.button('[data-panel-group="history"]').click();
    const [current, restoredArchive] = app.root.querySelectorAll('.comparison-history-session');
    expect(current?.querySelectorAll('[data-action="revise-pair"]').length).toBeGreaterThan(0);
    expect(restoredArchive?.querySelectorAll('.history-row')).toHaveLength(entries.length);
    expect(restoredArchive?.querySelector('details, summary, [data-action="revise-pair"]')).toBeNull();

    const historyEntry = restoredArchive!.querySelector('.history-row');
    const result = app.root.querySelector('.ordered-result');
    const chart = app.root.querySelector('.rating-distribution');
    const panel = app.root.querySelector<HTMLElement>('.filter-panel')!;
    panel.scrollTop = 42;
    app.button('[data-panel-group="settings"]').click();
    expect(app.root.querySelectorAll('.comparison-history-session')[1]?.querySelector('.history-row')).toBe(
      historyEntry,
    );
    expect(app.root.querySelector('.ordered-result')).toBe(result);
    expect(app.root.querySelector('.rating-distribution')).toBe(chart);
    expect(panel.scrollTop).toBe(42);
    expect(document.activeElement).toBe(app.button('[data-panel-group="settings"]'));

    app.button('[data-panel-group="history"]').click();
    app.button('[data-panel-group="history"]').click();
    expect(app.root.querySelectorAll('.comparison-history-session')[1]?.querySelectorAll('.history-row')).toHaveLength(
      entries.length,
    );
  });

  it('открывает прежнюю пару из результата и подтверждает конфликт перед изменением журнала', async () => {
    await app.importAndStart();
    const collection = app.store.get('shikimori:42')!;
    const rankById = new Map(collection.entries.map(({ workId }, index) => [workId, index + 1]));
    const pending = [4, 1, 3, 2].map((rank) => ({
      id: collection.entries[rank - 1]!.workId,
      title: String(rank),
      userScore: null,
      communityScore: null,
    }));
    const engine = new PairwiseSorterEngine({ known: [], pending }, { random: () => 0.99 });
    for (let step = 0; step < 10; step++) {
      const pair = engine.getView().current;
      if (!pair) break;
      expect(engine.answer(rankById.get(pair.leftId)! < rankById.get(pair.rightId)! ? 'left' : 'right').ok).toBe(true);
    }
    expect(engine.getView().status).toBe('complete');
    collection.session = engine.getState();
    collection.comparisonSelection = { ids: [...collection.selectedIds], scenario: 'new' };
    collection.ratingSetIds = [...collection.selectedIds];
    collection.orderedIds = collection.session.progress.orderedIds;
    expect(await app.store.set(collection)).toBe('saved');

    await app.startApp();
    app.button('[data-action="resume-selection"]').click();
    app.button('[data-panel-group="history"]').click();
    const first = collection.session.history[0]!;
    const edit = `[data-action="revise-pair"][data-event-id="${first.id}"]`;
    app.button(edit).click();
    expect(app.root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('comparison');
    expect(document.activeElement?.textContent).toBe('Пересмотр ответа');
    expect(app.root.querySelector('[data-comparison-right]')?.getAttribute('data-comparison-right')).toBe(
      first.rightId,
    );
    app.button('[data-action="answer"][data-answer="tie"]').click();
    expect(app.root.querySelector('#conflict-heading')).not.toBeNull();
    expect(app.store.get(collection.id)!.session).toEqual(collection.session);
    app.button('[data-action="cancel-revision"]').click();
    expect(app.root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('result');
    expect(app.store.get(collection.id)!.session).toEqual(collection.session);
    app.button(edit).click();
    app.button('[data-action="answer"][data-answer="tie"]').click();
    app.button('[data-action="confirm-revision"]').click();
    expect(app.store.get(collection.id)!.session!.history.at(-1)).toMatchObject({
      type: 'revise',
      targetEventId: first.id,
      answer: 'tie',
    });
  });
});

// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIST_FIXTURE } from './list-fixture';
import { createCollection } from '../../entities/collection/collection';
import { ratingAssignments } from '../../entities/rating/ratings';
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
  it('сразу восстанавливает уникальные места на экране набора и сравнивает только добавленные тайтлы', async () => {
    const snapshot = await app.source.load('public-user');
    const ids = snapshot.entries.map((entry) => entry.workId);
    snapshot.entries.forEach((entry, index) => {
      entry.originalRank = [4, 6, 6, 1][index]!;
    });
    vi.mocked(app.source.load).mockResolvedValueOnce(snapshot);
    app.submitProfile();
    await vi.waitFor(() => expect(app.root.querySelectorAll('.anime-choice')).toHaveLength(4));
    const restored = parseCollectionBackup(serializeCollectionBackup(app.store.get('shikimori:42')!));
    expect(restored.orderedIds).toEqual([ids[3], ids[0]]);
    expect(restored.selectedIds).toEqual(restored.orderedIds);
    expect(ratingAssignments(restored.session!.progress.orderedGroups, restored.ratings)).toEqual({
      [ids[3]!]: 9,
      [ids[0]!]: 9,
    });
    expect(restored.ratingTransition).toBeUndefined();
    expect(app.root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('selection');
    expect(app.root.querySelector('[name="comparison-scenario"]:checked')?.getAttribute('value')).toBe('resume');
    expect(app.root.querySelectorAll('input[name="anime"]:checked')).toHaveLength(2);
    expect(app.root.querySelector('[data-action="restore-ranking"]')).toBeNull();
    expect(app.button('[data-screen="result"]').disabled).toBe(false);
    expect(app.button('[data-action="start-comparison"]').disabled).toBe(false);
    app.button('[data-action="select-all"]').click();
    app.button('[data-action="start-comparison"]').click();
    expect(app.store.get('shikimori:42')!.session!.input.pending.sort()).toEqual(ids.slice(1, 3).sort());
    app.finishComparison();
    const order = app.store.get('shikimori:42')!.orderedIds;
    expect(order.indexOf(ids[3]!)).toBeLessThan(order.indexOf(ids[0]!));
  });

  it('продолжает сравнение после сохранённого ответа «Одинаково» и открывает результат', async () => {
    const snapshot = await app.source.load('public-user');
    const ids = snapshot.works.map((work) => work.id);
    const group = ids.slice(0, 2);
    const collection = createCollection(snapshot, ids, 'shikimori:42');
    const engine = new PairwiseSorterEngine({ known: [], pending: ids, queue: ids, hints: {} });
    expect(engine.answer('tie').ok).toBe(true);
    collection.session = engine.getState();
    collection.comparisonSelection = { ids: [...collection.selectedIds], scenario: 'new' };
    collection.ratingSetIds = [...collection.selectedIds];
    collection.orderedIds = collection.session.progress.orderedIds;
    expect(await app.store.set(collection)).toBe('saved');

    await app.startApp();
    app.button('[data-action="resume-selection"]').click();
    expect(app.root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('comparison');
    expect(app.button('[data-screen="share"]').disabled).toBe(true);
    expect(app.root.querySelector('[data-comparison-carousel]')).not.toBeNull();
    expect(app.store.get(collection.id)!.session!.history.at(-1)?.answer).toBe('tie');

    app.finishComparison();
    const restored = parseCollectionBackup(serializeCollectionBackup(app.store.get(collection.id)!));
    expect(restored.session!.progress.orderedGroups).toContainEqual(group);
    const rows = [...app.root.querySelectorAll<HTMLTableRowElement>('[data-ordered-id]')];
    expect(rows.map((row) => row.dataset.orderedId)).toEqual(restored.orderedIds);
    expect(rows.map((row) => row.querySelector('.result-rank')?.textContent)).toEqual(['1', '2', '3', '4']);
  });

  it.each(['profile', 'file'] as const)(
    'открывает новый импорт %s отдельно от сохранённого сравнения',
    async (method) => {
      const importList = () => (method === 'profile' ? app.importAndSelect() : app.importFileAndSelect());
      await importList();
      app.button('[data-action="start-comparison"]').click();
      app.button('[data-action="answer"][data-answer="left"]').click();
      await app.persisted;
      const saved = app.store.list()[0]!;
      expect(saved.session?.history).toHaveLength(1);

      const list = vi.spyOn(app.store, 'list');
      app.button('[data-screen="import"]').click();
      await importList();
      await app.persisted;
      expect(list).not.toHaveBeenCalled();
      const fresh = app.store.list().find((collection) => collection.id !== saved.id)!;
      expect(fresh.session).toBeNull();
      expect(fresh.name).toBe(`${saved.name} (2)`);
      expect(app.root.querySelector('[name="comparison-scenario"][value="resume"]')).toBeNull();
      expect(app.button('[data-screen="result"]').disabled).toBe(true);
      expect(app.store.get(saved.id)?.session).toEqual(saved.session);

      app.button('[data-screen="import"]').click();
      const select = app.root.querySelector<HTMLSelectElement>('#resume-collection')!;
      expect(select.value).toBe(saved.id);
      app.button('[data-action="resume-selection"]').click();
      expect(app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(
        saved.session?.progress.current?.leftId,
      );

      app.button('[data-screen="import"]').click();
      const choice = app.root.querySelector<HTMLSelectElement>('#resume-collection')!;
      choice.value = fresh.id;
      choice.dispatchEvent(new Event('change', { bubbles: true }));
      app.button('[data-action="resume-selection"]').click();
      app.button('[data-screen="comparison"]').click();
      expect(app.store.get(fresh.id)?.session?.history).toEqual([]);
      expect(app.store.get(saved.id)?.session).toEqual(saved.session);
    },
  );

  it('синхронизирует настройки полей между набором и сравнением без изменения сессии', async () => {
    await app.importAndStart();
    expect(Array.from(app.root.querySelectorAll('.filter-panel h2'), (heading) => heading.textContent!.trim())).toEqual(
      ['Настройки', 'История сравнений'],
    );
    expect(
      Array.from(app.root.querySelectorAll('#panel-settings-options h3'), (heading) => heading.textContent!.trim()),
    ).toEqual(['Отображение']);
    expect(app.root.querySelector<HTMLElement>('#panel-settings-options')!.hidden).toBe(true);
    app.button('[data-panel-group="settings"]').click();
    expect(app.root.querySelector<HTMLElement>('#panel-settings-options')!.hidden).toBe(false);
    expect(app.root.querySelector<HTMLElement>('#panel-display-options')!.hidden).toBe(false);
    expect(app.root.querySelectorAll('[data-card-field="status"]')).toHaveLength(0);
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="status"]')!.click();
    expect(app.root.querySelectorAll('[data-card-field="status"]')).toHaveLength(2);
    const session = app.store.get('shikimori:42')!.session;
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="russianTitle"]')!.click();
    expect(app.root.querySelectorAll('[data-card-field="russianTitle"]')).toHaveLength(0);
    expect(app.root.querySelectorAll('[data-card-field="originalTitle"]')).toHaveLength(2);
    app.button('[data-screen="selection"]').click();
    expect(app.root.querySelector<HTMLInputElement>('[name="display-field"][value="russianTitle"]')!.checked).toBe(
      false,
    );
    expect(app.root.querySelectorAll('[data-card-field="russianTitle"]')).toHaveLength(0);
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="userScore"]')!.click();
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="status"]')!.click();
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="shikimoriLink"]')!.click();
    app.button('[data-screen="comparison"]').click();
    expect(
      app.root.querySelectorAll(
        '[data-card-field="status"], [data-card-field="userScore"], [data-card-field="shikimoriLink"]',
      ),
    ).toHaveLength(0);
    expect(app.store.get('shikimori:42')!.session).toEqual(session);
  });

  it('показывает число прямых ответов и прогноз, включая пропуск и отмену', async () => {
    await app.importAndStart();
    const progress = () => app.root.querySelector('[role="progressbar"]')!;
    const initialEstimate = progress().getAttribute('aria-valuemax');
    expect(app.root.querySelector('.comparison-progress-label')!.textContent).toBe(`0 из ~${initialEstimate}`);
    expect(progress().getAttribute('data-progress-percent')).toBe('0%');
    app.button('[data-action="answer"][data-answer="left"]').click();
    expect(progress().getAttribute('aria-valuenow')).toBe('1');
    app.button('[data-action="answer"][data-answer="skip"]').click();
    expect(progress().getAttribute('aria-valuenow')).toBe('1');
    app.button('[data-action="undo-comparison"]').click();
    app.button('[data-action="undo-comparison"]').click();
    expect(progress().getAttribute('aria-valuenow')).toBe('0');
    expect(progress().getAttribute('aria-valuemax')).toBe(initialEstimate);
  });

  it('продолжает завершённый рейтинг после изменения набора на результате', async () => {
    await app.importAndStart();
    app.finishComparison();
    const before = app.store.get('shikimori:42')!;
    const retained = before.session!.history[0]!;
    const removed = before.orderedIds.find((id) => id !== retained.leftId && id !== retained.rightId)!;

    app.button('[data-action="edit-selection"]').click();
    expect(app.root.querySelector('input[name="comparison-scenario"]:checked')?.getAttribute('value')).toBe('resume');
    app.root.querySelector<HTMLInputElement>(`input[name="anime"][value="${removed}"]`)!.click();
    app.button('.scenario-card.active [data-action="start-comparison"]').click();

    const after = app.store.get(before.id)!;
    expect(after.ratingSetIds).toEqual(before.selectedIds.filter((id) => id !== removed));
    expect(after.session!.input.pending).not.toContain(removed);
    expect(PairwiseSorterEngine.restore(after.session).getView().activeAnswers).toContainEqual(
      expect.objectContaining({
        type: 'reuse',
        leftId: retained.leftId,
        rightId: retained.rightId,
        answer: retained.answer,
      }),
    );
  });

  it('блокирует продолжение набора с одним тайтлом и открывает сравнение с двумя', async () => {
    await app.importAndStart();
    app.button('[data-action="edit-selection"]').click();
    app.button('[data-action="select-all"]').click();
    const [first, second] = app.root.querySelectorAll<HTMLInputElement>('[name="anime"]');
    first!.click();
    expect(app.button('[data-action="start-comparison"]').disabled).toBe(true);
    expect(app.button('nav [data-screen="comparison"]').disabled).toBe(true);
    expect(app.root.querySelector<HTMLElement>('#selection-hint')!.hidden).toBe(false);

    second!.click();
    app.button('[data-action="start-comparison"]').click();
    expect(app.root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('comparison');
    expect(app.store.get('shikimori:42')!.session!.input.pending).toHaveLength(2);
    expect(app.root.querySelector('[role="progressbar"]')?.getAttribute('aria-valuetext')).toContain('1 сравнение');
  });

  it.each([true, false])(
    'оставляет результат последнего чтения копии при обратном порядке завершения (%s)',
    async (latestValid) => {
      await app.importAndStart();
      const backup = serializeCollectionBackup(app.store.get('shikimori:42')!);
      app.button('[data-screen="import"]').click();
      let finishEarlier!: (text: string) => void;
      const earlierRead = new Promise<string>((resolve) => {
        finishEarlier = resolve;
      });
      const earlierFile = new File([], 'earlier.json');
      vi.spyOn(earlierFile, 'text').mockReturnValue(earlierRead);
      app.selectBackup(earlierFile);
      await app.chooseBackup(latestValid ? backup : '{"schemaVersion":999}', latestValid);
      const shown = app.root.querySelector(latestValid ? '.backup-preview' : '.import-error:not([hidden])');
      expect(shown).not.toBeNull();
      finishEarlier(latestValid ? '{"schemaVersion":999}' : backup);
      await earlierRead;
      expect(app.root.querySelector(latestValid ? '.backup-preview' : '.import-error:not([hidden])')).toBe(shown);
      expect(app.root.querySelector(latestValid ? '.import-error:not([hidden])' : '.backup-preview')).toBeNull();
    },
  );

  it('после обновления списка оставляет старую сессию до запуска нового сравнения', async () => {
    await app.importAndStart();
    app.finishComparison();
    const original = app.store.get('shikimori:42')!;
    const incoming = {
      media: original.media,
      profile: original.profile,
      works: [...original.works, { ...LIST_FIXTURE.works[4]!, coverUrl: 'https://shikimori.io/covers/33352.jpg' }],
      entries: [...original.entries, LIST_FIXTURE.entries[4]!].map((entry) => ({ ...entry })),
    };
    incoming.entries[0]!.originalScore = 1;
    incoming.entries[4]!.originalScore = 7;
    incoming.entries[4]!.originalRank = 1;
    vi.mocked(app.source.load).mockResolvedValue(incoming);
    app.button('[data-screen="selection"]').click();
    app.button('[data-action="refresh"]').click();
    await vi.waitFor(() => {
      expect(app.root.querySelectorAll('.anime-choice')).toHaveLength(5);
      expect(app.root.querySelector('[data-action="cancel-import"]')).toBeNull();
    });
    expect(app.store.get(original.id)!.session).toEqual(original.session);
    app.root.querySelector<HTMLElement>('[data-anime="33352"]')!.click();
    app.root.querySelector<HTMLInputElement>('input[name="comparison-scenario"][value="new"]')!.click();
    app.button('[data-action="start-comparison"]').click();
    expect(app.store.get(original.id)!.session!.input.pending).toContain('33352');
    app.finishComparison();
    expect(app.store.get(original.id)!.orderedIds).toContain('33352');
    expect(app.store.get(original.id)!.archivedSessions).toContainEqual(original.session);
  });

  it.each(['genre', 'theme'] as const)('подгружает метаданные и восстанавливает отдельную сессию %s', async (kind) => {
    await app.importAndStart();
    const generalId = 'shikimori:42';
    const original = app.store.get(generalId)!;
    const drama = { id: '8', name: 'Драма' };
    const school = { id: '23', name: 'Школа' };
    const tag = kind === 'genre' ? drama : school;
    vi.mocked(app.source.enrich).mockImplementationOnce(async (snapshot) => ({
      snapshot: {
        ...snapshot,
        works: snapshot.works.map((work, index) => ({
          ...work,
          genres: index < 3 ? [drama] : [],
          themes: index < 3 ? [school] : [],
        })),
      },
      matched: snapshot.works.length,
      error: null,
    }));
    app.button('nav [data-screen="selection"]').click();
    app.button('[data-action="toggle-tag-picker"]').click();
    const option = `[data-tag-kind="${kind}"][data-tag-id="${tag.id}"]`;
    await vi.waitFor(() => expect(app.button(option).disabled).toBe(false));
    expect(app.button(option).textContent).toBe(`${tag.name} (3)`);
    app.button(option).click();
    app.button('[data-action="start-comparison"]').click();
    app.button('[data-action="answer"][data-answer="tie"]').click();
    await app.persisted;

    const id = `${kind}:${tag.id}:${generalId}`;
    const genre = app.store.get(id)!;
    expect(genre.session?.progress.comparisonCount).toBe(1);
    expect(genre.ratingSetIds).toEqual(['5114', '9253', '1']);
    expect(app.store.get(generalId)?.session).toEqual(original.session);
    const restored = parseCollectionBackup(serializeCollectionBackup(genre));
    expect(kind === 'genre' ? restored.genreRanking : restored.themeRanking).toEqual({
      sourceCollectionId: generalId,
      [kind]: tag,
    });

    await app.startApp();
    app.button('[data-action="resume-selection"]').click();
    expect(app.store.get(id)?.session).toEqual(genre.session);
    expect(app.root.querySelector('.comparison-progress-label strong')?.textContent).toBe('1');
  });

  it('сохраняет обновлённые оценки и обе сессии после переключения и перезагрузки', async () => {
    await app.importAndStartWithThemes();
    const generalId = 'shikimori:42';
    const generalSession = app.store.get(generalId)!.session;
    const rankingId = 'theme:23:shikimori:42';
    app.button('[data-action="edit-selection"]').click();
    app.button('[data-action="toggle-tag-picker"]').click();
    app.button('[data-tag-kind="theme"][data-tag-id="23"]').click();
    app.button('[data-action="start-comparison"]').click();
    app.button('[data-action="answer"][data-answer="left"]').click();
    await app.persisted;
    const session = app.store.get(rankingId)!.session;
    const incoming = structuredClone(await app.source.load('public-user'));
    Object.assign(incoming.entries[0]!, { originalScore: 1, importedAt: '2026-11-20T00:00:00Z' });
    vi.mocked(app.source.load).mockResolvedValue(incoming);

    app.button('[data-action="edit-selection"]').click();
    app.button('[data-action="refresh"]').click();
    await vi.waitFor(() => expect(app.button('[data-action="refresh"]').disabled).toBe(false));
    expect(app.store.get(rankingId)!.entries[0]!.originalScore).toBe(1);

    app.root.querySelector<HTMLInputElement>('input[name="comparison-scenario"][value="new"]')!.click();
    const cardScore = () => app.root.querySelector('[data-anime="5114"] [data-card-field="userScore"]')?.textContent;
    expect(cardScore()).toBe('Моя: 1');

    await app.startApp();
    app.button('[data-action="resume-selection"]').click();
    app.button('nav [data-screen="selection"]').click();
    expect(cardScore()).toBe('Моя: 1');
    expect(app.store.get(generalId)!.session).toEqual(generalSession);

    app.button('[data-action="toggle-tag-picker"]').click();
    app.button('[data-tag-kind="theme"][data-tag-id="23"]').click();
    expect(cardScore()).toBe('Моя: 1');
    expect(app.store.get(rankingId)!.session).toEqual(session);
    expect(app.store.set).not.toHaveBeenCalled();
  });

  it('убирает продолжение из набора после удаления исходного сравнения', async () => {
    await app.importAndStartWithThemes();
    const resumeCard = () => app.root.querySelector('input[name="comparison-scenario"][value="resume"]');
    app.button('[data-action="edit-selection"]').click();
    app.button('[data-action="toggle-tag-picker"]').click();
    app.button('[data-tag-kind="theme"][data-tag-id="23"]').click();
    expect(resumeCard()).not.toBeNull();

    app.button('nav [data-screen="import"]').click();
    app.button('[data-action="delete-collection"]').click();
    document.querySelector<HTMLButtonElement>('#delete-collection-dialog [data-confirm-delete]')!.click();
    await vi.waitFor(() => expect(document.querySelector('#delete-collection-dialog')).toBeNull());
    expect(app.store.get('shikimori:42')).toBeNull();

    app.button('nav [data-screen="selection"]').click();
    expect(resumeCard()).toBeNull();
    expect(app.button('[data-action="toggle-tag-picker"]').textContent).toBe('Школа');
  });
});

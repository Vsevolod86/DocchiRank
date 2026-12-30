// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBObjectStore } from 'fake-indexeddb';
import { BrowserCollectionStore } from '../../storage/collection-store';
import { BrowserSelectionStore } from '../../storage/selection-store';
import { serializeCollectionBackup } from '../../storage/collection-backup';
import { ComparisonApp } from './comparison-app';
let app: ComparisonApp;
beforeEach(async ({ onTestFinished }) => {
  app = new ComparisonApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('сравнение реальной коллекции', () => {
  it('восстанавливает промежуточный JSON отдельной коллекцией и отклоняет повреждённый файл без потери данных', async () => {
    await app.importAndStart();
    app.button('[data-action="answer"][data-answer="tie"]').click();
    const original = app.store.get('shikimori:42')!;
    app.button('[data-screen="import"]').click();
    await app.chooseBackup('{"schemaVersion":999}', false);
    expect(app.root.querySelector('.backup-preview')).toBeNull();
    expect(app.store.get(original.id)).toEqual(original);
    const backup = serializeCollectionBackup(original);
    await app.chooseBackup(backup);
    const preview = app.root.querySelector<HTMLDialogElement>('dialog.backup-preview[open]')!;
    expect(preview.querySelector('h2')?.textContent).toContain(original.name);
    preview.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(app.root.querySelector('.backup-preview')).toBeNull();
    expect(document.activeElement).toBe(app.root.querySelector('#collection-backup'));
    expect(app.store.get(original.id)).toEqual(original);

    await app.chooseBackup(backup);
    expect(app.root.querySelector('dialog.backup-preview[open]')).not.toBeNull();
    app.button('[data-action="import-backup-copy"]').click();
    const copy = app.store.list().find((item) => item.id !== original.id)!;
    expect(copy.session).toEqual(original.session);
    expect(app.store.get(original.id)).toEqual(original);
    expect(app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left') ?? null).toBe(
      original.session!.progress.current?.leftId ?? null,
    );

    app.button('[data-screen="selection"]').click();
    vi.mocked(app.source.load).mockResolvedValue({
      media: original.media,
      profile: { ...original.profile, nickname: 'renamed-profile' },
      works: original.works.map((anime) => ({ ...anime, communityScore: 8.75 })),
      entries: original.entries,
    });
    app.button('[data-action="refresh"]').click();
    await vi.waitFor(() => expect(app.root.querySelector('[data-action="cancel-import"]')).toBeNull());
    expect(app.store.get(copy.id)).toMatchObject({
      name: copy.name,
      profile: { nickname: 'renamed-profile' },
      session: original.session,
    });
    expect(app.store.get(copy.id)!.works[0]!.communityScore).toBe(8.75);
    expect(app.store.get(original.id)).toEqual(original);
  });

  it('продолжает существующую коллекцию, если быстрый указатель ссылается на отсутствующий ID', async () => {
    await app.importAndStart();
    const original = app.store.get('shikimori:42')!;
    const selections = new BrowserSelectionStore(app.storage);
    selections.set({ ...selections.get()!, collectionId: 'missing' });
    await app.startApp();
    app.button('[data-action="resume-selection"]').click();
    expect(app.store.get(original.id)!.session).toEqual(original.session);
    expect(app.root.querySelector('[data-comparison-left]')?.getAttribute('data-comparison-left')).toBe(
      original.session!.progress.current!.leftId,
    );
    expect(selections.get()!.collectionId).toBe(original.id);
  });

  it('не перечисляет сохранения при ответе и переключении истории', async () => {
    await app.importAndStart();
    await app.persisted;
    const list = vi.spyOn(app.store, 'list');
    const summaries = vi.spyOn(app.store, 'listSummaries');
    const history = () => app.root.querySelector<HTMLElement>('#panel-history-options')!;
    const toggle = () => app.button('[data-panel-group="history"]').click();
    const wasHidden = history().hidden;
    toggle();
    expect(history().hidden).toBe(!wasHidden);
    toggle();
    expect(history().hidden).toBe(wasHidden);
    expect(list).not.toHaveBeenCalled();
    expect(summaries).not.toHaveBeenCalled();

    app.button('[data-action="answer"][data-answer="left"]').click();
    await app.persisted;
    expect(app.store.get('shikimori:42')!.session!.history).toHaveLength(1);
    expect(list).not.toHaveBeenCalled();
    expect(summaries).not.toHaveBeenCalled();

    app.button('[data-screen="import"]').click();
    expect(summaries).toHaveBeenCalledOnce();
    expect(list).not.toHaveBeenCalled();
  });

  it('оставляет прогресс в памяти и сообщает об отказе записи, сохраняя предыдущую постоянную сессию', async () => {
    await app.importAndStart();
    await app.persisted;
    const saved = app.store.get('shikimori:42')!.session!;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    app.button('[data-action="answer"][data-answer="left"]').click();
    expect(app.store.get('shikimori:42')!.session!.progress.comparisonCount).toBe(saved.progress.comparisonCount + 1);
    await vi.waitFor(() =>
      expect(app.root.querySelector('#selection-save-error')!.textContent).toContain('Не удалось сохранить'),
    );
    expect((await BrowserCollectionStore.open(app.database)).get('shikimori:42')!.session).toEqual(saved);
  });

  it('показывает конфликт в наборе и сохраняет возможность экспортировать локальные изменения', async () => {
    await app.importAndStart();
    await app.persisted;
    const otherTab = await BrowserCollectionStore.open(app.database);
    const remote = otherTab.get('shikimori:42')!;
    remote.selectedIds = ['5114'];
    expect(await otherTab.set(remote)).toBe('saved');

    app.button('[data-screen="selection"]').click();
    app.root.querySelector<HTMLInputElement>('input[name="anime"][value="5114"]')!.click();
    await vi.waitFor(() =>
      expect(app.root.querySelector('#selection-save-error')!.textContent).toContain('в другой вкладке'),
    );
    expect(app.button('#export-unsaved-collection').hidden).toBe(false);
    expect(app.store.get(remote.id)!.selectedIds).not.toContain('5114');
    expect((await BrowserCollectionStore.open(app.database)).get(remote.id)!.selectedIds).toEqual(['5114']);
  });
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIST_FIXTURE } from './list-fixture';
import type { SourceSnapshot } from '../../entities/collection/list';
import { createCollection } from '../../entities/collection/collection';
import { parseCollectionBackup, serializeCollectionBackup } from '../../storage/collection-backup';
import type { ListMetadataSource } from '../../integrations/list-source';
import { demoSource } from '../../integrations/demo';
import { ImportError } from '../../integrations/shikimori/api-data';
import { BrowserSelectionStore } from '../../storage/selection-store';
import { MemoryCollectionStore } from '../../storage/collection-store';
import { mountApp } from '../mount-app';

let root: HTMLElement;
let dispose: ReturnType<typeof mountApp> | undefined;
let selections: BrowserSelectionStore;
let store: MemoryCollectionStore;
let source: ListMetadataSource;

beforeEach(() => {
    const values = new Map<string, string>();
    selections = new BrowserSelectionStore({ getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } });
    source = {
        load: vi.fn(async () => profileSnapshot()),
        lookupProfile: vi.fn(async () => profileSnapshot().profile),
        loadExport: vi.fn(),
        enrich: vi.fn(async snapshot => ({ snapshot, matched: snapshot.entries.length, error: null })),
    };
    startApp();
});

afterEach(async () => {
    await dispose?.();
    dispose = undefined;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

describe('карточки импорта и восстановление выбора', () => {
    it('отменяет запрос при закрытии и игнорирует запоздалый ответ после повторного подключения', async () => {
        let finish!: (snapshot: SourceSnapshot) => void;
        vi.mocked(source.load).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const save = vi.spyOn(store, 'set');
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        const request = vi.mocked(source.load).mock.calls[0]![1]!;
        await dispose!();
        expect(request.signal?.aborted).toBe(true);
        dispose = mountApp(root, { demo: demoSource, shikimori: source }, store, selections);
        request.onProfileVerified?.(profileSnapshot().profile);
        finish(profileSnapshot());
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(save).not.toHaveBeenCalled();
        expect(root.querySelector('#profile-form')).not.toBeNull();
        button('[data-action="load-demo"]').click();
        await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
        expect(root.querySelectorAll('.app-shell')).toHaveLength(1);
    });

    it('при закрытии дожидается начатой записи без повторного сохранения', async () => {
        let finish!: () => void;
        const pending = new Promise<void>(resolve => { finish = resolve; });
        const save = vi.spyOn(store, 'set').mockImplementationOnce(async () => { await pending; return 'saved'; });
        button('[data-action="load-demo"]').click();
        await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
        const closed = vi.fn();
        const closing = dispose!().then(closed);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(closed).not.toHaveBeenCalled();
        finish();
        await closing;
        expect(closed).toHaveBeenCalledOnce();
        expect(save).toHaveBeenCalledOnce();
    });

    it('сохраняет черновик ника при выборе другой коллекции до отправки формы', async () => {
        await startWithTwoCollections();
        const field = () => root.querySelector<HTMLInputElement>('#profile-input')!;
        const initial = field();
        initial.value = 'DraftUser';
        initial.dispatchEvent(new Event('input', { bubbles: true }));
        expect(field() === initial).toBe(true);
        chooseCollection('second');
        expect(field().value).toBe('DraftUser');
        expect(root.querySelector<HTMLSelectElement>('#resume-collection')!.value).toBe('second');
        expect(root.querySelector('.resume-panel')!.textContent).toContain('Выбрано тайтлов: 2');

        const clipboard = new DataTransfer();
        clipboard.setData('text/plain', 'https://shikimori.io/public-user/?section=stats');
        field().dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
        chooseCollection('first');
        expect(field().value).toBe('public-user');
        button('[data-action="load-demo"]').click();
        await vi.waitFor(() => expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('selection'));
        button('[data-screen="import"]').click();
        expect(field().value).toBe('public-user');
        selectImportMethod('file');
        selectImportMethod('profile');
        expect(field().value).toBe('public-user');
        field().value = '';
        field().dispatchEvent(new Event('input', { bubbles: true }));
        chooseCollection('second');
        expect(field().value).toBe('');
        expect(source.load).not.toHaveBeenCalled();
    });

    it('сохраняет выбранный JSON при смене коллекции в соседней карточке', async () => {
        await startWithTwoCollections();
        selectImportMethod('file');
        const input = root.querySelector<HTMLInputElement>('#json-input')!;
        const files = new DataTransfer();
        files.items.add(new File(['[]'], 'public-user_animes.json'));
        input.files = files.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        chooseCollection('second');
        expect(root.querySelector<HTMLInputElement>('#json-input')!.files?.[0]).toBe(files.files[0]);
        expect(root.querySelector<HTMLSelectElement>('#resume-collection')!.value).toBe('second');
    });

    it('остаётся на импорте до проверки ника, затем показывает прогресс загрузки набора', async () => {
        selectImportMethod('profile');
        let complete!: (snapshot: SourceSnapshot) => void;
        let progress: Parameters<ListMetadataSource['load']>[1];
        vi.mocked(source.load).mockImplementation((_input, options) => {
            progress = options;
            return new Promise(resolve => { complete = resolve; });
        });
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'https://shikimori.io/public-user/?section=stats#profile';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('import');
        const status = root.querySelector<HTMLElement>('#profile-form [role="status"]')!;
        expect(status.hidden).toBe(true);
        expect(root.querySelector('[data-action="cancel-import"]')).toBeNull();
        expect(button('[data-screen="selection"]').disabled).toBe(true);
        const submit = button('#profile-form [type="submit"]');
        expect(submit.disabled).toBe(true);
        expect(submit.textContent).toBe('Проверка ника…');
        const pending = root.querySelector<HTMLInputElement>('#profile-input')!;
        expect(pending.disabled).toBe(true);
        pending.value = 'other-user';
        pending.dispatchEvent(new Event('input', { bubbles: true }));
        expect(source.load).toHaveBeenCalledTimes(1);
        expect(source.load).toHaveBeenCalledWith('public-user', expect.objectContaining({ media: 'anime' }));
        progress!.onProgress!({ stage: 'waiting', loaded: 0, waitSeconds: 2 });
        expect(status.hidden).toBe(false);
        progress!.onProgress!({ stage: 'profile', loaded: 0 });
        expect(status.hidden).toBe(true);
        progress!.onProfileVerified!(profileSnapshot().profile);
        expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('selection');
        expect(root.querySelectorAll('.import-card')).toHaveLength(0);
        expect(root.querySelector('h1')!.textContent).toBe('Готовим список аниме');
        expect(root.querySelector('.collection-owner')?.textContent).toBe('public-user');
        expect(source.load).toHaveBeenCalledWith('public-user', expect.anything());
        expect(button('[data-action="cancel-import"]').disabled).toBe(false);
        expect(selections.get()).toBeNull();
        expect(store.get('shikimori:42')).toBeNull();
        progress!.onProgress!({ stage: 'entries', loaded: 50 });
        expect(root.querySelector('#import-status')!.textContent).toContain('50');
        const language = root.querySelector<HTMLSelectElement>('[data-locale]')!;
        language.value = 'en';
        language.dispatchEvent(new Event('change', { bubbles: true }));
        expect(root.querySelector('#import-status')!.textContent).toBe('Loading list. Entries received: 50.');
        expect(source.load).toHaveBeenCalledTimes(1);
        language.value = 'ru';
        language.dispatchEvent(new Event('change', { bubbles: true }));
        complete(profileSnapshot());
        await vi.waitFor(() => { expect(root.querySelector('[data-action="cancel-import"]')).toBeNull(); });
        expect(root.querySelectorAll('.anime-choice')).toHaveLength(5);
        expect(store.get('shikimori:42')!.entries).toHaveLength(6);
        expect(store.get('shikimori:42')!.works[0]!.coverUrl).toContain('/covers/5114.jpg');
        expect(source.enrich).not.toHaveBeenCalled();
    });

    it('обновляет популярность при повторной загрузке списка с активным фильтром', async () => {
        const snapshot = profileSnapshot();
        snapshot.works[0]!.completedCount = 70_000;
        vi.mocked(source.load).mockResolvedValueOnce(snapshot);
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        await vi.waitFor(() => expect(root.querySelector('[data-panel-group="popularity"]')).not.toBeNull());
        button('[data-panel-group="popularity"]').click();
        button('[data-filter-value="medium"]').click();
        expect(root.querySelector<HTMLElement>('.anime-choice')?.dataset.anime).toBe('5114');

        const updated = profileSnapshot();
        updated.works[0]!.completedCount = 150_000;
        updated.works[1]!.completedCount = 70_000;
        vi.mocked(source.load).mockResolvedValueOnce(updated);
        button('[data-action="refresh"]').click();
        await vi.waitFor(() => expect(root.querySelector<HTMLElement>('.anime-choice')?.dataset.anime).toBe('9253'));
        expect(root.querySelectorAll('.anime-choice')).toHaveLength(1);
    });

    it('показывает отсутствие профиля в диалоге и после закрытия возвращает фокус к нику', async () => {
        vi.mocked(source.load).mockRejectedValueOnce(new ImportError('not-found', { key: 'notFound' }));
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'missing';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();

        const dialogSelector = '.profile-not-found-dialog';
        await vi.waitFor(() => expect(document.querySelector(`${dialogSelector}[open] p`)?.innerHTML)
            .toBe('Профиль не найден или недоступен.<br>Проверь ник.'));
        expect(root.querySelector('#profile-form [role="alert"]')).toBeNull();
        expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('import');
        expect(button('[data-screen="selection"]').disabled).toBe(true);
        expect(button('#profile-form [type="submit"]').disabled).toBe(false);
        expect(selections.get()).toBeNull();

        const language = root.querySelector<HTMLSelectElement>('[data-locale]')!;
        language.value = 'en';
        language.dispatchEvent(new Event('change', { bubbles: true }));
        expect(document.querySelector(`${dialogSelector} p`)?.textContent).toContain('Profile not found');
        language.value = 'ru';
        language.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector<HTMLButtonElement>(`${dialogSelector} button`)!.click();
        await vi.waitFor(() => expect(document.querySelector(dialogSelector)).toBeNull());
        const field = root.querySelector<HTMLInputElement>('#profile-input')!;
        expect(document.activeElement).toBe(field);
        expect(field.value).toBe('missing');

        field.value = 'public-user';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        await vi.waitFor(() => expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('selection'));
        expect(document.querySelector(dialogSelector)).toBeNull();
    });

    it('восстанавливает места из комментариев JSON и сохраняет их после подгрузки и перезапуска', async () => {
        selectImportMethod('file');
        const content = JSON.stringify(['Личная заметка\nDocchiRank: 7;', 'DocchiRank: 1;', 'DocchiRank: -;'].map((text, i) => ({
            target_id: i + 1, target_type: 'Anime', target_title: 'Тайтл ' + i,
            status: 'completed', score: i === 1 ? 10 : 8, text,
        })));
        const files = new DataTransfer();
        files.items.add(new File([content], 'public-user_animes.json'));
        root.querySelector<HTMLInputElement>('#json-input')!.files = files.files;
        root.querySelector<HTMLFormElement>('#json-import-form')!.requestSubmit();
        await vi.waitFor(() => {
            expect(source.enrich).toHaveBeenCalledOnce();
            expect(button('[data-action="start-comparison"]').disabled).toBe(false);
        });
        expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('selection');
        expect(root.querySelector('[name="comparison-scenario"][value="resume"]:checked')).not.toBeNull();
        expect(root.querySelector('#import-status')!.textContent).toContain('Рейтинг восстановлен');
        expect(store.get('shikimori-json:public-user_animes.json')!.orderedIds).toEqual(['2', '1']);
        button('[data-action="start-comparison"]').click();
        expect(Array.from(root.querySelectorAll('.result-score-badge'), badge => badge.textContent)).toEqual(['10', '8']);
        startApp(store);
        button('[data-action="resume-selection"]').click();
        expect(Array.from(root.querySelectorAll<HTMLElement>('[data-ordered-id]'), row => row.dataset.orderedId)).toEqual(['2', '1']);
    });

    it('при обновлении добавляет места из комментариев к уже отмеченному набору', async () => {
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        await vi.waitFor(() => expect(root.querySelectorAll('.anime-choice')).toHaveLength(5));
        root.querySelector<HTMLElement>('[data-anime="5114"]')!.click();
        const incoming = profileSnapshot();
        incoming.entries[1]!.originalRank = 2;
        incoming.entries[2]!.originalRank = 1;
        vi.mocked(source.load).mockResolvedValueOnce(incoming);
        button('[data-action="refresh"]').click();
        await vi.waitFor(() => expect(button('[data-screen="result"]').disabled).toBe(false));
        const restored = store.get('shikimori:42')!;
        expect(restored.orderedIds).toEqual(['1', '9253']);
        expect(restored.selectedIds).toEqual(['1', '9253', '5114']);
        expect(restored.ratingSetIds).toEqual(restored.orderedIds);
        button('[data-action="start-comparison"]').click();
        expect(store.get('shikimori:42')!.session!.input.pending).toEqual(['5114']);
    });

    it('оставляет обычный набор, если все места повторяются', async () => {
        const snapshot = profileSnapshot();
        snapshot.entries[0]!.originalRank = snapshot.entries[1]!.originalRank = 1;
        vi.mocked(source.load).mockResolvedValue(snapshot);
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        await vi.waitFor(() => expect(root.querySelector('[name="comparison-scenario"][value="new"]:checked')).not.toBeNull());
        expect(store.get('shikimori:42')!.session).toBeNull();
        expect(button('[data-screen="result"]').disabled).toBe(true);
    });

    it.each([
        { targetType: 'Anime', fileName: 'public-user_animes.json', collectionId: 'shikimori-json:public-user_animes.json', catalog: 'animes' },
        { targetType: 'Manga', fileName: 'public-user_mangas.json', collectionId: 'manga:shikimori-json:public-user_mangas.json', catalog: 'mangas' },
    ])('сохраняет список $targetType из JSON при сбое подгрузки метаданных', async ({ targetType, fileName, collectionId, catalog }) => {
        vi.mocked(source.enrich).mockRejectedValue(new Error('Недоступно'));
        selectImportMethod('file');
        const input = root.querySelector<HTMLInputElement>('#json-input')!;
        const content = JSON.stringify([{ target_id: 5114, target_type: targetType, target_title: 'Fullmetal Alchemist', status: 'completed', score: 9 }]);
        const files = new DataTransfer();
        files.items.add(new File([content], fileName));
        input.files = files.files;
        root.querySelector<HTMLFormElement>('#json-import-form')!.requestSubmit();
        await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toContain('Не удалось подгрузить'));
        expect(store.get(collectionId)!.entries[0]).toMatchObject({ workId: '5114', originalScore: 9 });
        expect(store.get(collectionId)!.works[0]!.url).toBe(`https://shikimori.io/${catalog}/5114`);
        expect(root.querySelector('#panel-popularity-options input')).toBeNull();
        expect(selections.get()).toEqual({ collectionId });
        expect(root.querySelectorAll('.anime-choice')).toHaveLength(targetType === 'Anime' ? 0 : 1);
        button('[data-action="reset-filters"]').click();
        expect(root.querySelectorAll('.anime-choice')).toHaveLength(1);
        expect(source.load).not.toHaveBeenCalled();
    });

    it('после отказа оставляет ошибку на этапе набора и повторяет загрузку без возврата к форме', async () => {
        selectImportMethod('profile');
        vi.mocked(source.load).mockImplementation(async (_input, options) => {
            options?.onProfileVerified?.(profileSnapshot().profile);
            throw new ImportError('forbidden', { key: 'listForbidden' });
        });
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        await vi.waitFor(() => { expect(root.querySelector('[data-action="retry-list-import"]')).not.toBeNull(); });
        expect(root.querySelector('[aria-current="step"]')!.getAttribute('data-screen')).toBe('selection');
        expect(root.querySelector('[role="alert"]')!.textContent).toContain('Список закрыт');
        expect(selections.get()).toBeNull();
        vi.mocked(source.load).mockResolvedValue(profileSnapshot());
        button('[data-action="retry-list-import"]').click();
        await vi.waitFor(() => { expect(root.querySelectorAll('.anime-choice')).toHaveLength(5); });
        expect(source.load).toHaveBeenLastCalledWith('public-user', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    });

    it('при отмене загрузки другого профиля возвращает прежний набор и не меняет его кэш', async () => {
        const snapshot = profileSnapshot();
        await store.set(createCollection(snapshot, ['5114'], 'shikimori:42'));
        startApp(store);
        button('[data-action="resume-selection"]').click();
        await vi.waitFor(() => expect(selections.get()?.collectionId).toBe('shikimori:42'));
        const saved = selections.get();
        button('[data-screen="import"]').click();
        selectImportMethod('profile');
        vi.mocked(source.load).mockImplementation((_input, options) => new Promise((_resolve, reject) => {
            options?.onProfileVerified?.({ ...snapshot.profile, nickname: 'other-user' });
            options!.signal!.addEventListener('abort', () => reject(new ImportError('cancelled', { key: 'cancelled' })), { once: true });
        }));
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'other-user';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        expect(root.querySelectorAll('.anime-choice')).toHaveLength(0);
        button('[data-action="cancel-import"]').click();
        await vi.waitFor(() => { expect(root.querySelectorAll('.anime-choice')).toHaveLength(5); });
        expect(root.querySelector('.collection-owner')!.textContent).toBe('public-user');
        expect(store.get('shikimori:42')!.selectedIds).toEqual(['5114']);
        expect(selections.get()).toEqual(saved);
    });

    it('удаляет выбранное сохранение после подтверждения и обновляет продолжение', async () => {
        const snapshot = profileSnapshot();
        await store.set(createCollection(snapshot, ['5114'], 'keep'));
        await store.set({ ...createCollection(snapshot, ['9253'], 'remove'), name: 'Старый рейтинг' });
        expect(selections.set({ collectionId: 'remove' })).toBe(true);
        startApp(store);
        button('[data-action="resume-selection"]').click();
        button('[data-screen="import"]').click();
        const openDeletion = () => button('[data-action="delete-collection"]').click();
        const dialog = () => document.querySelector<HTMLDialogElement>('#delete-collection-dialog');
        const confirm = () => dialog()!.querySelector<HTMLButtonElement>('[data-confirm-delete]')!.click();

        openDeletion();
        expect(dialog()?.open).toBe(true);
        expect(dialog()?.querySelector('h2')?.textContent).toContain('Старый рейтинг');
        dialog()!.querySelector<HTMLButtonElement>('button')!.click();
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(store.get('remove')?.selectedIds).toEqual(['9253']);

        openDeletion();
        vi.spyOn(store, 'remove').mockResolvedValueOnce('failed');
        confirm();
        const feedback = dialog()!.querySelector<HTMLElement>('[role="alert"]')!;
        await vi.waitFor(() => expect(feedback.hidden).toBe(false));
        const language = root.querySelector<HTMLSelectElement>('[data-locale]')!;
        language.value = 'en';
        language.dispatchEvent(new Event('change', { bubbles: true }));
        expect(feedback.textContent).toContain('Could not delete');
        language.value = 'ru';
        language.dispatchEvent(new Event('change', { bubbles: true }));
        confirm();
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(store.get('remove')).toBeNull();
        expect(store.get('keep')?.selectedIds).toEqual(['5114']);
        expect(selections.get()?.collectionId).toBe('keep');
        expect(button('[data-screen="selection"]').disabled).toBe(true);
        expect(button('[data-action="resume-selection"]').disabled).toBe(false);

        openDeletion();
        confirm();
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(root.querySelector('[data-action="delete-collection"]')).toBeNull();
        expect(button('[data-action="resume-selection"]').disabled).toBe(true);
        expect(selections.get()).toBeNull();
    });

    it('показывает совет о первом наборе один раз, после демонстрации', async () => {
        localStorage.removeItem('docchirank.first-selection-notice-seen');
        await store.set(createCollection(profileSnapshot(), ['5114'], 'first-selection'));
        startApp(store);
        button('[data-action="load-demo"]').click();
        await vi.waitFor(() => expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('selection'));
        expect(document.querySelector('#first-selection-notice')).toBeNull();

        button('[data-screen="import"]').click();
        button('[data-action="resume-selection"]').click();
        const notice = document.querySelector<HTMLDialogElement>('#first-selection-notice[open]')!;
        expect(notice.textContent).toContain('до 50 аниме');
        notice.querySelector('button')!.click();
        await vi.waitFor(() => expect(document.querySelector('#first-selection-notice')).toBeNull());

        startApp(store);
        button('[data-action="resume-selection"]').click();
        expect(document.querySelector('#first-selection-notice')).toBeNull();
    });

    it('всегда показывает продолжение и переключает способ импорта в одной карточке, сохраняя введённый ник', () => {
        expect(Array.from(root.querySelectorAll('.import-card h2'), heading => heading.textContent)).toEqual(['Демонстрация', 'Список Shikimori', 'Продолжить']);
        expect(button('[data-action="resume-selection"]').disabled).toBe(true);
        const method = root.querySelector<HTMLSelectElement>('#import-method')!;
        expect(method.value).toBe('profile');
        expect(Array.from(method.options, option => option.value)).toEqual(['profile', 'file']);
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
        selectImportMethod('file');
        expect(root.querySelector('#json-import-form')).not.toBeNull();
        expect(root.querySelector('#profile-form')).toBeNull();
        selectImportMethod('profile');
        expect(root.querySelector<HTMLInputElement>('#profile-input')!.value).toBe('public-user');
    });

    it('восстанавливает выбор без сети и сохраняет раздельный прогресс списков и демонстрации', async () => {
        selectImportMethod('profile');
        root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        await vi.waitFor(() => { expect(root.querySelectorAll('.anime-choice')).toHaveLength(5); });
        root.querySelector<HTMLElement>('[data-anime="5114"]')!.click();
        await vi.waitFor(() => expect(store.get('shikimori:42')!.selectedIds).toEqual(['5114']));
        const saved = selections.get();

        const refreshed = profileSnapshot();
        refreshed.entries[0]!.originalScore = 7;
        refreshed.works[0]!.coverUrl = 'https://shikimori.io/covers/updated.jpg';
        vi.mocked(source.load).mockResolvedValue(refreshed);
        vi.mocked(source.enrich).mockClear();
        startApp(store);
        expect(button('[data-action="resume-selection"]').disabled).toBe(false);
        button('[data-action="resume-selection"]').click();
        await vi.waitFor(() => { expect(root.querySelector('[data-action="cancel-import"]')).toBeNull(); });
        expect(root.querySelectorAll('input[name="anime"]:checked')).toHaveLength(1);
        expect(store.get('shikimori:42')!.entries[0]!.originalScore).toBe(9);
        const header = root.querySelector('.collection-summary')!;
        expect(header.textContent).toContain('public-user');
        expect(header.textContent).toContain('Набор восстановлен.');
        expect(header.textContent).not.toContain('Выбрано тайтлов:');
        expect(header.querySelector('[data-action="refresh"]')!.getAttribute('title')).toBe('Обновить список');
        expect(source.load).toHaveBeenCalledTimes(1);
        expect(source.enrich).not.toHaveBeenCalled();
        button('[data-action="refresh"]').click();
        await vi.waitFor(() => expect(store.get('shikimori:42')!.entries[0]!.originalScore).toBe(7));
        expect(store.get('shikimori:42')!.works[0]!.coverUrl).toBe('https://shikimori.io/covers/updated.jpg');
        expect(store.get('shikimori:42')!.selectedIds).toEqual(['5114']);
        expect(source.enrich).not.toHaveBeenCalled();
        button('[data-screen="import"]').click();
        button('[data-action="load-demo"]').click();
        await vi.waitFor(() => { expect(root.querySelectorAll('input[name="anime"]:checked')).toHaveLength(9); });
        const demo = store.get('demo')!;
        expect(demo.works.map(anime => anime.id)).toEqual(['5114', '32281', '199', '16498', '25777', '20583', '2167', '2001', '20']);
        expect(demo.works.every(anime => anime.coverUrl && anime.communityScore !== null)).toBe(true);
        expect(demo.entries.every(entry => entry.status === 'completed')).toBe(true);
        button('[data-action="start-comparison"]').click();
        expect(root.querySelector('[aria-current="step"]')?.getAttribute('data-screen')).toBe('comparison');
        expect(root.querySelectorAll('.nav-step')).toHaveLength(5);
        const input = store.get('demo')!.session!.input;
        expect(input.pending).toEqual(demo.selectedIds);
        button('.nav-step[data-screen="selection"]').click();
        button('[data-action="select-all"]').click();
        expect(selections.get()).toEqual(saved);

        const manga = profileSnapshot();
        manga.media = 'manga';
        manga.works = [{ ...manga.works[0]!, name: 'Novel', russian: 'Ранобэ', kind: 'light_novel', url: 'https://shikimori.io/ranobe/5114' }];
        manga.entries = [{ ...manga.entries[0]!, status: 'watching' }];
        vi.mocked(source.load).mockImplementation(async (_input, options) => {
            options?.onProfileVerified?.(manga.profile);
            return manga;
        });
        button('[data-screen="import"]').click();
        const media = root.querySelector<HTMLSelectElement>('#import-media')!;
        media.value = 'manga';
        media.dispatchEvent(new Event('change', { bubbles: true }));
        root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
        expect(root.querySelector('h1')?.textContent).toBe('Готовим список манги и ранобэ');
        expect(source.load).toHaveBeenLastCalledWith('public-user', expect.objectContaining({ media: 'manga' }));
        const mangaId = 'manga:shikimori:42';
        await vi.waitFor(() => expect(selections.get()?.collectionId).toBe(mangaId));
        expect(store.get('shikimori:42')!.selectedIds).toEqual(['5114']);
        expect(store.get(mangaId)!.selectedIds).toEqual([]);
        expect(parseCollectionBackup(serializeCollectionBackup(store.get(mangaId)!))).toMatchObject({ media: 'manga' });
        expect(root.querySelector('[data-filter-value="light_novel"]')).not.toBeNull();
        expect(root.querySelector('[data-filter-value="movie"]')).toBeNull();
        button('[data-action="refresh"]').click();
        expect(source.load).toHaveBeenLastCalledWith('public-user', expect.objectContaining({ media: 'manga' }));
        await vi.waitFor(() => expect(root.querySelector('[data-action="refresh"]')).not.toBeNull());
    });
});

/** Создаёт новый экземпляр приложения с переданным хранилищем коллекций. */
function startApp(collections = new MemoryCollectionStore()): void {
    void dispose?.();
    document.body.innerHTML = '<div id="app"></div>';
    root = document.querySelector<HTMLElement>('#app')!;
    store = collections;
    dispose = mountApp(root, { demo: demoSource, shikimori: source }, store, selections);
}

async function startWithTwoCollections(): Promise<void> {
    await store.set(createCollection(profileSnapshot(), ['5114'], 'first'));
    await store.set(createCollection(profileSnapshot(), ['5114', '9253'], 'second'));
    startApp(store);
}

function chooseCollection(id: string): void {
    const select = root.querySelector<HTMLSelectElement>('#resume-collection')!;
    select.value = id;
    select.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Выбирает способ импорта через нативный список. */
function selectImportMethod(method: string): void {
    const select = root.querySelector<HTMLSelectElement>('#import-method')!;
    select.value = method;
    select.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Находит кнопку после возможной перерисовки интерфейса. */
function button(selector: string): HTMLButtonElement {
    return root.querySelector<HTMLButtonElement>(selector)!;
}

/** Создаёт профиль с полным списком для проверки повторной загрузки личных полей. */
function profileSnapshot(): SourceSnapshot {
    const snapshot = structuredClone(LIST_FIXTURE);
    snapshot.works = snapshot.works.map(anime => ({ ...anime, coverUrl: `https://shikimori.io/covers/${anime.id}.jpg` }));
    snapshot.profile = { id: '42', nickname: 'public-user', url: 'https://shikimori.io/public-user', source: 'shikimori' };
    return snapshot;
}

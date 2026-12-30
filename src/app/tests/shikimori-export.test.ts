// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportError } from '../../integrations/shikimori/api-data';
import { RatingApp } from './rating-app';
let app: RatingApp;
beforeEach(async ({ onTestFinished }) => {
  app = new RatingApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('границы оценок результата', () => {
  it('загружает свежий список и экспортирует только оценки последнего применённого набора', async () => {
    const collection = app.store.get('ratings')!;
    collection.ratingSetIds = app.ids.slice(0, 3);
    collection.selectedIds = [app.ids[3]!];
    expect(await app.store.set(collection)).toBe('saved');
    await app.startApp();
    localStorage.removeItem('docchirank.shikimori-download-notice-seen');
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:shikimori-export');
    const row = {
      target_id: Number(app.ids[0]),
      target_type: 'Anime',
      target_title: 'Аниме',
      score: 0,
      status: 'completed',
      rewatches: 2,
      episodes: 12,
      text: 'Заметка',
    };
    const untouched = { ...row, target_id: Number(app.ids[3]), score: 1 };
    app.loadExport.mockResolvedValueOnce(JSON.stringify([row, untouched]));
    const buttons = app.root.querySelectorAll<HTMLButtonElement>('[data-action="export-shikimori-json"]');
    expect([...buttons].map((button) => [button.classList.contains('primary'), button.disabled])).toEqual([
      [true, false],
      [true, false],
    ]);
    expect(app.root.querySelector('.result-actions [data-action="undo-comparison"]')).toBeNull();
    expect(app.root.querySelector('.result-actions [data-action="export-shikimori-json"]')).toBe(buttons[1]);
    let verify!: () => void;
    app.lookupProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          verify = () => resolve({ ...collection.profile, nickname: 'Ratings.User' });
        }),
    );
    buttons[1]!.click();
    await vi.waitFor(() => expect(document.querySelector('.shikimori-export-dialog[open]')).toBeTruthy());
    const dialog = document.querySelector<HTMLDialogElement>('.shikimori-export-dialog')!;
    const form = dialog.querySelector<HTMLFormElement>('#shikimori-export-file-form')!;
    const downloadButton = dialog.querySelector<HTMLButtonElement>('button[form="shikimori-export-file-form"]')!;
    const notice = dialog.querySelector<HTMLElement>('.shikimori-download-overlay')!;
    const exportLink = dialog.querySelector<HTMLAnchorElement>('#shikimori-export-source')!;
    const importLink = dialog.querySelector<HTMLAnchorElement>('#shikimori-export-import')!;
    const steps = dialog.querySelectorAll('.shikimori-export-steps > li');
    expect(dialog.querySelector('[aria-current="step"]')).toBe(steps[0]);
    expect(steps).toHaveLength(4);
    expect(exportLink.hidden || importLink.hidden).toBe(false);
    expect(exportLink.getAttribute('aria-disabled')).toBe('true');
    expect(exportLink.hasAttribute('href')).toBe(false);
    expect(importLink.hasAttribute('href')).toBe(false);
    expect(downloadButton.disabled).toBe(true);
    verify();
    const warning = form.querySelector<HTMLElement>('.shikimori-export-warning')!;
    await vi.waitFor(() => expect(downloadButton.disabled).toBe(false));
    expect(app.lookupProfile).toHaveBeenCalledWith('ratings-user', { signal: expect.any(AbortSignal) });
    expect(app.loadExport).toHaveBeenCalledExactlyOnceWith('Ratings.User', 'anime', {
      signal: expect.any(AbortSignal),
    });
    expect(exportLink.href).toBe('https://shikimori.io/Ratings.User/list_export/animes.json');
    expect(form.querySelector('details')?.open).toBe(false);
    expect(dialog.querySelector('#shikimori-export-file-status')?.textContent).toBe(
      'Список был загружен автоматически из Shikimori',
    );
    expect(form.querySelector('input')?.files?.length).toBe(0);
    expect(warning.hidden).toBe(false);
    expect(dialog.querySelector('[aria-current="step"]')).toBe(steps[2]);
    expect(Array.from(dialog.querySelectorAll('[data-complete]'))).toEqual([steps[0], steps[1]]);
    expect(Array.from(warning.querySelectorAll('li'), (item) => item.textContent)).toEqual([
      'Ковбой Бибоп',
      'Врата Штейна',
    ]);
    expect(download).not.toHaveBeenCalled();
    expect(importLink.getAttribute('aria-disabled')).toBe('true');
    expect(notice.hidden).toBe(true);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    vi.useFakeTimers();
    downloadButton.click();
    form.requestSubmit();
    expect(notice.hidden).toBe(false);
    expect(downloadButton.disabled).toBe(true);
    expect(download).not.toHaveBeenCalled();
    expect(importLink.getAttribute('aria-disabled')).toBe('true');

    await vi.advanceTimersByTimeAsync(4_999);
    expect(notice.hidden).toBe(false);
    expect(download).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(download).toHaveBeenCalledOnce();
    expect(notice.hidden).toBe(true);
    expect((download.mock.contexts[0] as HTMLAnchorElement).download).toBe('Ratings.User_animes-docchirank.json');
    const [blob] = createUrl.mock.calls[0]!;
    expect(blob).toBeInstanceOf(Blob);
    const [existing, outsideSet, ...added] = JSON.parse(await (blob as Blob).text());
    expect(existing).toEqual({ ...row, text: 'Заметка\nDocchiRank: 1;', score: app.grades()[app.ids[0]!] });
    expect(outsideSet).toEqual(untouched);
    expect(added).toHaveLength(2);
    expect(added[0]).toEqual({
      target_id: 1,
      target_type: 'Anime',
      target_title: 'Cowboy Bebop',
      target_title_ru: 'Ковбой Бибоп',
      score: app.grades()['1'],
      status: 'planned',
      episodes: 0,
      rewatches: 0,
      text: 'DocchiRank: 3;',
    });
    expect(importLink.hasAttribute('aria-disabled')).toBe(false);
    expect(importLink.href).toBe('https://shikimori.io/Ratings.User/list_imports/new');
    expect(Array.from(dialog.querySelectorAll('[aria-current="step"]'))).toEqual([steps[3]]);
    expect(Array.from(dialog.querySelectorAll('[data-complete]'))).toEqual([steps[0], steps[1], steps[2]]);
    expect(localStorage.getItem('docchirank.shikimori-download-notice-seen')).toBe('1');
    const language = app.root.querySelector<HTMLSelectElement>('[data-locale]')!;
    const nickname = dialog.querySelector<HTMLInputElement>('#shikimori-export-nickname')!;
    nickname.setSelectionRange(1, 4);
    language.value = 'en';
    language.dispatchEvent(new Event('change', { bubbles: true }));
    expect(dialog.querySelector('#shikimori-export-download-status')?.textContent).toContain('Scores changed:');
    expect([nickname.selectionStart, nickname.selectionEnd]).toEqual([1, 4]);
    expect(download).toHaveBeenCalledOnce();
    language.value = 'ru';
    language.dispatchEvent(new Event('change', { bubbles: true }));

    const ranks = dialog.querySelector<HTMLInputElement>('#export-ranks')!;
    expect(ranks.checked).toBe(true);
    ranks.click();
    downloadButton.click();
    expect(JSON.parse(await (createUrl.mock.calls[1]![0] as Blob).text())[0].text).toBe(row.text);
    expect(notice.hidden).toBe(true);
    expect(download).toHaveBeenCalledTimes(2);

    random.mockReturnValue(0.199);
    downloadButton.click();
    expect(notice.hidden).toBe(false);
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(dialog.open).toBe(false);
    await vi.runOnlyPendingTimersAsync();
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('закрывает окно сохранения в Shikimori крестиком в заголовке', async () => {
    app.button('[data-action="export-shikimori-json"]').click();
    await vi.waitFor(() => expect(document.querySelector('.shikimori-export-dialog[open]')).toBeTruthy());
    const dialog = document.querySelector<HTMLDialogElement>('.shikimori-export-dialog')!;
    const close = dialog.querySelector<HTMLButtonElement>('header [data-close-export]')!;
    expect(close.getAttribute('aria-label')).toBe('Закрыть');
    expect(close.querySelector('svg')).not.toBeNull();
    expect(dialog.querySelector('footer')).toBeNull();
    close.click();
    expect(dialog.open).toBe(false);
  });

  it('при сетевом отказе открывает ручной выбор и готовит выбранный JSON', async () => {
    app.loadExport.mockRejectedValueOnce(new ImportError('network', { key: 'network' }));
    app.button('[data-action="export-shikimori-json"]').click();
    await vi.waitFor(() => expect(document.querySelector('.shikimori-export-dialog[open]')).toBeTruthy());
    const dialog = document.querySelector<HTMLDialogElement>('.shikimori-export-dialog')!;
    const manual = dialog.querySelector('details')!;
    const input = manual.querySelector<HTMLInputElement>('[type="file"]')!;
    const downloadButton = dialog.querySelector<HTMLButtonElement>('button[form="shikimori-export-file-form"]')!;
    await vi.waitFor(() => expect(manual.open).toBe(true));
    expect(downloadButton.disabled).toBe(true);

    const files = new DataTransfer();
    files.items.add(new File(['[]'], 'backup_animes.json'));
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(downloadButton.disabled).toBe(false));
    expect(dialog.querySelector('[aria-current="step"]')?.textContent).toContain('Скачать обновлённые оценки');
    expect(dialog.querySelector('#shikimori-export-file-status')?.hasAttribute('hidden')).toBe(true);
  });

  it('при смене ника отменяет загрузку и не готовит поздний ответ прежнего профиля', async () => {
    let finishExport!: (contents: string) => void;
    app.loadExport.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishExport = resolve;
        }),
    );
    app.button('[data-action="export-shikimori-json"]').click();
    await vi.waitFor(() => expect(document.querySelector('.shikimori-export-dialog[open]')).toBeTruthy());
    const form = document.querySelector<HTMLFormElement>('#shikimori-export-profile-form')!;
    const link = document.querySelector<HTMLAnchorElement>('#shikimori-export-source')!;
    const input = form.querySelector('input')!;
    await vi.waitFor(() => expect(app.loadExport).toHaveBeenCalledOnce());
    expect(link.hasAttribute('href')).toBe(true);
    const signal = app.loadExport.mock.calls[0]![2]!.signal!;
    const steps = form.closest('ol')!;
    expect(steps.querySelector('[aria-current="step"]')).toBe(steps.children[1]);

    app.lookupProfile.mockRejectedValueOnce(new ImportError('not-found', { key: 'notFound' }));
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', 'https://shikimori.io/missing/');
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
    expect(input.value).toBe('missing');
    expect(signal.aborted).toBe(true);
    finishExport('[]');
    expect(link.hidden).toBe(false);
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(steps.querySelector('[aria-current="step"]')).toBe(steps.children[0]);
    form.requestSubmit();
    await vi.waitFor(() =>
      expect(form.querySelector('[role="status"]')?.textContent).toBe(
        'Профиль не найден или недоступен.\nПроверь ник.',
      ),
    );
    expect(app.lookupProfile).toHaveBeenLastCalledWith('missing', { signal: expect.any(AbortSignal) });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(link.hasAttribute('href')).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('button[form="shikimori-export-file-form"]')!.disabled).toBe(true);
  });
});

import { INTERFACE_TIMING } from '../../config/interface';
import { tagRanking } from '../../entities/collection/genres';
import type { Collection, Score } from '../../entities/collection/model';
import type { ListMetadataSource } from '../../integrations/list-source';
import { parseProfileInput, SHIKIMORI_ORIGIN, shikimoriExportPath } from '../../integrations/shikimori-data';
import { updateShikimoriExport } from '../../integrations/shikimori-json';
import { downloadJson } from '../../shared/lib/download';
import { renderButton } from '../../shared/ui/button';
import { renderDialogHeader, showTemporaryDialog } from '../../shared/ui/dialog';
import { renderFormField } from '../../shared/ui/form-field';
import { renderInput } from '../../shared/ui/input';
import { renderStatusMessage } from '../../shared/ui/status-message';
import { normalizeShikimoriProfilePaste, renderShikimoriProfileField } from '../shikimori/profile-field';

const downloadNoticeKey = 'docchirank.shikimori-download-notice-seen';
let noticeShownWithoutStorage = false;

/** Подготавливает обновлённую выгрузку и ссылки для проверенного профиля. */
export function openShikimoriExportDialog(collection: Collection, grades: ReadonlyMap<string, Score>,
    source: Pick<ListMetadataSource, 'lookupProfile' | 'loadExport'>): void {
    const dialog = document.createElement('dialog');
    dialog.className = 'shikimori-export-dialog';
    dialog.setAttribute('aria-labelledby', 'shikimori-export-heading');
    const profile = collection.profile;
    const media = collection.media;
    const progress = media === 'manga' ? 'глав и томов' : 'просмотренных серий';
    const suggestedNickname = profile.source === 'shikimori' || profile.source === 'shikimori-json' ? profile.nickname : '';
    const stepStatus = '<span class="visually-hidden shikimori-export-step-status">Шаг выполнен</span>';
    dialog.innerHTML = renderDialogHeader({
        headerClass: 'shikimori-export-header', headingId: 'shikimori-export-heading',
        title: 'Сохранить оценки в Shikimori', closeLabel: 'Закрыть',
        closeAttributes: { 'data-close-export': '', title: 'Закрыть' },
        extraMarkup: '<p class="small muted">Четыре шага для синхронизации оценок:</p>',
    }) + `
    <ol class="small shikimori-export-steps" data-export-steps>
      <li aria-current="step">
        <p><strong class="shikimori-export-step-title">Проверка профиля</strong>${stepStatus}</p>
        <p>Укажи ник или ссылку на профиль Shikimori.</p>
        <form id="shikimori-export-profile-form">
          <div class="shikimori-export-profile-field">
            ${renderShikimoriProfileField({ id: 'shikimori-export-nickname', value: suggestedNickname, describedBy: 'shikimori-export-profile-status', hideLabel: true })}
            ${renderButton({ label: 'Проверить', variant: 'secondary', type: 'submit' })}
          </div>
          ${renderStatusMessage({ id: 'shikimori-export-profile-status', hidden: true })}
        </form>
      </li>
      <li>
        <p><strong class="shikimori-export-step-title">Исходный список</strong>${stepStatus}</p>
        ${renderStatusMessage({ id: 'shikimori-export-file-status', hidden: true })}
        <form id="shikimori-export-file-form">
          <details class="shikimori-export-manual">
            <summary>Загрузить исходный файл вручную</summary>
            <div class="shikimori-export-step-row">
              <div class="shikimori-export-step-copy">
                <p>Скачай список тайтлов из Shikimori в формате <strong>JSON</strong>.</p>
              </div>
              <a class="button primary" id="shikimori-export-source" role="link" aria-disabled="true" target="_blank" rel="noopener noreferrer">Скачать исходный JSON</a>
            </div>
            ${renderFormField({
                id: 'shikimori-export-input', label: 'Выбери скачанный файл', describedBy: 'shikimori-export-file-status',
                controlMarkup: attributes => renderInput({
                    type: 'file', accept: '.json,application/json', appearance: 'outlined',
                    attributes,
                }),
            })}
          </details>
          <div class="shikimori-export-warning" data-export-warning role="status" hidden>
            <p>В исходном файле нет этих тайтлов. В обновлённый файл они попадут со статусом «Запланировано» и нулём ${progress}.</p>
            <ul></ul>
          </div>
        </form>
      </li>
      <li>
        <div class="shikimori-export-step-row">
          <div class="shikimori-export-step-copy">
            <p><strong class="shikimori-export-step-title">Скачать обновлённые оценки</strong>${stepStatus}</p>
            <p class="shikimori-export-note muted">DocchiRank обрабатывает файл локально, в твоём браузере.</p>
          </div>
          ${renderButton({
        label: 'Скачать JSON', variant: 'primary', type: 'submit', disabled: true,
        form: 'shikimori-export-file-form',
    })}
        </div>
        ${tagRanking(collection) ? '' : `<div class="shikimori-export-ranks">
          <input type="checkbox" id="export-ranks" checked aria-labelledby="export-ranks-label" aria-describedby="export-ranks-hint">
          <span>
            <label id="export-ranks-label" for="export-ranks">Сохранять места в комментариях</label>&nbsp;<button
              type="button" class="export-ranks-help" aria-label="Зачем сохранять места в комментариях?"
              aria-describedby="export-ranks-tooltip" aria-controls="export-ranks-tooltip">?</button>
            <span id="export-ranks-tooltip" role="tooltip">Shikimori сохраняет оценки, но не порядок тайтлов в рейтинге. Поэтому сохранить место в Shikimori можно только в комментарии к тайтлу.</span>
          </span>
          <span id="export-ranks-hint">Не понравились пометки в комментариях? <br>Вернись сюда, убери галочку и сохрани оценки заново.</span>
        </div>`}
        ${renderStatusMessage({ id: 'shikimori-export-download-status', hidden: true })}
      </li>
      <li>
        <div class="shikimori-export-step-row">
          <div class="shikimori-export-step-copy">
            <p><strong class="shikimori-export-step-title">Импорт в Shikimori</strong>${stepStatus}</p>
            <p>Загрузи файл и выбери замену существующих записей.</p>
          </div>
          <a class="button primary" id="shikimori-export-import" role="link" aria-disabled="true" target="_blank" rel="noopener noreferrer">Загрузить в Shikimori</a>
        </div>
      </li>
    </ol>
    <div class="shikimori-download-overlay" data-download-overlay hidden>
      <p class="shikimori-download-notice" role="status">Тут могла быть пятиминутная реклама глупой игры. Пять минут твои. Цени.</p>
    </div>`;

    const steps = dialog.querySelectorAll('[data-export-steps] > li');
    const profileForm = dialog.querySelector<HTMLFormElement>('#shikimori-export-profile-form')!;
    const nickname = profileForm.querySelector('input')!;
    const verify = profileForm.querySelector('button')!;
    const profileStatus = dialog.querySelector<HTMLElement>('#shikimori-export-profile-status')!;
    const exportLink = dialog.querySelector<HTMLAnchorElement>('#shikimori-export-source')!;
    const importLink = dialog.querySelector<HTMLAnchorElement>('#shikimori-export-import')!;
    const fileForm = dialog.querySelector<HTMLFormElement>('#shikimori-export-file-form')!;
    const input = fileForm.querySelector('input')!;
    const manual = fileForm.querySelector('details')!;
    const submit = dialog.querySelector<HTMLButtonElement>('button[form="shikimori-export-file-form"]')!;
    const fileStatus = dialog.querySelector<HTMLElement>('#shikimori-export-file-status')!;
    const downloadStatus = dialog.querySelector<HTMLElement>('#shikimori-export-download-status')!;
    const downloadOverlay = dialog.querySelector<HTMLElement>('[data-download-overlay]')!;
    const warning = dialog.querySelector<HTMLElement>('[data-export-warning]')!;
    const missingTitles = warning.querySelector('ul')!;
    let checking: AbortController | null = null;
    let loadingSource: AbortController | null = null;
    let verifiedNickname: string | null = null;
    const ranks = dialog.querySelector<HTMLInputElement>('#export-ranks');
    let prepared: { contents: string; filename: string; result: ReturnType<typeof updateShikimoriExport> } | null = null;
    let downloadStarted = false;
    let downloadTimer: ReturnType<typeof setTimeout> | null = null;

    /** Отмечает выполненные действия и выделяет первый незавершённый шаг. */
    function updateSteps(): void {
        const completed = [verifiedNickname !== null, prepared !== null, downloadStarted, false];
        const current = completed.indexOf(false);
        setLinkTarget(exportLink, verifiedNickname === null
            ? null : SHIKIMORI_ORIGIN + shikimoriExportPath(verifiedNickname, media));
        setLinkTarget(importLink, verifiedNickname && downloadStarted
            ? `${SHIKIMORI_ORIGIN}/${encodeURIComponent(verifiedNickname)}/list_imports/new` : null);
        steps.forEach((step, index) => {
            step.toggleAttribute('data-complete', completed[index] === true);
            if (index === current) step.setAttribute('aria-current', 'step');
            else step.removeAttribute('aria-current');
        });
    }

    /** Проверяет ник и запускает загрузку исходного списка для найденного профиля. */
    async function verifyNickname(): Promise<void> {
        if (checking || verifiedNickname !== null || !nickname.value.trim()) return;
        const controller = new AbortController();
        checking = controller;
        verify.disabled = true;
        nickname.removeAttribute('aria-invalid');
        showStatus(profileStatus, 'Проверяю профиль…');
        try {
            const profileNickname = parseProfileInput(nickname.value);
            nickname.value = profileNickname;
            const account = await source.lookupProfile(profileNickname, { signal: controller.signal });
            if (controller.signal.aborted || !dialog.open) return;
            nickname.value = account.nickname;
            verifiedNickname = account.nickname;
            profileStatus.hidden = true;
            updateSteps();
            if (!input.files?.length) void loadSourceFile(account.nickname);
        } catch (error) {
            if (controller.signal.aborted || !dialog.open) return;
            nickname.setAttribute('aria-invalid', 'true');
            manual.open = true;
            showStatus(profileStatus, error instanceof Error ? error.message : 'Не удалось проверить профиль Shikimori.', true);
        } finally {
            if (checking === controller) {
                checking = null;
                verify.disabled = verifiedNickname !== null;
            }
        }
    }

    /** Скачивает актуальную выгрузку и открывает ручной выбор при отказе. */
    async function loadSourceFile(profileNickname: string): Promise<void> {
        const controller = new AbortController();
        loadingSource = controller;
        showStatus(fileStatus, 'Загружаю список из Shikimori…');
        try {
            const contents = await source.loadExport(profileNickname, media, { signal: controller.signal });
            if (controller.signal.aborted || !dialog.open) return;
            prepareContents(contents, `${profileNickname}_${media}s.json`);
            showStatus(fileStatus, 'Список был загружен автоматически из Shikimori');
        } catch {
            if (controller.signal.aborted || !dialog.open) return;
            manual.open = true;
            showStatus(fileStatus, 'Не удалось загрузить список автоматически. Выбери исходный JSON вручную.', true);
        } finally {
            if (loadingSource === controller) loadingSource = null;
        }
    }

    /** Даёт выбранному вручную файлу приоритет над автоматической загрузкой. */
    async function prepareFile(): Promise<void> {
        const file = input.files?.[0];
        if (!file) return;
        resetSource();
        try {
            const contents = await file.text();
            if (!dialog.open || input.files?.[0] !== file) return;
            prepareContents(contents, file.name);
        } catch (error) {
            if (dialog.open && input.files?.[0] === file) {
                showStatus(fileStatus, error instanceof Error ? error.message : 'Не удалось подготовить выгрузку.', true);
            }
        }
    }

    /** Проверяет исходный JSON и показывает тайтлы, которых в нём не было. */
    function prepareContents(contents: string, filename: string): void {
        const result = updateShikimoriExport(contents, grades, collection.works, media,
            ranks?.checked ? collection.orderedIds : undefined);
        prepared = { contents, filename, result };
        missingTitles.replaceChildren();
        for (const row of result.added) {
            const item = document.createElement('li');
            item.textContent = row.target_title_ru || row.target_title;
            missingTitles.append(item);
        }
        warning.hidden = !result.added.length;
        submit.disabled = false;
        updateSteps();
    }

    /** Отменяет прежнюю загрузку и снимает готовность файла после смены источника. */
    function resetSource(): void {
        loadingSource?.abort();
        loadingSource = null;
        clearPendingDownload();
        prepared = null;
        downloadStarted = false;
        submit.disabled = warning.hidden = fileStatus.hidden = downloadStatus.hidden = true;
        missingTitles.replaceChildren();
        updateSteps();
    }

    /** Скачивает подготовленный результат, если источник с тех пор не изменился. */
    function downloadPreparedFile(pending: NonNullable<typeof prepared>): void {
        if (!dialog.open || prepared !== pending) return;
        submit.disabled = false;
        const { filename, result } = pending;
        try {
            downloadJson(`${filename.replace(/\.json$/i, '')}-docchirank.json`, result.text);
            downloadStarted = true;
            updateSteps();
            showStatus(downloadStatus, `Изменено оценок: ${result.updated}. Добавлено тайтлов: ${result.added.length}.`
                + (result.skipped ? ` Не хватило места в комментариях: ${result.skipped}.` : ''));
        } catch {
            showStatus(downloadStatus, 'Не удалось начать скачивание. Попробуй ещё раз.', true);
        }
    }

    /** Убирает плашку и отменяет ожидающее скачивание при смене файла или закрытии окна. */
    function clearPendingDownload(): void {
        if (downloadTimer !== null) clearTimeout(downloadTimer);
        downloadTimer = null;
        downloadOverlay.hidden = true;
    }

    profileForm.addEventListener('paste', normalizeShikimoriProfilePaste);
    profileForm.addEventListener('submit', event => { event.preventDefault(); void verifyNickname(); });
    nickname.addEventListener('input', () => {
        checking?.abort();
        checking = null;
        verify.disabled = false;
        nickname.removeAttribute('aria-invalid');
        profileStatus.hidden = true;
        verifiedNickname = null;
        input.value = '';
        resetSource();
    });
    bindRankHelp(dialog);
    ranks?.addEventListener('change', () => {
        if (!prepared) return;
        clearPendingDownload();
        downloadStarted = false;
        downloadStatus.hidden = true;
        prepareContents(prepared.contents, prepared.filename);
    });
    input.addEventListener('change', () => { void prepareFile(); });
    fileForm.addEventListener('submit', event => {
        event.preventDefault();
        if (!dialog.open || downloadTimer !== null || !prepared) return;
        const pending = prepared;
        if (!shouldShowDownloadNotice()) {
            downloadPreparedFile(pending);
            return;
        }
        submit.disabled = true;
        downloadOverlay.hidden = false;
        downloadTimer = setTimeout(() => {
            clearPendingDownload();
            downloadPreparedFile(pending);
        }, INTERFACE_TIMING.downloadNoticeMs);
    });
    showTemporaryDialog(dialog, {
        closeButton: dialog.querySelector<HTMLButtonElement>('[data-close-export]')!,
        onClose() {
            clearPendingDownload();
            checking?.abort();
            loadingSource?.abort();
        },
    });
    void verifyNickname();
}

/** Переключает подсказку касанием независимо от фокуса и эмуляции наведения. */
function bindRankHelp(dialog: HTMLDialogElement): void {
    const help = dialog.querySelector<HTMLButtonElement>('[aria-controls="export-ranks-tooltip"]');
    if (!help) return;
    const tooltip = dialog.querySelector('#export-ranks-tooltip')!;
    help.addEventListener('pointerenter', event => {
        help.toggleAttribute('data-touch', event.pointerType !== 'mouse');
        if (event.pointerType === 'mouse') help.removeAttribute('aria-expanded');
    });
    help.addEventListener('click', () => {
        if (!help.hasAttribute('data-touch') && !window.matchMedia('(hover: none)').matches) return;
        help.setAttribute('aria-expanded', String(help.getAttribute('aria-expanded') !== 'true'));
    });
    dialog.addEventListener('pointerdown', event => {
        if (event.target !== help && event.target !== tooltip) help.removeAttribute('aria-expanded');
    });
    dialog.addEventListener('cancel', event => {
        if (help.getAttribute('aria-expanded') !== 'true') return;
        event.preventDefault();
        help.removeAttribute('aria-expanded');
    });
}

/** Включает видимую ссылку только при наличии адреса перехода. */
function setLinkTarget(link: HTMLAnchorElement, target: string | null): void {
    if (target === null) {
        link.removeAttribute('href');
        link.setAttribute('aria-disabled', 'true');
    } else {
        link.href = target;
        link.removeAttribute('aria-disabled');
    }
}

/** Показывает уведомление при первом скачивании, затем применяет вероятность повторного показа. */
function shouldShowDownloadNotice(): boolean {
    if (noticeShownWithoutStorage) return Math.random() < INTERFACE_TIMING.downloadNoticeRepeatChance;
    try {
        const storage = window.localStorage;
        if (storage.getItem(downloadNoticeKey) === '1') return Math.random() < INTERFACE_TIMING.downloadNoticeRepeatChance;
        storage.setItem(downloadNoticeKey, '1');
    } catch {
        noticeShownWithoutStorage = true;
    }
    return true;
}

/** Показывает сообщение о проверке или подготовке JSON. */
function showStatus(element: HTMLElement, message: string, error = false): void {
    element.classList.toggle('import-error', error);
    element.hidden = false;
    element.textContent = message;
}

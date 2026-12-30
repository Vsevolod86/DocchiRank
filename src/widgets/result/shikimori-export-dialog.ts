import './shikimori-export-dialog.css';
import { i18n, format } from '../../shared/i18n/i18n';
import type { Preferences } from '../../storage/preferences';
import { INTERFACE_TIMING } from '../../config/interface';
import { ShikimoriExport, type ExportSource, type PreparedExport } from '../../features/shikimori-export/shikimori-export';
import type { Collection } from '../../entities/collection/model';
import type { Score } from '../../entities/work/list-entry';
import { SHIKIMORI_ORIGIN, shikimoriExportPath } from '../../integrations/shikimori/api-data';
import { downloadJson } from '../../shared/lib/download';
import { renderButton } from '../../shared/ui/button';
import { renderDialogHeader, showTemporaryDialog } from '../../shared/ui/dialog';
import { renderFormField } from '../../shared/ui/form-field';
import { renderInput } from '../../shared/ui/input';
import { renderStatusMessage } from '../../shared/ui/status-message';
import { normalizeShikimoriProfilePaste, renderShikimoriProfileField } from '../shikimori/profile-field';

const downloadNoticeKey = 'docchirank.shikimori-download-notice-seen';

/** Подготавливает обновлённую выгрузку и ссылки для проверенного профиля. */
export function openShikimoriExportDialog(collection: Collection, grades: ReadonlyMap<string, Score>,
    source: ExportSource, signal: AbortSignal, preferences: Preferences): void {
    const operation = new ShikimoriExport(collection, grades, source, refresh);
    const dialog = document.createElement('dialog');
    dialog.className = 'shikimori-export-dialog';
    dialog.setAttribute('aria-labelledby', 'shikimori-export-heading');
    const profile = collection.profile;
    const media = collection.media;
    function markup(): string {
        const progress = media === 'manga' ? i18n.result.chaptersAndVolumesRead : i18n.result.episodesWatched;
        const suggestedNickname = profile.source === 'shikimori' || profile.source === 'shikimori-json' ? profile.nickname : '';
        const stepStatus = `<span class="visually-hidden shikimori-export-step-status">${i18n.result.stepComplete}</span>`;
        return renderDialogHeader({
            headerClass: 'shikimori-export-header', headingId: 'shikimori-export-heading',
            title: i18n.result.saveScoresToShikimori, closeLabel: i18n.common.close,
            closeAttributes: { 'data-close-export': '', title: i18n.common.close },
            extraMarkup: `<p class="small muted">${i18n.result.exportSteps}</p>`,
        }) + `
        <ol class="small shikimori-export-steps" data-export-steps>
          <li aria-current="step">
            <p><strong class="shikimori-export-step-title">${i18n.result.profileVerification}</strong>${stepStatus}</p>
            <p>${i18n.errors.invalidProfile}</p>
            <form id="shikimori-export-profile-form">
              <div class="shikimori-export-profile-field">
                ${renderShikimoriProfileField({ id: 'shikimori-export-nickname', value: suggestedNickname, describedBy: 'shikimori-export-profile-status', hideLabel: true })}
                ${renderButton({ label: i18n.result.verify, variant: 'secondary', type: 'submit' })}
              </div>
              ${renderStatusMessage({ id: 'shikimori-export-profile-status', hidden: true })}
            </form>
          </li>
          <li>
            <p><strong class="shikimori-export-step-title">${i18n.result.originalList}</strong>${stepStatus}</p>
            ${renderStatusMessage({ id: 'shikimori-export-file-status', hidden: true })}
            <form id="shikimori-export-file-form">
              <details class="shikimori-export-manual">
                <summary>${i18n.result.manualUpload}</summary>
                <div class="shikimori-export-step-row">
                  <div class="shikimori-export-step-copy">
                    <p>${i18n.result.downloadInstructions} <strong>JSON</strong>.</p>
                  </div>
                  <a class="button primary" id="shikimori-export-source" role="link" aria-disabled="true" target="_blank" rel="noopener noreferrer">${i18n.result.downloadOriginalJSON}</a>
                </div>
                ${renderFormField({
                    id: 'shikimori-export-input', label: i18n.result.chooseDownloadedFile, describedBy: 'shikimori-export-file-status',
                    controlMarkup: attributes => renderInput({
                        type: 'file', accept: '.json,application/json', appearance: 'outlined',
                        attributes,
                    }),
                })}
              </details>
              <div class="shikimori-export-warning" data-export-warning role="status" hidden>
                <p>${format(i18n.result.missingEntries, { units: progress })}</p>
                <ul></ul>
              </div>
            </form>
          </li>
          <li>
            <div class="shikimori-export-step-row">
              <div class="shikimori-export-step-copy">
                <p><strong class="shikimori-export-step-title">${i18n.result.downloadUpdatedScores}</strong>${stepStatus}</p>
                <p class="shikimori-export-note muted">${i18n.result.localProcessing}</p>
              </div>
              ${renderButton({
            label: i18n.result.downloadJSON, variant: 'primary', type: 'submit', disabled: true,
            form: 'shikimori-export-file-form',
        })}
            </div>
            ${!operation.allowRanks ? '' : `<div class="shikimori-export-ranks">
              <input type="checkbox" id="export-ranks" checked aria-labelledby="export-ranks-label" aria-describedby="export-ranks-hint">
              <span>
                <label id="export-ranks-label" for="export-ranks">${i18n.result.saveRanksInComments}</label>&nbsp;<button
                  type="button" class="export-ranks-help" aria-label="${i18n.result.whySaveRanksInComments}"
                  aria-describedby="export-ranks-tooltip" aria-controls="export-ranks-tooltip">?</button>
                <span id="export-ranks-tooltip" role="tooltip">${i18n.result.ranksExplanation}</span>
              </span>
              <span id="export-ranks-hint">${i18n.result.removeRanks} <br>${i18n.result.removeRanksHint}</span>
            </div>`}
            ${renderStatusMessage({ id: 'shikimori-export-download-status', hidden: true })}
          </li>
          <li>
            <div class="shikimori-export-step-row">
              <div class="shikimori-export-step-copy">
                <p><strong class="shikimori-export-step-title">${i18n.result.importIntoShikimori}</strong>${stepStatus}</p>
                <p>${i18n.result.uploadInstructions}</p>
              </div>
              <a class="button primary" id="shikimori-export-import" role="link" aria-disabled="true" target="_blank" rel="noopener noreferrer">${i18n.result.uploadToShikimori}</a>
            </div>
          </li>
        </ol>
        <div class="shikimori-download-overlay" data-download-overlay hidden>
          <p class="shikimori-download-notice" role="status">${i18n.result.thisCouldHaveBeenAFive}</p>
        </div>`;

    }

    dialog.innerHTML = markup();
    dialog.addEventListener('docchirank-locale', () => {
        // Меняем только подписи, оставляя живые поля, файлы и текущую проверку профиля.
        const translated = document.createElement('dialog');
        translated.innerHTML = markup();
        refreshLabels(dialog, translated);
        const { selectionStart, selectionEnd, selectionDirection } = nickname;
        const value = nickname.value;
        const open = manual.open;
        refresh();
        nickname.value = value;
        if (selectionStart !== null && selectionEnd !== null) {
            nickname.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? 'none');
        }
        if (!downloadStatus.hidden && shown) renderDownloadStatus(shown);
        manual.open = open;
    });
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
    const ranks = dialog.querySelector<HTMLInputElement>('#export-ranks');
    let shown: PreparedExport | null = null;
    let downloadStarted = false;
    let downloadTimer: ReturnType<typeof setTimeout> | null = null;

    /** Отмечает выполненные действия и выделяет первый незавершённый шаг. */
    function updateSteps(): void {
        const verifiedNickname = operation.profile.status === 'verified' ? operation.profile.nickname : null;
        const completed = [verifiedNickname !== null, operation.prepared !== null, downloadStarted, false];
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

    /** Обновляет шаги без замены полей, фокуса и открытого ручного выбора. */
    function refresh(): void {
        if (!dialog.open) return;
        const { profile, sourceFile, prepared } = operation;
        verify.disabled = profile.status === 'checking' || profile.status === 'verified';
        nickname.removeAttribute('aria-invalid');
        profileStatus.hidden = true;
        if (profile.status === 'error') {
            nickname.setAttribute('aria-invalid', 'true');
            manual.open = true;
            showStatus(profileStatus, profile.message, true);
        } else if (profile.status !== 'idle') {
            nickname.value = profile.nickname;
            if (profile.status === 'checking') showStatus(profileStatus, i18n.result.checkingProfile);
        }
        fileStatus.hidden = true;
        if (sourceFile.status === 'error') {
            manual.open = true;
            showStatus(fileStatus, sourceFile.message, true);
        } else if (sourceFile.status === 'loading') {
            showStatus(fileStatus, i18n.result.loadingExport);
        } else if (sourceFile.status === 'ready' && sourceFile.automatic) {
            showStatus(fileStatus, i18n.result.automaticExport);
        }
        if (shown !== prepared) {
            shown = prepared;
            clearPendingDownload();
            downloadStarted = false;
            downloadStatus.hidden = true;
            submit.disabled = !prepared;
            const added = prepared?.result.added ?? [];
            missingTitles.replaceChildren(...added.map(row => {
                const item = document.createElement('li');
                item.textContent = row.target_title_ru || row.target_title;
                return item;
            }));
            warning.hidden = !added.length;
        }
        updateSteps();
    }

    /** Скачивает подготовленный результат, если источник с тех пор не изменился. */
    function downloadPreparedFile(pending: PreparedExport): void {
        if (!dialog.open || operation.prepared !== pending) return;
        submit.disabled = false;
        const { filename, result } = pending;
        try {
            downloadJson(`${filename.replace(/\.json$/i, '')}-docchirank.json`, result.text);
            downloadStarted = true;
            updateSteps();
            renderDownloadStatus(pending, false);
        } catch {
            renderDownloadStatus(pending, true);
        }
    }

    function renderDownloadStatus({ result }: PreparedExport, failed = downloadStatus.classList.contains('import-error')): void {
        const summary = format(i18n.result.exportSummary, { updated: result.updated, added: result.added.length })
            + (result.skipped ? ` ${format(i18n.result.skippedComments, { count: result.skipped })}` : '');
        showStatus(downloadStatus, failed ? i18n.result.downloadFailed : summary, failed);
    }

    /** Убирает плашку и отменяет ожидающее скачивание при смене файла или закрытии окна. */
    function clearPendingDownload(): void {
        if (downloadTimer !== null) clearTimeout(downloadTimer);
        downloadTimer = null;
        downloadOverlay.hidden = true;
    }

    profileForm.addEventListener('paste', normalizeShikimoriProfilePaste);
    profileForm.addEventListener('submit', event => { event.preventDefault(); void operation.verify(nickname.value); });
    nickname.addEventListener('input', () => {
        input.value = '';
        operation.resetProfile();
    });
    bindRankHelp(dialog);
    ranks?.addEventListener('change', () => operation.setRanks(ranks.checked));
    input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (file) void operation.selectFile(file.name, () => file.text());
    });
    fileForm.addEventListener('submit', event => {
        event.preventDefault();
        const pending = operation.prepared;
        if (!dialog.open || downloadTimer !== null || !pending) return;
        if (!shouldShowDownloadNotice(preferences)) {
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
        signal,
        closeButton: dialog.querySelector<HTMLButtonElement>('[data-close-export]')!,
        onClose() {
            clearPendingDownload();
            operation.dispose();
        },
    });
    void operation.verify(nickname.value);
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
function shouldShowDownloadNotice(preferences: Preferences): boolean {
    if (preferences.seen(downloadNoticeKey)) return Math.random() < INTERFACE_TIMING.downloadNoticeRepeatChance;
    preferences.write(downloadNoticeKey, '1');
    return true;
}

/** Показывает сообщение о проверке или подготовке JSON. */
function showStatus(element: HTMLElement, message: string, error = false): void {
    element.classList.toggle('import-error', error);
    element.hidden = false;
    element.textContent = message;
}

function refreshLabels(current: Element, translated: Element): void {
    for (const attr of ['title', 'aria-label', 'placeholder']) {
        const label = translated.getAttribute(attr);
        if (label) current.setAttribute(attr, label);
    }
    translated.childNodes.forEach((source, index) => {
        const target = current.childNodes[index];
        if (source instanceof Text && target instanceof Text) target.data = source.data;
        if (source instanceof Element && target instanceof Element && source.tagName === target.tagName) {
            refreshLabels(target, source);
        }
    });
}

import { i18n, locale, format } from '../../shared/i18n/i18n';
import { Preferences } from '../../storage/preferences';
import { downloadBlob } from '../../shared/lib/download';
import { renderSelect } from '../../shared/ui/select';
import { panelSummary } from '../panel/group-toggle';
import { renderStatusMessage } from '../../shared/ui/status-message';

const formats = [
    { extension: 'png', type: 'image/png', quality: undefined },
    { extension: 'jpg', type: 'image/jpeg', quality: 0.95 },
] as const;

const scales = ['1', '2', '3'];
const defaults = { format: 'jpg', scale: '2' };
const storageKey = 'docchirank.collage-download';

/** У всех рейтингов общий формат и уровень разрешения. Размеры в пикселях зависят от макета. */
export class DownloadPreferences {
    private readonly values = { ...defaults };

    constructor(private readonly preferences: Preferences) {
        const { format, scale } = preferences.options(storageKey);
        if (typeof format === 'string' && formats.some(item => item.extension === format)) this.values.format = format;
        if (typeof scale === 'string' && scales.includes(scale)) this.values.scale = scale;
    }

    apply(form: HTMLFormElement): void {
        form.querySelector<HTMLSelectElement>('[name="export-scale"]')!.value = this.values.scale;
        form.querySelector<HTMLInputElement>(`[name="export-format"][value="${this.values.format}"]`)!.checked = true;
    }

    remember(form: HTMLFormElement): void {
        this.values.scale = form.querySelector<HTMLSelectElement>('[name="export-scale"]')!.value;
        this.values.format = form.querySelector<HTMLInputElement>('[name="export-format"]:checked')!.value;
        this.preferences.write(storageKey, JSON.stringify(this.values));
    }
}

/** Округляет размер того же файла, который получит пользователь. */
function fileSize(bytes: number): string {
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    if (bytes < 1024) return format(i18n.share.bytes, { size: bytes });
    if (bytes < 1024 ** 2) return format(i18n.share.kilobytes, { size: number.format(bytes / 1024) });
    return format(i18n.share.megabytes, { size: number.format(bytes / 1024 ** 2) });
}

/** Общие параметры скачивания внизу панели коллажа. */
export function downloadSettings(): string {
    return `<details class="settings-subgroup collage-download" hidden>
        ${panelSummary(3, i18n.share.download)}
        <label class="collage-field collage-resolution">${i18n.share.imageResolution}
            ${renderSelect({ name: 'export-scale', value: defaults.scale, appearance: 'outlined',
                options: scales.map(value => ({ value, label: value + '×' })) })}
        </label>
        <fieldset class="collage-formats">
            <legend>${i18n.share.fileFormat}</legend>
            ${formats.map(({ extension }) => `<label>
                <input type="radio" name="export-format" value="${extension}" ${extension === defaults.format ? 'checked' : ''}>
                <span>${extension.toUpperCase()}</span>
                <strong aria-live="polite"></strong>
                <small></small>
            </label>`).join('')}
        </fieldset>
        ${renderStatusMessage({ className: 'small muted' })}
    </details>`;
}

/** При раскрытии секции сравнивает размеры, при скачивании использует уже готовый файл. */
export function bindCollageDownload(button: HTMLButtonElement, status: HTMLElement, resolution: HTMLSelectElement,
    prepare: (signal: AbortSignal) => Promise<{ canvas: HTMLCanvasElement; missing: number } | undefined>) {
    const section = resolution.closest('details')!;
    const feedback = section.querySelector('p')!;
    const choices = formats.map(format => {
        const input = section.querySelector<HTMLInputElement>(`[value="${format.extension}"]`)!;
        const row = input.closest('label')!;
        return { ...format, input, size: row.querySelector('strong')!, dimensions: row.querySelector('small')! };
    });
    type Choice = typeof choices[number];
    const files = new Map<Choice, Promise<Blob | null>>();
    let requestController = new AbortController();
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout>;
    let missing = 0;
    const current = (signal: AbortSignal) => !signal.aborted && button.isConnected && button.onclick === download;

    function request(wanted: Choice[]): void {
        const pending = wanted.filter(choice => !files.has(choice));
        if (!pending.length) return;
        const { signal } = requestController;
        const result = prepare(signal).catch(() => undefined);
        for (const choice of pending) {
            const file = result.then(async image => {
                if (!image || !current(signal)) return null;
                missing = image.missing;
                const blob = await new Promise<Blob | null>(resolve =>
                    image.canvas.toBlob(resolve, choice.type, choice.quality));
                return blob?.type === choice.type ? blob : null;
            }).catch(() => null);
            files.set(choice, file);
            void file.then(blob => {
                if (!current(signal) || files.get(choice) !== file) return;
                choice.size.textContent = blob ? fileSize(blob.size) : i18n.share.unavailable;
                if (!blob) files.delete(choice);
                feedback.textContent = missing ? format(i18n.share.coversFailedToLoad, { count: missing }) : '';
            });
        }
    }

    function estimate(): void {
        clearTimeout(timer);
        if (!section.open || section.hidden) return;
        timer = setTimeout(() => {
            if (current(requestController.signal) && section.open && !section.hidden) request(choices);
        }, 300);
    }

    function refreshDownload(): void {
        requestController.abort();
        requestController = new AbortController();
        files.clear();
        missing = 0;
        feedback.textContent = status.textContent = '';
        button.disabled = false;
        for (const choice of choices) {
            choice.size.textContent = '…';
            choice.dimensions.textContent = `(${resolution.selectedOptions[0]!.textContent})`;
        }
        estimate();
    }

    async function download(): Promise<void> {
        const choice = choices.find(item => item.input.checked)!;
        const { signal } = requestController;
        const ticket = ++attempt;
        const active = () => current(signal) && ticket === attempt;
        button.disabled = true;
        status.textContent = i18n.share.preparingFile;
        try {
            request(section.open ? choices : [choice]);
            const blob = await files.get(choice);
            if (!active()) return;
            if (!blob) throw new Error();
            downloadBlob('DocchiRank-top.' + choice.extension, blob);
            status.textContent = feedback.textContent;
            if (missing) files.clear();
        } catch {
            if (active()) status.textContent = i18n.share.downloadFailed;
        } finally {
            if (active()) button.disabled = false;
        }
    }

    button.onclick = download;
    section.ontoggle = estimate;
    refreshDownload();
    // Смена расширения отменяет выдачу файла, но сохраняет уже рассчитанные размеры.
    section.oninput = event => {
        if (event.target instanceof HTMLInputElement && event.target.name === 'export-format') {
            attempt++;
            status.textContent = '';
            button.disabled = false;
        }
    };
    return {
        refreshDownload,
        dispose() {
            requestController.abort();
            clearTimeout(timer);
            files.clear();
            button.onclick = section.ontoggle = section.oninput = null;
        },
    };
}

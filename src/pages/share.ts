import shareStyles from './share.css?inline';
import { indexWorks } from '../entities/work/work-index';
import { DEMO_SNAPSHOT } from '../demo/data';
import { title } from '../entities/work/presentation';
import { unknownKind } from '../entities/work/filters';
import { classifyTitles } from '../entities/collection/classification';
import { tagOptions, tagRanking, workTags } from '../entities/collection/genres';
import type { Collection, WorkTagKind } from '../entities/collection/model';
import type { PopularityById } from '../entities/collection/popularity';
import { categoryCoverOptions } from '../features/collection/category-covers';
import { filterCollageTitles } from '../features/collection/collage-selection';
import { isCollagePreset, presetGroups, presetNames, type ClassifiedTitle } from '../features/collection/collage-presets';
import type { ResultViewData } from '../features/collection/result-view-data';
import { tierCoverPositions, tierEnds, tierReplacementOptions, type TierLetter } from '../features/collection/tier-list';
import { renderButton } from '../shared/ui/button';
import { showTemporaryDialog, renderDialogHeader } from '../shared/ui/dialog';
import { renderIcon } from '../shared/ui/icon';
import { renderFormField } from '../shared/ui/form-field';
import { renderEmptyState, renderStatusMessage } from '../shared/ui/status-message';
import { renderInput } from '../shared/ui/input';
import { renderSelect } from '../shared/ui/select';
import { bindCollageDownload, DownloadPreferences, downloadSettings } from '../widgets/collage-download';
import { bindCollageFilters, collageFilters, readCollageFilters, updateCollageFilters } from '../widgets/collage-filters';
import { bindZoom } from '../widgets/collage-zoom';
import { tierLabelBox, drawGrid, drawGridCell, drawGridCover, drawGridHeading } from '../widgets/cover-grid';
import { panelSummary } from '../widgets/panel-group-toggle';
import { drawTop, drawTopHeading, palettes, PREVIEW_SCALE, tierLevels, type Palette, type TopImage } from '../widgets/top-image';
import { tierOptions } from '../widgets/tier-options';
import type { PageView } from './page-view';

const QUICK_CHOICES = 3;
const paletteKey = (layout: string) => 'docchirank.collage-palette.' + layout;

/** Пока данные рейтинга те же, восстанавливаем всю сетку. При изменении сохраняем ручной выбор. */
interface SavedTags {
    source: string;
    cells: string[];
    titles: Map<string, { id: string; manual: boolean }>;
}

/** Видимый ряд привязан к результату автоподбора, а ручные позиции сохраняются и при изменении длины. */
interface SavedTier {
    automatic: string[];
    visible: string[];
    manual: Map<number, string>;
}

/** В тематическом коллаже штраф за франшизу связывает все ряды одной раскладки. */
interface SavedPreset {
    source: string;
    visible: Map<string, string>;
    manual: Map<string, string>;
}

interface ShareDraft {
    layout: string;
    formats: Map<string, FormatDraft>;
    tags: Map<string, SavedTags>;
    tierCounts: Map<string, number>;
    tierTitles: Map<string, SavedTier>;
    presetTitles: Map<string, SavedPreset>;
}

interface FormatDraft {
    fields: FormData;
    edited: boolean;
    expanded: boolean[];
    zoom: string;
    left: number;
    top: number;
}

/** Хранит черновики в памяти открытого приложения, отдельно для каждого рейтинга. */
export class ShareDrafts {
    readonly downloads = new DownloadPreferences();
    private readonly paletteNames = { ...defaultPalettes };
    private readonly drafts = new Map<string, ShareDraft>();
    private capture: (() => void) | undefined;

    /** Выбор палитры зависит от макета и действует во всех рейтингах. */
    constructor() {
        try {
            for (const layout of Object.keys(defaultPalettes)) {
                const saved = localStorage.getItem(paletteKey(layout));
                const palette = palettes.find(item => item.name === saved);
                if (palette) this.paletteNames[layout] = palette.name;
            }
        } catch { /* При недоступном хранилище остаются исходные палитры. */ }
    }

    paletteFor(layout: string): Palette['name'] {
        return this.paletteNames[layout] ?? defaultPalettes.wide!;
    }

    rememberPalette(layout: string, palette: Palette): void {
        this.paletteNames[layout] = palette.name;
        try { localStorage.setItem(paletteKey(layout), palette.name); }
        catch { /* Выбор остаётся в памяти до перезагрузки. */ }
    }

    /** Привязывает чтение формы на время показа коллажа. */
    open(id: string, read: () => ShareDraft): ShareDraft | undefined {
        this.save();
        this.capture = () => this.drafts.set(id, read());
        return this.drafts.get(id);
    }

    /** Снимает состояние перед уходом и освобождает ссылки на страницу. */
    save(): void {
        this.capture?.();
        this.capture = undefined;
    }
}

/** Фильтрует рейтинг до отбора тайтлов для выбранного формата коллажа. */
export function sharePage(collection: Collection, drafts: ShareDrafts, result: Pick<ResultViewData, 'groups' | 'grades'>,
    collectionPopularity: PopularityById): PageView {
    const works = indexWorks(collection.works);
    const classifications = classifyTitles(collection, result.grades, collectionPopularity, works);
    const places = new Map<string, number>();
    result.groups.forEach((group, place) => group.forEach(id => places.set(id, place)));
    const ranked = collection.orderedIds.map((id, index) => {
        const work = works.get(id)!;
        const { ratings, popularity } = classifications.get(id)!;
        return {
            id, place: places.get(id) ?? index, genres: work.genres ?? [], themes: work.themes ?? [],
            russian: title(work), original: work.name,
            kind: work.kind ?? unknownKind(collection.media), cover: work.coverUrl, year: Number(work.releaseDate?.slice(0, 4)),
            ratings, popularity: popularity?.group, popularityIndex: popularity?.index, franchise: work.franchise ?? null,
        };
    });
    const heading = collection.media === 'anime' ? 'Мой топ аниме' : 'Мой топ манги и ранобэ';
    const tag = tagRanking(collection)?.tag.name ?? '';
    const author = collection.profile.nickname;
    return {
        content: `<section class="collage-page">
            <div class="section-heading">
                <h1 tabindex="-1">Поделись впечатлениями</h1>
                <label class="collage-format" data-collage-format title="Формат коллажа">
                    <span class="visually-hidden">Формат коллажа</span>
                    ${layoutSelect()}
                </label>
            </div>
            <div id="collage-top"></div>
        </section>`,
        panel: {
            className: 'filter-panel collage-panel', label: 'Настройки коллажа',
            sections: { settings: shareOptions(collageFilters(ranked, collection.media, collection.profile.source === 'shikimori')) },
        },
        details: [{ id: 'collage-top', markup: JSON.stringify({ ranked, heading, tag, author }), replace: mount }],
    };

    /** Привязывает настройки к текущему рейтингу и сохраняет масштаб при их смене. */
    function mount(slot: HTMLElement, markup: string, panel: HTMLElement): void {
        // CSS приходит с модулем, чтобы после обрыва сети повтор загружал редактор целиком.
        const doc = slot.ownerDocument;
        if (!doc.head.querySelector('style[data-share-styles]')) {
            const style = doc.createElement('style');
            style.dataset.shareStyles = '';
            style.textContent = shareStyles;
            doc.head.append(style);
        }
        const settings = panel.querySelector<HTMLFormElement>('.collage-options')!;
        const field = settings.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
        const resolution = settings.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
        const resetHeading = settings.querySelector<HTMLButtonElement>('.collage-heading-reset')!;
        const layoutField = slot.closest('.collage-page')!.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
        const listOptions = settings.querySelector<HTMLElement>('.collage-list-options')!;
        const paletteField = settings.querySelector<HTMLElement>('.collage-palettes')!;
        const tagPanel = settings.querySelector<HTMLElement>('.collage-tags')!;
        const tierPanel = settings.querySelector<HTMLElement>('.collage-tier-options')!;
        const presetPanel = settings.querySelector<HTMLElement>('.collage-preset-options')!;
        const selections = new Map<string, TagSelection>();
        const groups = [...settings.querySelectorAll<HTMLDetailsElement>('details:not(.collage-download)')];
        const initiallyOpen = groups.map(group => group.open);
        const draft = drafts.open(collection.id, () => {
            saveFormat();
            const tags = new Map(draft?.tags);
            for (const [key, selection] of selections) {
                tags.set(key, {
                    source: markup,
                    cells: selection.cells.map(cell => cell.id),
                    titles: new Map(selection.options.filter(tag => tag.assigned).map(tag =>
                        [tag.id, { id: tag.chosen.id, manual: tag.assigned === 'manual' }])),
                });
            }
            return { layout: activeLayout, formats, tags, tierCounts, tierTitles, presetTitles };
        });
        const tierCounts = new Map(draft?.tierCounts);
        const tierTitles = new Map(draft?.tierTitles);
        const presetTitles = new Map(draft?.presetTitles);
        const formats = new Map(draft?.formats);
        let activeLayout = draft?.layout ?? 'wide';
        const covers = new Map<string, HTMLImageElement>();
        let preview: ReturnType<typeof mountTop>;
        let automaticHeading = '';
        resetHeading.onclick = () => {
            delete field.dataset.edited;
            field.value = automaticHeading;
            resetHeading.disabled = true;
            preview?.heading(field.value);
        };
        settings.onsubmit = event => event.preventDefault();
        bindCollageFilters(settings, update);
        layoutField.oninput = () => {
            saveFormat();
            activeLayout = layoutField.value;
            restoreFormat();
        };
        settings.oninput = event => {
            if (event.target === resolution || event.target instanceof HTMLInputElement && event.target.name === 'export-format') {
                drafts.downloads.remember(settings);
                if (event.target === resolution) preview?.refreshDownload();
                return;
            }
            if (event.target instanceof HTMLInputElement && event.target.name === 'tier-count') tierCounts.clear();
            if (event.target === field) {
                field.dataset.edited = 'true';
                resetHeading.disabled = false;
                preview?.heading(field.value);
                return;
            }
            if (event.target instanceof HTMLInputElement && event.target.name === 'palette') {
                const palette = palettes[Number(event.target.value)]!;
                drafts.rememberPalette(activeLayout, palette);
                preview?.recolor(palette);
                return;
            }
            update();
        };
        restoreFormat();

        /** Запоминает форму и положение коллажа до переключения формата или вкладки. */
        function saveFormat(): void {
            const stage = slot.querySelector<HTMLElement>('.collage-stage');
            const fields = new FormData(settings);
            fields.delete('export-format');
            fields.delete('export-scale');
            fields.delete('palette');
            formats.set(activeLayout, {
                fields, edited: !!field.dataset.edited,
                expanded: groups.map(group => group.open), zoom: slot.style.getPropertyValue('--zoom'),
                left: stage?.scrollLeft ?? 0, top: stage?.scrollTop ?? 0,
            });
        }

        /** При первом открытии формата использует его собственные исходные настройки. */
        function restoreFormat(): void {
            const saved = formats.get(activeLayout);
            layoutField.value = activeLayout;
            layoutField.nextElementSibling!.textContent = layoutField.selectedOptions[0]!.textContent;
            settings.reset();
            drafts.downloads.apply(settings);
            paletteField.innerHTML = paletteOptions(drafts.paletteFor(activeLayout));
            if (saved) {
                for (const input of settings.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) {
                    if (input instanceof HTMLInputElement && input.type === 'checkbox') {
                        input.checked = saved.fields.getAll(input.name).includes(input.value);
                        continue;
                    }
                    const value = saved.fields.get(input.name);
                    if (typeof value !== 'string' || input.disabled) continue;
                    if (input instanceof HTMLInputElement && input.type === 'radio') input.checked = input.value === value;
                    else input.value = value;
                }
            }
            automaticHeading = isCollagePreset(activeLayout) ? presetNames[activeLayout]
                : activeLayout === 'tiers' ? 'Мой тир-лист' : activeLayout === 'genres' ? 'Лучшие в своём жанре' : heading;
            resetHeading.disabled = !saved?.edited;
            if (saved?.edited) field.dataset.edited = 'true';
            else {
                delete field.dataset.edited;
                field.value = automaticHeading;
            }
            groups.forEach((group, i) => { group.open = saved?.expanded[i] ?? initiallyOpen[i]!; });
            preview = undefined;
            slot.replaceChildren();
            slot.style.setProperty('--zoom', saved?.zoom ?? '');
            update();
            const stage = slot.querySelector<HTMLElement>('.collage-stage');
            if (saved && stage) {
                stage.scrollLeft = saved.left;
                stage.scrollTop = saved.top;
            }
        }

        /** Формирует коллаж и списки ручных замен из одной выборки в порядке рейтинга. */
        function update(): void {
            const options = new FormData(settings);
            const value = activeLayout;
            const layout = value === 'wide' || value === 'genres' || value === 'tiers' || isCollagePreset(value)
                ? value : 'list';
            const preset = isCollagePreset(layout) ? layout : undefined;
            tierPanel.hidden = layout !== 'tiers';
            listOptions.hidden = layout !== 'list';
            tagPanel.hidden = layout !== 'genres';
            presetPanel.hidden = layout !== 'opinion';
            const selection = filterCollageTitles(readCollageFilters(options), ranked, preset);
            updateCollageFilters(settings, selection);
            const { filtered, selectionKey } = selection;
            tierPanel.querySelector('output')!.value = String(options.get('tier-count'));
            const original = options.get('collage-title') === 'original';
            if (!filtered.length) {
                resolution.closest('details')!.hidden = true;
                tagPanel.hidden = true;
                preview = undefined;
                const message = layout === 'opinion' ? 'Нет тайтлов с противоположными оценками у тебя и Shikimori.'
                    : layout === 'taste' ? 'Нет популярных или нишевых фаворитов и тайтлов из группы «Люблю вопреки».'
                    : 'Нет подходящих тайтлов. Измени фильтры в настройках коллажа.';
                slot.innerHTML = renderEmptyState(message, true);
                return;
            }
            const palette = palettes[Number(options.get('palette'))]!;
            if (isCollagePreset(layout)) {
                const key = layout + ':' + selectionKey;
                const previous = presetTitles.get(key);
                const manual = new Map(previous?.manual);
                // Обновление названий и обложек не должно запускать повторный подбор.
                const source = JSON.stringify([result.groups.length, filtered.map(item => [
                    item.id, item.place, item.ratings?.user.zScore, item.ratings?.community.zScore,
                    item.popularityIndex, item.franchise,
                ])]);
                const visible = new Map(previous?.source === source ? previous.visible : manual);
                const columns = layout === 'opinion' && options.get('opinion-count') === '5' ? 5 : 3;
                const candidates = filtered.map((item, index) => ({
                    ...item, rank: index + 1, title: item.russian,
                }));
                const groups = presetGroups(layout, candidates, columns, visible, result.groups.length);
                const rows = groups.map(group => ({ label: group.label, count: group.chosen.length }));
                const cells: TitleCell[] = groups.flatMap(group => group.chosen.map((chosen, i) => {
                    const position = group.key + ':' + i;
                    visible.set(position, chosen.id);
                    return {
                        label: group.label, chosen, works: group.works,
                        remember(id: string) {
                            manual.set(position, id);
                            visible.set(position, id);
                            presetTitles.set(key, { source, visible, manual });
                        },
                    };
                }));
                preview = mountTop(slot, covers, resolution, {
                    layout, heading: field.value, tag, author, rows, columns, items: cells.map(cellItem),
                }, palette, { cells });
                return;
            }
            if (layout === 'tiers') {
                const ends = tierEnds(filtered);
                const limit = Number(options.get('tier-count'));
                const tiers = [];
                const cells: TitleCell[] = [];
                for (const [i, { letter, color }] of tierLevels.entries()) {
                    const row = filtered.slice(ends[i - 1] ?? 0, ends[i]!)
                        .map((item, index) => ({ ...item, rank: index + 1, title: item.russian }));
                    if (!row.length) continue;
                    const maximum = Math.min(row.length, 7);
                    const count = Math.min(maximum, tierCounts.get(letter) ?? limit);
                    tiers.push({ letter, color, count, maximum });
                    const positions = tierCoverPositions(letter, row, count);
                    cells.push(...tierCells(row, positions, letter, selectionKey, tierTitles));
                }
                const items = cells.map(cellItem);
                preview = mountTop(slot, covers, resolution, { layout, heading: field.value, tag, author, tiers, items }, palette, {
                    cells,
                    resize(letter, count) {
                        tierCounts.set(letter, count);
                        update();
                    },
                });
                return;
            }
            if (layout === 'genres') {
                let selection = selections.get(selectionKey);
                if (!selection) {
                    const entries = filtered.map((item, index) => ({ ...item, rank: index + 1, title: item.russian }));
                    const categories = (kind: WorkTagKind): Category[] => tagOptions(entries, kind).map(tag => {
                        const matches = entries.filter(item => workTags(item, kind).some(t => t.id === tag.id));
                        return {
                            id: `${kind}:${tag.id}`, label: tag.name, kind,
                            works: matches, chosen: matches[0]!, assigned: undefined,
                        };
                    });
                    const genres = categories('genre');
                    const themes = categories('theme');
                    const options = [...genres, ...themes];
                    const saved = draft?.tags.get(selectionKey);
                    const restoreGrid = saved?.source === markup;
                    const cells = defaultCells(genres, themes);
                    if (saved) {
                        for (const tag of options) {
                            const title = saved.titles.get(tag.id);
                            if (!title || (!restoreGrid && !title.manual)) continue;
                            const chosen = tag.works.find(work => work.id === title.id);
                            if (chosen) {
                                tag.chosen = chosen;
                                tag.assigned = title.manual ? 'manual' : 'auto';
                            }
                        }
                        saved.cells.forEach((id, index) => {
                            const tag = options.find(option => option.id === id);
                            if (!tag || index >= cells.length) return;
                            const other = cells.indexOf(tag);
                            if (other >= 0) cells[other] = cells[index]!;
                            cells[index] = tag;
                        });
                    }
                    // При ручном повторе освобождается тайтл, но сетка должна сохранить прежний размер.
                    if (restoreGrid) cells.length = saved.cells.length;
                    else cells.push(...options.filter(tag => !cells.includes(tag)));
                    const occupied = cells.filter(cell => cell.assigned && saved?.cells.includes(cell.id));
                    selection = { options, cells: [] };
                    for (const cell of cells) {
                        if (!occupied.includes(cell)) {
                            if (!assignCategory(cell, occupied)) continue;
                            occupied.push(cell);
                        }
                        selection.cells.push(cell);
                        if (selection.cells.length === 9) break;
                    }
                    selections.set(selectionKey, selection);
                }
                if (!selection.cells.length) {
                    resolution.closest('details')!.hidden = true;
                    tagPanel.hidden = true;
                    preview = undefined;
                    slot.innerHTML = renderEmptyState('В выборке нет тайтлов с жанрами или темами.', true);
                    return;
                }
                const items = selection.cells.map(cellItem);
                preview = mountTop(slot, covers, resolution, { layout, heading: field.value, tag, author, items }, palette, {
                    ...selection, panel: tagPanel,
                });
                return;
            }
            const items = filtered.slice(0, 10).map((item, index) => ({
                rank: index + 1, title: original ? item.original : item.russian, cover: item.cover, year: item.year,
            }));
            if (preview?.updateItems(items)) return;
            preview = mountTop(slot, covers, resolution, { layout, heading: field.value, tag, author, items }, palette);
        }
    }
}

/** Формирует панель настроек выбранного коллажа. */
function shareOptions(filters: string): string {
    return `<details class="panel-section panel-settings" open>
        ${panelSummary(2, 'Настройки')}
        ${formatSettings(filters)}
    </details>`;
}

/** Выводит выбор формата рядом с заголовком страницы. */
function layoutSelect(): string {
    return `<span class="collage-select collage-group">
        <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/></svg>
        ${renderSelect({ name: 'collage-layout', value: 'wide', options: [
            { value: 'wide', label: 'Мой топ (5×2)' }, { value: 'list', label: 'Мой топ' },
            { value: 'tiers', label: 'Тир-лист' }, { value: 'genres', label: 'Жанры и темы' },
            { value: 'taste', label: presetNames.taste }, { value: 'opinion', label: presetNames.opinion },
        ] })}
        <span class="input-field input-field--outlined" aria-hidden="true"></span>
        ${renderIcon('chevronDown')}
    </span>`;
}

/** Объединяет поля, которые сохраняются отдельно для каждого формата. */
function formatSettings(filters: string): string {
    return `<form class="collage-options panel-section-content settings-subgroups">
        <details class="settings-subgroup" open>
            ${panelSummary(3, 'Отображение')}
            <div class="collage-field">
                ${renderFormField({
                    id: 'collage-heading', label: 'Заголовок коллажа',
                    controlMarkup: attributes => `<div class="collage-heading-row">
                        ${renderInput({ type: 'text', name: 'collage-heading', value: '', autocomplete: 'off', appearance: 'outlined',
                            attributes })}
                        ${renderButton({
                            label: 'Сбросить заголовок', variant: 'icon', className: 'collage-heading-reset',
                            attributes: { title: 'Вернуть автоматический заголовок' },
                            iconPaths: '<path d="M20 10a8.25 8.25 0 1 0 .1 4M20 4v6h-6"/>',
                        })}
                    </div>`,
                })}
            </div>
            ${tierOptions()}
            <div class="collage-preset-options" hidden>
                <label class="collage-field">Тайтлов в ряду
                    ${renderSelect({ name: 'opinion-count', value: '3', appearance: 'outlined',
                        options: [{ value: '3', label: '3' }, { value: '5', label: '5' }] })}
                </label>
            </div>
            <div class="collage-list-options">
                <fieldset class="collage-switch"><legend>Названия тайтлов</legend>
                    <label><input type="radio" name="collage-title" value="russian" checked>Русские</label>
                    <label><input type="radio" name="collage-title" value="original">Оригинальные</label>
                </fieldset>
            </div>
        </details>
        <details class="settings-subgroup collage-palette-group" open>
            ${panelSummary(3, 'Палитра')}
            <fieldset class="collage-palettes" aria-label="Палитра"></fieldset>
        </details>
        ${filters}
        <details class="settings-subgroup collage-tags" open hidden>
            ${panelSummary(3, 'Выбор категорий')}
            ${renderStatusMessage({})}
            <details class="filter-group">${panelSummary(4, 'Жанры')}<div class="collage-tag-list" data-kind="genre"></div></details>
            <details class="filter-group">${panelSummary(4, 'Темы')}<div class="collage-tag-list" data-kind="theme"></div></details>
        </details>
        ${downloadSettings()}
    </form>`;
}

const defaultPalettes: Record<string, Palette['name']> = {
    wide: 'Кобальт',
    list: 'Бумага',
    tiers: 'Классика',
    genres: 'Сирень',
    taste: 'Кобальт',
    opinion: 'Классика',
};

/** Сохраняет порядок миниатюр при смене формата. */
function paletteOptions(selected: Palette['name']): string {
    return palettes.map(({ name, paper, ink, accent, line }, index) => {
        return `<label style="--paper:${paper};--ink:${ink};--tone:${accent};--rule:${line}">
            <input type="radio" name="palette" value="${index}" ${name === selected ? 'checked' : ''}>
            <span aria-hidden="true">01</span>${name}
        </label>`;
    }).join('');
}

type RankedTitle = TopImage['items'][number] & ClassifiedTitle;

/** Выбор тайтла из списка своей категории или тира. */
interface TitleCell {
    label: string;
    tier?: TierLetter;
    works: RankedTitle[];
    chosen: RankedTitle;
    remember?: (id: string) => void;
}

/** Сохраняет ручные позиции, пока тайтл входит в тир, и заполняет остальные без повторов. */
function tierCells(works: RankedTitle[], positions: readonly number[], letter: TierLetter,
    selectionKey: string, saved: Map<string, SavedTier>): TitleCell[] {
    const key = `${selectionKey}:${letter}`;
    const previous = saved.get(key);
    const manual = previous?.manual ?? new Map<number, string>();
    const defaults = positions.map(position => works[position]!.id);
    const restoreRow = previous?.automatic.length === defaults.length
        && defaults.every((id, i) => id === previous.automatic[i])
        && previous.visible.every(id => works.some(work => work.id === id));
    const used = new Set<string>();
    const slots = positions.map((position, index) => {
        // После расширения ряда ранее скрытый тайтл уже может занимать видимую позицию.
        const id = restoreRow ? previous.visible[index] : manual.get(index);
        const chosen = id && !used.has(id) ? works.find(work => work.id === id) : undefined;
        if (chosen) used.add(chosen.id);
        return { chosen, preferred: works[position]! };
    });

    // Если ряд вырос и ручной выбор попал в автоподбор, вернём вытесненную обложку в свободные ячейки.
    const displaced = slots.filter(slot => slot.chosen && !used.has(slot.preferred.id));
    const automatic = slots.filter(slot => !slot.chosen)
        .map(({ preferred }) => used.has(preferred.id) ? displaced.shift()!.preferred : preferred)
        .sort((a, b) => a.rank - b.rank);
    const row = slots.map(({ chosen }) => chosen ?? automatic.shift()!);
    const visible = row.map(work => work.id);
    return row.map((chosen, index) => ({
        label: 'Тир ' + letter, tier: letter, works, chosen,
        remember(id) {
            manual.set(index, id);
            visible[index] = id;
            // Смена длины сама по себе не должна затирать последнюю отредактированную раскладку.
            saved.set(key, { automatic: defaults, visible, manual });
        },
    }));
}

/** Ручной выбор остаётся за категорией при перестановке ячеек. */
interface Category extends TitleCell {
    id: string;
    kind: WorkTagKind;
    assigned: 'auto' | 'manual' | undefined;
}

/** Доступные категории и текущая раскладка для одного сочетания фильтров. */
interface TagSelection {
    options: Category[];
    cells: Category[];
}

/** Ставит темы по углам, заполняя свободные места оставшимися категориями. */
function defaultCells(genres: Category[], themes: Category[]): Category[] {
    if (!themes.length) return genres.slice(0, 9);
    if (!genres.length) return themes.slice(0, 9);
    const cells = [
        themes[0], genres[0], themes[1],
        genres[1], genres[2], genres[3],
        themes[2], genres[4], themes[3],
    ];
    const extra = [...genres.slice(5, 9), ...themes.slice(4, 9)];
    return cells.map(cell => cell ?? extra.shift()).filter((cell): cell is Category => !!cell);
}

/** Выбирает свободный тайтл, по возможности сохраняя прежний выбор категории. */
function assignCategory(cell: Category, others: readonly Category[]): boolean {
    const selected = others.map(other => other.chosen);
    const available = (work: RankedTitle) => !selected.some(other => other.id === work.id);
    if (cell.assigned && available(cell.chosen)) return true;
    const chosen = categoryCoverOptions(cell.works, selected).find(available);
    if (!chosen) return false;
    cell.chosen = chosen;
    cell.assigned = 'auto';
    return true;
}

/** Возвращает общие данные ячейки для предпросмотра и экспорта. */
function cellItem(cell: TitleCell): TopImage['items'][number] {
    return 'kind' in cell ? { ...cell.chosen, caption: cell.label } : cell.chosen;
}

/** Выделяет занятые позиции и меняет категории прямо в панели настроек. */
function mountCategories(panel: HTMLElement, { cells, options }: TagSelection, redraw: (index: number) => void): void {
    let pending: Category | undefined;
    const hint = panel.querySelector('p')!;
    const lists = {
        genre: panel.querySelector<HTMLElement>('[data-kind="genre"]')!,
        theme: panel.querySelector<HTMLElement>('[data-kind="theme"]')!,
    };
    for (const list of Object.values(lists)) list.replaceChildren();
    const buttons = options.map(tag => {
        const button = document.createElement('button');
        button.type = 'button';
        button.value = tag.id;
        button.textContent = tag.label;
        button.onclick = () => {
            const first = pending ? cells.indexOf(pending) : -1;
            const second = cells.indexOf(tag);
            if (pending === tag) pending = undefined;
            else if (!pending || (first < 0 && second < 0)) pending = tag;
            else {
                const incoming = first < 0 ? pending : second < 0 ? tag : undefined;
                if (incoming) {
                    const others = cells.filter((_, i) => i !== Math.max(first, second));
                    if (!assignCategory(incoming, others)) {
                        hint.textContent = 'Для этой категории нет свободных тайтлов. Выбери другую.';
                        return;
                    }
                }
                if (first >= 0) cells[first] = tag;
                if (second >= 0) cells[second] = pending;
                pending = undefined;
                if (second >= 0) redraw(second);
                if (first >= 0) redraw(first);
            }
            refresh();
        };
        lists[tag.kind].append(button);
        return button;
    });
    for (const list of Object.values(lists)) list.closest('details')!.hidden = !list.childElementCount;
    refresh();

    /** Номера соответствуют порядку чтения коллажа слева направо. */
    function refresh(): void {
        hint.textContent = !pending ? 'Выбери две категории для замены или обмена местами.'
            : cells.includes(pending) ? `Чем заменить «${pending.label}»?` : `Что заменить на «${pending.label}»?`;
        buttons.forEach((button, i) => {
            const tag = options[i]!;
            const index = cells.indexOf(tag);
            if (index >= 0) button.dataset.cell = String(index + 1);
            else delete button.dataset.cell;
            button.setAttribute('aria-pressed', String(tag === pending));
            button.setAttribute('aria-label', index >= 0 ? `${tag.label}, ячейка ${index + 1}` : tag.label);
        });
    }
}

/** Открывает карточки тайтлов с обложки, сохраняя перемещение увеличенной сетки. */
function addCellSelect(preview: HTMLElement, cells: TitleCell[], index: number, position: string,
    redraw: (index: number) => void): () => void {
    const control = document.createElement('span');
    control.className = 'collage-work';
    control.style.cssText = position;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.title = 'Смена тайтла';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.onpointerdown = event => event.stopPropagation();
    trigger.onclick = () => {
        const cell = cells[index]!;
        showCellOptions(preview.closest<HTMLElement>('#collage-top')!, cells, index, work => {
            if (cell.remember) {
                const occupied = cells.findIndex(other => other.works === cell.works && other.chosen.id === work.id);
                if (occupied >= 0) {
                    const other = cells[occupied]!;
                    other.chosen = cell.chosen;
                    other.remember?.(other.chosen.id);
                    redraw(occupied);
                }
                cell.remember(work.id);
            }
            if ('assigned' in cell) cell.assigned = 'manual';
            cell.chosen = work;
            redraw(index);
            trigger.focus({ preventScroll: true });
        });
    };
    control.append(trigger);
    preview.append(control);
    refresh();
    return refresh;

    /** Синхронизирует кнопку с текущим выбором. */
    function refresh(): void {
        const cell = cells[index]!;
        trigger.value = cell.chosen.id;
        trigger.setAttribute('aria-label', `Смена тайтла · ${cell.label}: ${cell.chosen.title}`);
    }
}

/** Считает заменяемую ячейку свободной, сохраняя общий массив тира для обмена обложками. */
function replacementOptions(cell: TitleCell, cells: readonly TitleCell[]): RankedTitle[] {
    const { tier, works } = cell;
    if ('kind' in cell) return categoryCoverOptions(works);
    if (!tier) return works;
    if (tier === 'S' || tier === 'A') return [...works].sort(byPersonalScore);

    const occupied = cells.filter(other => other !== cell && other.works === works)
        .map(other => other.chosen.rank - 1);
    return tierReplacementOptions(tier, works, occupied);
}

/** Ставит известные личные отклонения первыми, сохраняя исходный порядок при равенстве. */
function byPersonalScore(a: RankedTitle, b: RankedTitle): number {
    if (!a.ratings || !b.ratings) return Number(!!b.ratings) - Number(!!a.ratings);
    return b.ratings.user.zScore - a.ratings.user.zScore;
}

/** Показывает крайние группы охвата и оценки Shikimori независимо друг от друга. */
function addPickerBadges(poster: HTMLElement, { popularity, ratings }: RankedTitle): void {
    const badges = document.createElement('span');
    badges.className = 'collage-picker-badges';
    if (popularity === 'popular') badge('popular', 'Популярное', 'Высокий охват на Shikimori');
    if (popularity === 'niche') badge('niche', 'Нишевое', 'Низкий охват на Shikimori');
    if (ratings?.group.endsWith('-high')) badge('high', 'Признание', 'Оценка Shikimori выше ориентира по жанрам и темам');
    if (ratings?.group.endsWith('-low')) badge('low', 'Критика', 'Оценка Shikimori ниже ориентира по жанрам и темам');
    if (badges.childElementCount) poster.append(badges);

    /** Поясняет базу сравнения при наведении на метку. */
    function badge(kind: string, text: string, title: string): void {
        const label = document.createElement('span');
        label.dataset.badge = kind;
        label.textContent = text;
        label.title = title;
        label.setAttribute('aria-label', title);
        badges.append(label);
    }
}

/** Показывает лидеров категории и отмечает совпадения с другими ячейками. */
function showCellOptions(slot: HTMLElement, cells: TitleCell[], index: number, choose: (work: RankedTitle) => void): void {
    const cell = cells[index]!;
    const dialog = document.createElement('dialog');
    dialog.className = 'settings-dialog collage-picker';
    const works = replacementOptions(cell, cells);
    const quick = works.slice(0, QUICK_CHOICES);
    dialog.style.setProperty('--card-count', String(quick.length));
    dialog.setAttribute('aria-labelledby', 'collage-picker-title');
    dialog.innerHTML = renderDialogHeader({
        headerClass: 'settings-dialog-heading', headingId: 'collage-picker-title',
        title: `Смена тайтла · ${cell.label}`, closeLabel: 'Закрыть',
    }) + '<div class="collage-picker-body"><div class="collage-picker-options"></div></div>';
    const list = dialog.querySelector<HTMLElement>('.collage-picker-options')!;
    quick.forEach(addCard);
    if (works.length > quick.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'text-button collage-picker-more';
        const current = works.indexOf(cell.chosen);
        more.textContent = `Показать все (${works.length})` + (!quick.includes(cell.chosen) ? ` · выбран №${current + 1}` : '');
        list.after(more);
        more.onclick = () => {
            more.remove();
            dialog.classList.add('expanded');
            list.replaceChildren();
            works.forEach(addCard);
            const search = document.createElement('input');
            search.type = 'search';
            search.className = 'input-field input-field--outlined';
            search.placeholder = 'Поиск по названию';
            search.setAttribute('aria-label', search.placeholder);
            const empty = document.createElement('p');
            empty.textContent = 'Ничего не найдено';
            empty.hidden = true;
            list.before(search);
            list.after(empty);
            const cards = [...list.querySelectorAll('button')];
            search.oninput = () => {
                const query = search.value.trim().toLowerCase();
                cards.forEach((card, i) => { card.hidden = !works[i]!.title.toLowerCase().includes(query); });
                empty.hidden = cards.some(card => !card.hidden);
                list.scrollTop = 0;
            };
            search.focus();
        };
    }
    const close = showTemporaryDialog(dialog, { host: slot, closeButton: dialog.querySelector('.icon-button')! });
    dialog.onclick = event => { if (event.target === dialog) close(); };
    list.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();

    /** Создаёт карточку только при открытии соответствующей части списка. */
    function addCard(work: RankedTitle): void {
        const card = document.createElement('button');
        card.type = 'button';
        card.value = work.id;
        card.setAttribute('aria-pressed', String(work === cell.chosen));
        const poster = document.createElement('span');
        poster.className = 'collage-picker-poster';
        poster.textContent = 'Нет обложки';
        if (work.cover && exportCover(work.cover)) {
            const image = new Image();
            image.alt = '';
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            image.onerror = () => image.replaceWith('Нет обложки');
            poster.replaceChildren(image);
            image.src = work.cover;
        }
        addPickerBadges(poster, work);
        const description = document.createElement('div');
        description.textContent = work.title;
        const used = cells.flatMap((other, i) => i !== index && other.chosen.id === work.id ? [i + 1] : []);
        if (used.length) {
            const note = document.createElement('small');
            note.textContent = cell.remember ? 'Поменять местами' : `${used.length === 1 ? 'В ячейке' : 'В ячейках'} ${used.join(', ')}`;
            description.append(note);
        }
        card.append(poster, description);
        card.onclick = () => {
            close();
            if (work !== cell.chosen) choose(work);
        };
        list.append(card);
    }
}

/** Сохраняет рабочую область при изменении состава коллажа в том же формате. */
function mountTop(slot: HTMLElement, covers: Map<string, HTMLImageElement>, resolution: HTMLSelectElement, top: TopImage, palette: Palette,
    selection?: (TagSelection & { panel: HTMLElement }) | { cells: TitleCell[]; resize?: (letter: string, count: number) => void }) {
    const urls = top.items.map(item => exportCover(item.cover));
    const reuse = !!slot.querySelector('.collage-stage');
    if (!reuse) slot.innerHTML = `<div class="collage-stage" tabindex="0" role="region" aria-label="Предпросмотр рейтинга">
        <div class="collage-preview"><div class="collage-sheet"><canvas aria-label="Рейтинг"></canvas></div></div>
    </div>
    <div class="collage-actions">
        <div class="collage-zoom">
            ${zoomButton('out', 'Уменьшить')}
            <button type="button" class="text-button" title="Вписать в окно" aria-label="Вписать в окно">100%</button>
            ${zoomButton('in', 'Увеличить')}
        </div>
        ${renderStatusMessage({ className: 'small' })}
        ${renderButton({ label: 'Скачать', variant: 'primary' })}
    </div>`;
    const preview = slot.querySelector<HTMLElement>('.collage-preview')!;
    const sheet = preview.querySelector<HTMLElement>('.collage-sheet')!;
    const canvas = preview.querySelector('canvas')!;
    const status = slot.querySelector<HTMLElement>('[role="status"]')!;
    const button = slot.querySelector<HTMLButtonElement>('.primary')!;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        resolution.closest('details')!.hidden = true;
        status.textContent = 'Браузер не поддерживает создание картинки.';
        button.disabled = true;
        return;
    }
    button.disabled = false;
    status.textContent = '';
    sheet.querySelectorAll('.collage-work, .tier-adjust').forEach(control => control.remove());
    const grid = top.layout !== 'list';
    const painted = new Map<number, ReturnType<typeof drawGridCover>>();
    const sources = new Set(top.items.map(item => item.cover));
    for (const [source, img] of covers) {
        img.onload = null;
        if (grid || !sources.has(source)) img.remove();
        if (!sources.has(source)) covers.delete(source);
    }
    const boxes = grid ? drawGrid(ctx, top, palette) : drawTop(ctx, top, palette);
    const layoutWidth = canvas.width / PREVIEW_SCALE;
    const layoutHeight = canvas.height / PREVIEW_SCALE;
    const fitHeading = () => {
        const crop = headingCrop(top);
        preview.style.setProperty('--ratio', String(layoutWidth / (layoutHeight - crop)));
        sheet.style.marginTop = `-${100 * crop / layoutWidth}%`;
        resolution.closest('details')!.hidden = false;
        for (const option of resolution.options) {
            const scale = Number(option.value);
            option.textContent = `${layoutWidth * scale} × ${(layoutHeight - crop) * scale} px`;
        }
    };
    fitHeading();
    if (!reuse) bindZoom(slot);
    const refreshButtons: (() => void)[] = [];
    /** Обновляет только изменённую ячейку, сохраняя масштаб и положение холста. */
    const redraw = (index: number) => {
        if (selection) {
            refreshButtons[index]!();
            const previous = top.items[index]!.cover;
            if (previous && !selection.cells.some(cell => cell.chosen.cover === previous)) covers.delete(previous);
            top.items[index] = cellItem(selection.cells[index]!);
        }
        urls[index] = exportCover(top.items[index]!.cover);
        painted.delete(index);
        drawGridCell(ctx, boxes[index]!, top, palette, index);
        showCover(index);
        refreshDownload();
    };

    if (selection && 'panel' in selection) mountCategories(selection.panel, selection, redraw);
    if (top.layout === 'tiers' && selection && 'resize' in selection && selection.resize) {
        const resize = selection.resize;
        let first = 0;
        for (const { letter, count, maximum } of top.tiers) {
            const box = tierLabelBox(boxes[first]!.y);
            first += count;
            if (maximum < 2) continue;
            const controls = document.createElement('div');
            controls.className = 'tier-adjust';
            controls.style.cssText = position(box);
            for (const delta of [1, -1]) {
                const control = document.createElement('button');
                control.type = 'button';
                control.onpointerdown = event => event.stopPropagation();
                control.disabled = count + delta < 1 || count + delta > maximum;
                control.setAttribute('aria-label', `${delta > 0 ? 'Добавить' : 'Убрать'} тайтл в ряду ${letter}`);
                control.onclick = () => {
                    const keyboard = control.matches(':focus-visible');
                    resize(letter, count + delta);
                    if (keyboard) {
                        const row = sheet.querySelector(`[data-tier="${letter}"]`)!;
                        const same = row.querySelector<HTMLButtonElement>(delta > 0 ? 'button:first-child' : 'button:last-child')!;
                        (same.disabled ? row.querySelector<HTMLButtonElement>('button:enabled') : same)?.focus({ preventScroll: true });
                    }
                };
                controls.append(control);
            }
            controls.dataset.tier = letter;
            sheet.append(controls);
        }
    }
    boxes.forEach((box, index) => {
        if (selection) {
            refreshButtons.push(addCellSelect(sheet, selection.cells, index, position(box), redraw));
        }
        showCover(index);
    });

    /** Переводит координаты макета в доли листа независимо от разрешения файла. */
    function position({ x, y, w, h }: typeof boxes[number]): string {
        return `left:${100*x/layoutWidth}%;width:${100*w/layoutWidth}%;top:${100*y/layoutHeight}%;height:${100*h/layoutHeight}%`;
    }

    /** Запоздавшая загрузка не должна перекрыть новый выбор. */
    function showCover(index: number): void {
        const item = top.items[index]!;
        if (!item.cover || !urls[index]) return;
        const source = item.cover;
        const cached = covers.get(source);
        const img = cached ?? new Image();
        if (!cached) {
            covers.set(source, img);
            img.draggable = false;
            img.referrerPolicy = 'no-referrer';
            img.onerror = () => {
                img.remove();
                if (covers.get(source) === img) covers.delete(source);
            };
        }
        img.alt = item.title;
        if (grid) {
            if (img.naturalWidth) {
                painted.set(index, drawGridCover(ctx!, boxes[index]!, img, top, palette));
            } else {
                // Один постер может появиться в нескольких категориях до конца загрузки.
                img.onload = () => {
                    img.onload = null;
                    if (!canvas.isConnected || covers.get(source) !== img) return;
                    top.items.forEach((current, i) => {
                        if (current.cover === source) painted.set(i, drawGridCover(ctx!, boxes[i]!, img, top, palette));
                    });
                };
            }
        } else {
            img.style.cssText = position(boxes[index]!);
            if (img.parentNode !== sheet) sheet.append(img);
        }
        if (!cached) img.src = source;
    }

    const refreshDownload = bindCollageDownload(button, status, resolution, async current => {
        const exportPalette = palette;
        const snapshot = { ...top, items: top.items.slice() };
        const size = { scale: Number(resolution.value), crop: headingCrop(snapshot) };
        const images = await Promise.all(urls.map(loadCover));
        if (!current()) return;
        const output = document.createElement('canvas');
        const context = output.getContext('2d')!;
        // Заново рисуем текст и обложки в выбранном разрешении, независимо от предпросмотра.
        if (grid) drawGrid(context, snapshot, exportPalette, size);
        else drawTop(context, snapshot, exportPalette, size);
        images.forEach((img, i) => {
            if (!img) return;
            if (grid) return drawGridCover(context, boxes[i]!, img, snapshot, exportPalette, size.scale);
            const { x, y, w, h } = boxes[i]!;
            const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
            const width = img.naturalWidth * scale;
            const height = img.naturalHeight * scale;
            context.drawImage(img, x + (w - width) / 2, y + (h - height) / 2, width, height);
        });
        return { canvas: output, missing: images.filter((img, i) => urls[i] && !img).length };
    });
    const drawHeading = grid ? drawGridHeading : drawTopHeading;
    return {
        refreshDownload,
        /** При прежней геометрии сетки оставляет неизменившиеся ячейки нетронутыми. */
        updateItems(items: TopImage['items']): boolean {
            if (selection || items.length !== top.items.length) return false;
            const changed = items.flatMap((item, index) => {
                const old = top.items[index]!;
                return item.cover !== old.cover || item.title !== old.title || !Object.is(item.year, old.year) ? [index] : [];
            });
            if (!changed.length) return true;
            if (!grid) return false;
            top.items = items;
            for (const source of covers.keys()) {
                if (!items.some(item => item.cover === source)) covers.delete(source);
            }
            changed.forEach(redraw);
            return true;
        },
        /** Меняет шапку без обновления остальных элементов. */
        heading(heading: string) {
            if (heading === top.heading) return;
            const resized = Boolean(top.heading.trim()) !== Boolean(heading.trim());
            top.heading = heading;
            drawHeading(ctx, top, palette);
            if (resized) fitHeading();
            refreshDownload();
        },
        /** Оставляет обложки, кнопки и незавершённый выбор категории на месте. */
        recolor(next: Palette) {
            if (palette === next) return;
            palette = next;
            refreshDownload();
            if (grid) drawGrid(ctx, top, palette, undefined, painted);
            else drawTop(ctx, top, palette);
        },
    };
}

/** Высота убираемой шапки в координатах макета, без полей и подписи жанра или темы. */
function headingCrop(top: TopImage): number {
    if (top.heading.trim()) return 0;
    if (top.layout === 'tiers') return 94;
    if (top.tag) return top.layout === 'list' ? 105 : 94;
    return { list: 128, wide: 92, genres: 104, opinion: 104, taste: 104 }[top.layout];
}

/** Формирует кнопку изменения масштаба предпросмотра. */
function zoomButton(direction: 'in' | 'out', label: string): string {
    return renderButton({
        variant: 'icon', label, attributes: { 'data-zoom': direction, title: label },
        iconPaths: `<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6${direction === 'in' ? 'M10 7v6' : ''}"/>`,
    });
}

/** Не передаёт внешнему сервису произвольные адреса и параметры из резервных копий. */
function exportCover(cover: string | null): string | null {
    if (!cover) return null;
    if (cover.startsWith('data:') && DEMO_SNAPSHOT.works.some(work => work.coverUrl === cover)) return cover;
    const url = new URL(cover, document.baseURI);
    if (url.origin === location.origin) return url.href;
    if (url.origin !== 'https://shikimori.io' || !/^\/uploads\/poster\/(animes|mangas)\/\d+\/[\w-]+\.(webp|jpg|png)$/.test(url.pathname)) return null;
    return 'https://wsrv.nl/?url=shikimori.io' + url.pathname;
}

/** Ограничивает ожидание недоступной обложки, сохраняя остальные позиции. */
function loadCover(url: string | null): Promise<HTMLImageElement | null> {
    if (!url) return Promise.resolve(null);
    return new Promise(resolve => {
        const image = new Image();
        const timer = setTimeout(() => { image.removeAttribute('src'); resolve(null); }, 15000);
        image.crossOrigin = 'anonymous';
        image.referrerPolicy = 'no-referrer';
        image.onload = () => { clearTimeout(timer); resolve(image); };
        image.onerror = () => { clearTimeout(timer); resolve(null); };
        image.src = url;
    });
}

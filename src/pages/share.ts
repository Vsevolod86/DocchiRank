import { title } from '../entities/anime/anime-card';
import { tagOptions, tagRanking, workTags } from '../entities/collection/genres';
import type { Collection, WorkTagKind } from '../entities/collection/model';
import { tierEnds, tierPositions } from '../features/collection/tier-list';
import { downloadBlob } from '../shared/lib/download';
import { renderButton } from '../shared/ui/button';
import { bindDialogClose } from '../shared/ui/dialog';
import { renderInput } from '../shared/ui/input';
import { renderSelect } from '../shared/ui/select';
import { bindZoom } from '../widgets/collage-zoom';
import { drawGrid, drawGridCell, drawGridCover, drawGridHeading } from '../widgets/cover-grid';
import { drawTop, drawTopHeading, palettes, tierLevels, type Palette, type TopImage } from '../widgets/top-image';
import { tierOptions } from '../widgets/tier-options';
import type { PageView } from './page-view';

const QUICK_CHOICES = 3;

/** Сохраняет раскладку и выбранные тайтлы по идентификаторам. */
interface SavedTags {
    cells: string[];
    titles: Map<string, string>;
}

interface ShareDraft {
    layout: string;
    formats: Map<string, FormatDraft>;
    tags: Map<number, SavedTags>;
    tierTitles: Map<string, string>;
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
    private readonly drafts = new Map<string, ShareDraft>();
    private capture: (() => void) | undefined;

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
export function sharePage(collection: Collection, drafts: ShareDrafts, orderedGroups?: readonly (readonly string[])[]): PageView {
    const works = new Map(collection.works.map(work => [work.id, work]));
    const currentYear = new Date().getFullYear();
    const places = new Map<string, number>();
    orderedGroups?.forEach((group, place) => group.forEach(id => places.set(id, place)));
    const ranked = collection.orderedIds.map((id, index) => {
        const work = works.get(id)!;
        return {
            id, place: places.get(id) ?? index, genres: work.genres, themes: work.themes, russian: title(work), original: work.name,
            cover: work.coverUrl, year: Number(work.releaseDate?.slice(0, 4)),
        };
    });
    const heading = collection.media === 'anime' ? 'Мой аниме-топ' : 'Мой топ манги и ранобэ';
    const tag = tagRanking(collection)?.tag.name ?? '';
    const author = collection.profile.nickname;
    return {
        content: `<section class="share-page">
            <div class="section-heading">
                <h1 tabindex="-1">Поделись впечатлениями</h1>
                ${layoutSelect()}
            </div>
            <div id="share-top"></div>
        </section>`,
        panel: {
            className: 'filter-panel share-panel', label: 'Настройки коллажа',
            sections: { settings: shareOptions(ranked.some(item => item.year <= currentYear)) },
        },
        details: [{ id: 'share-top', markup: JSON.stringify({ ranked, heading, tag, author, currentYear }), replace: mount }],
    };

    /** Привязывает настройки к текущему рейтингу и сохраняет масштаб при их смене. */
    function mount(slot: HTMLElement, _markup: string, panel: HTMLElement): void {
        const settings = panel.querySelector<HTMLFormElement>('.share-options')!;
        const field = settings.querySelector<HTMLInputElement>('[name="share-heading"]')!;
        const resetHeading = settings.querySelector<HTMLButtonElement>('.share-heading-reset')!;
        const layoutField = slot.closest('.share-page')!.querySelector<HTMLSelectElement>('[name="share-layout"]')!;
        const listOptions = settings.querySelector<HTMLElement>('.share-list-options')!;
        const paletteField = settings.querySelector<HTMLElement>('.share-palettes')!;
        const tagPanel = settings.querySelector<HTMLElement>('.share-tags')!;
        const tierPanel = settings.querySelector<HTMLElement>('.share-tier-options')!;
        const selections = new Map<number, TagSelection>();
        const groups = [...settings.querySelectorAll('details')];
        const draft = drafts.open(collection.id, () => {
            saveFormat();
            const tags = new Map(draft?.tags);
            for (const [period, selection] of selections) {
                tags.set(period, {
                    cells: selection.cells.map(cell => cell.id),
                    titles: new Map(selection.options.filter(tag => tag.assigned).map(tag => [tag.id, tag.chosen.id])),
                });
            }
            return { layout: activeLayout, formats, tags, tierTitles };
        });
        const tierTitles = new Map(draft?.tierTitles);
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
        layoutField.oninput = () => {
            saveFormat();
            activeLayout = layoutField.value;
            restoreFormat();
        };
        settings.oninput = event => {
            if (event.target === field) {
                field.dataset.edited = 'true';
                resetHeading.disabled = false;
                preview?.heading(field.value);
                return;
            }
            if (event.target instanceof HTMLInputElement && event.target.name === 'palette') {
                preview?.recolor(palettes[Number(event.target.value)]!);
                return;
            }
            update();
        };
        restoreFormat();

        /** Запоминает форму и положение коллажа до переключения формата или вкладки. */
        function saveFormat(): void {
            const stage = slot.querySelector<HTMLElement>('.share-stage');
            formats.set(activeLayout, {
                fields: new FormData(settings), edited: !!field.dataset.edited,
                expanded: groups.map(group => group.open), zoom: slot.style.getPropertyValue('--zoom'),
                left: stage?.scrollLeft ?? 0, top: stage?.scrollTop ?? 0,
            });
        }

        /** При первом открытии формата использует его собственные исходные настройки. */
        function restoreFormat(): void {
            const saved = formats.get(activeLayout);
            layoutField.value = activeLayout;
            settings.reset();
            paletteField.innerHTML = paletteOptions(activeLayout);
            if (saved) {
                for (const input of settings.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) {
                    const value = saved.fields.get(input.name);
                    if (typeof value !== 'string' || input.disabled) continue;
                    if (input instanceof HTMLInputElement && input.type === 'radio') input.checked = input.value === value;
                    else input.value = value;
                }
            }
            if (saved?.edited) field.dataset.edited = 'true';
            else delete field.dataset.edited;
            groups.forEach((group, i) => { group.open = saved?.expanded[i] ?? true; });
            preview = undefined;
            slot.replaceChildren();
            slot.style.setProperty('--zoom', saved?.zoom ?? '');
            update();
            const stage = slot.querySelector<HTMLElement>('.share-stage');
            if (saved && stage) {
                stage.scrollLeft = saved.left;
                stage.scrollTop = saved.top;
            }
        }

        /** Ограничивает период текущим календарным годом и заново нумерует места. */
        function update(): void {
            const options = new FormData(settings);
            const value = activeLayout;
            const layout = value === 'grid' || value === 'wide' || value === 'genres' || value === 'tiers' ? value : 'list';
            tierPanel.hidden = layout !== 'tiers';
            listOptions.hidden = layout !== 'list';
            tagPanel.hidden = true;
            const years = Number(options.get('share-years') ?? 0);
            const period = years === 0 ? 'всё время' : years === 1 ? 'год' : years === 3 ? '3 года' : `${years} лет`;
            const name = layout === 'tiers' ? 'Мой тир-лист' : layout === 'genres' ? 'Мои фавориты' : heading;
            automaticHeading = layout !== 'list' && !years ? name : `${name} за ${period}`;
            resetHeading.disabled = !field.dataset.edited;
            if (!field.dataset.edited) field.value = automaticHeading;
            const original = options.get('share-title') === 'original';
            const filtered = years ? ranked.filter(({ year }) => year > currentYear - years && year <= currentYear) : ranked;
            if (!filtered.length) {
                preview = undefined;
                slot.innerHTML = '<p class="empty-state" role="status">За этот период нет тайтлов. Увеличь период в настройках.</p>';
                return;
            }
            const palette = palettes[Number(options.get('palette'))]!;
            if (layout === 'tiers') {
                const ends = tierEnds(filtered);
                const limit = Number(options.get('tier-count'));
                const tiers = [];
                const cells: TitleCell[] = [];
                for (const [i, { letter, color }] of tierLevels.entries()) {
                    const row = filtered.slice(ends[i - 1] ?? 0, ends[i]!)
                        .map((item, index) => ({ ...item, rank: index + 1, title: item.russian }));
                    if (!row.length) continue;
                    const count = Math.min(row.length, limit);
                    tiers.push({ letter, color, count });
                    cells.push(...tierCells(row, count, letter, years, tierTitles));
                }
                const items = cells.map(cellItem);
                preview = mountTop(slot, covers, { layout, heading: field.value, tag, author, tiers, items, limit }, palette, { cells });
                return;
            }
            if (layout === 'genres') {
                let selection = selections.get(years);
                if (!selection) {
                    const candidates = filtered.map(item => works.get(item.id)!);
                    const entries = filtered.map((item, index) => ({ ...item, rank: index + 1, title: item.russian }));
                    const categories = (kind: WorkTagKind): Category[] => tagOptions(candidates, kind).map(tag => {
                        const matches = entries.filter((_, i) => workTags(candidates[i], kind).some(t => t.id === tag.id));
                        return {
                            id: `${kind}:${tag.id}`, label: tag.name, kind,
                            works: matches, chosen: matches[0]!, assigned: false,
                        };
                    });
                    const genres = categories('genre');
                    const themes = categories('theme');
                    const options = [...genres, ...themes];
                    const saved = draft?.tags.get(years);
                    const cells = defaultCells(genres, themes);
                    if (saved) {
                        for (const tag of options) {
                            const chosen = tag.works.find(work => work.id === saved.titles.get(tag.id));
                            if (chosen) {
                                tag.chosen = chosen;
                                tag.assigned = true;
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
                    fillUnassignedCells(cells);
                    selection = { options, cells };
                    selections.set(years, selection);
                }
                if (!selection.cells.length) {
                    preview = undefined;
                    slot.innerHTML = '<p class="empty-state" role="status">За этот период нет тайтлов с жанрами или темами.</p>';
                    return;
                }
                const items = selection.cells.map(cellItem);
                preview = mountTop(slot, covers, { layout, heading: field.value, tag, author, items }, palette, { ...selection, panel: tagPanel });
                return;
            }
            const items = filtered.slice(0, layout === 'grid' ? 9 : 10).map((item, index) => ({
                rank: index + 1, title: original ? item.original : item.russian, cover: item.cover, year: item.year,
            }));
            if (preview?.updateItems(items)) {
                preview.heading(field.value);
                return;
            }
            preview = mountTop(slot, covers, { layout, heading: field.value, tag, author, items }, palette);
        }
    }
}

/** Выводит выбор формата над предпросмотром коллажа. */
function layoutSelect(): string {
    return `<span class="share-select">
        <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/></svg>
        ${renderSelect({ name: 'share-layout', attributes: { 'aria-label': 'Формат коллажа' }, value: 'wide', appearance: 'outlined', options: [
            { value: 'list', label: 'Список' }, { value: 'grid', label: 'Сетка 3 × 3' }, { value: 'wide', label: 'Сетка 5 × 2' },
            { value: 'genres', label: 'Жанры и темы' }, { value: 'tiers', label: 'Тир-лист' },
        ] })}
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
    </span>`;
}

/** Формирует настройки общей боковой панели и мобильного диалога. */
function shareOptions(dated: boolean): string {
    return `<form class="panel-section share-options">
        <div class="panel-section-heading"><h2>Настройки</h2></div>
        <label class="share-field">Год выпуска
            <span class="share-select">
                <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h2m-7 3h2"/></svg>
                ${renderSelect({ name: 'share-years', value: '0', disabled: !dated, appearance: 'outlined', options: [
                    { value: '1', label: '1 год' }, { value: '3', label: '3 года' },
                    { value: '5', label: '5 лет' }, { value: '10', label: '10 лет' }, { value: '0', label: 'Всё время' },
                ] })}
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
            </span>
        </label>
        ${dated ? '' : '<p class="small muted">Годы выпуска неизвестны.</p>'}
        <div class="share-field">
            <label for="share-heading">Заголовок коллажа</label>
            <div class="share-heading-row">
                ${renderInput({ type: 'text', name: 'share-heading', value: '', autocomplete: 'off', appearance: 'outlined',
                    attributes: { id: 'share-heading' } })}
                ${renderButton({
                    label: 'Сбросить заголовок', variant: 'icon', className: 'share-heading-reset',
                    attributes: { title: 'Вернуть автоматический заголовок' },
                    iconPaths: '<path d="M20 10a8.25 8.25 0 1 0 .1 4M20 4v6h-6"/>',
                })}
            </div>
        </div>
        ${tierOptions()}
        <details class="share-palette-group" open>
            <summary>Палитра</summary>
            <fieldset class="share-palettes" aria-label="Палитра">${paletteOptions('wide')}</fieldset>
        </details>
        <div class="share-list-options">
            <fieldset class="share-switch"><legend>Названия тайтлов</legend>
                <label><input type="radio" name="share-title" value="russian" checked>Русские</label>
                <label><input type="radio" name="share-title" value="original">Оригинальные</label>
            </fieldset>
        </div>
        <details class="share-tags" open hidden>
            <summary>Выбор категорий</summary>
            <p role="status"></p>
            <details open><summary>Жанры</summary><div class="share-tag-list" data-kind="genre"></div></details>
            <details open><summary>Темы</summary><div class="share-tag-list" data-kind="theme"></div></details>
        </details>
    </form>`;
}

/** Ставит палитру выбранного макета первой, сохраняя три общие палитры. */
function paletteOptions(layout: string): string {
    const choices = layout === 'tiers' ? [5, 0, 1, 2] : layout === 'grid' || layout === 'genres' ? [3, 0, 1, 2] : layout === 'wide' ? [4, 0, 1, 2] : [0, 1, 2];
    return choices.map((index, position) => {
        const { name, paper, ink, accent } = palettes[index]!;
        return `<label>
            <input type="radio" name="palette" value="${index}" ${position === 0 ? 'checked' : ''}>
            <span style="background:linear-gradient(90deg,${paper} 40%,${ink} 40% 70%,${accent} 70%)"></span>${name}
        </label>`;
    }).join('');
}

type RankedTitle = TopImage['items'][number] & { id: string };

/** Выбор тайтла из списка своей категории или тира. */
interface TitleCell {
    label: string;
    works: RankedTitle[];
    chosen: RankedTitle;
    remember?: (id: string) => void;
}

/** Сохраняет ручные позиции, пока тайтл входит в тир, и заполняет остальные без повторов. */
function tierCells(works: RankedTitle[], count: number, letter: string, years: number, saved: Map<string, string>): TitleCell[] {
    const used = new Set<string>();
    const slots = tierPositions(letter, works.length, count).map((position, index) => {
        const key = `${years}:${letter}:${index}`;
        // После расширения ряда ранее скрытый тайтл уже может занимать видимую позицию.
        const id = saved.get(key);
        const chosen = id && !used.has(id) ? works.find(work => work.id === id) : undefined;
        if (chosen) used.add(chosen.id);
        return { key, chosen, position };
    });
    return slots.map(({ key, chosen, position }) => {
        const preferred = works[position]!;
        const work = chosen ?? (used.has(preferred.id) ? works.find(option => !used.has(option.id))! : preferred);
        used.add(work.id);
        return { label: 'Тир ' + letter, works, chosen: work, remember: id => saved.set(key, id) };
    });
}

/** Ручной выбор остаётся за категорией при перестановке ячеек. */
interface Category extends TitleCell {
    id: string;
    kind: WorkTagKind;
    assigned: boolean;
}

/** Доступные категории и текущая раскладка для одного периода. */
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

/** Заполняет новые ячейки по порядку, не меняя уже выбранные тайтлы. */
function fillUnassignedCells(cells: Category[]): void {
    const used = new Set(cells.filter(cell => cell.assigned).map(cell => cell.chosen.id));
    for (const cell of cells) {
        if (cell.assigned) continue;
        const leaders = cell.works.slice(0, QUICK_CHOICES);
        cell.chosen = leaders.find(work => !used.has(work.id)) ?? leaders[0]!;
        cell.assigned = true;
        used.add(cell.chosen.id);
    }
}

/** Возвращает общие данные ячейки для предпросмотра и PNG. */
function cellItem(cell: TitleCell): TopImage['items'][number] {
    return 'kind' in cell ? { ...cell.chosen, caption: cell.label } : cell.chosen;
}

/** Выделяет занятые позиции и меняет категории прямо в панели настроек. */
function mountCategories(panel: HTMLElement, { cells, options }: TagSelection, redraw: (index: number) => void): void {
    let pending: Category | undefined;
    panel.hidden = false;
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
                if (first >= 0) cells[first] = tag;
                if (second >= 0) cells[second] = pending;
                fillUnassignedCells(cells);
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
    control.className = 'share-work';
    control.style.cssText = position;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.title = 'Смена тайтла';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.onpointerdown = event => event.stopPropagation();
    trigger.onclick = () => {
        const cell = cells[index]!;
        showCellOptions(preview.closest<HTMLElement>('#share-top')!, cells, index, work => {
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

/** Для тира отдаёт приоритет текущему тайтлу и ещё не занятым обложкам. */
function quickChoices(cells: TitleCell[], cell: TitleCell): RankedTitle[] {
    if (!cell.remember || cell.works.length <= QUICK_CHOICES) return cell.works.slice(0, QUICK_CHOICES);
    const used = new Set(cells.map(other => other.chosen.id));
    const free = cell.works.filter(work => !used.has(work.id));
    const occupied = cell.works.filter(work => work !== cell.chosen && used.has(work.id));
    return [cell.chosen, ...free, ...occupied].slice(0, QUICK_CHOICES);
}

/** Показывает лидеров категории и отмечает совпадения с другими ячейками. */
function showCellOptions(slot: HTMLElement, cells: TitleCell[], index: number, choose: (work: RankedTitle) => void): void {
    const cell = cells[index]!;
    const dialog = document.createElement('dialog');
    dialog.className = 'settings-dialog share-picker';
    const quick = quickChoices(cells, cell);
    dialog.style.setProperty('--card-count', String(quick.length));
    dialog.setAttribute('aria-labelledby', 'share-picker-title');
    dialog.innerHTML = `<header class="settings-dialog-heading">
        <h2 id="share-picker-title"></h2>
        ${renderButton({ label: 'Закрыть', variant: 'icon', iconPaths: '<path d="m6 6 12 12M18 6 6 18"/>' })}
    </header>
    <div class="share-picker-body">
        <div class="share-picker-options"></div>
    </div>`;
    dialog.querySelector('h2')!.textContent = `Смена тайтла · ${cell.label}`;
    const list = dialog.querySelector<HTMLElement>('.share-picker-options')!;
    quick.forEach(addCard);
    if (cell.works.length > quick.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'text-button share-picker-more';
        const current = cell.works.indexOf(cell.chosen);
        more.textContent = `Показать все (${cell.works.length})` + (!quick.includes(cell.chosen) ? ` · выбран №${current + 1}` : '');
        list.after(more);
        more.onclick = () => {
            more.remove();
            dialog.classList.add('expanded');
            list.replaceChildren();
            cell.works.forEach(addCard);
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
                cards.forEach((card, i) => { card.hidden = !cell.works[i]!.title.toLowerCase().includes(query); });
                empty.hidden = cards.some(card => !card.hidden);
                list.scrollTop = 0;
            };
            search.focus();
        };
    }
    bindDialogClose(dialog, dialog.querySelector('.icon-button')!, close);
    dialog.onclick = event => { if (event.target === dialog) close(); };
    slot.append(dialog);
    dialog.showModal();
    list.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();

    /** Создаёт карточку только при открытии соответствующей части списка. */
    function addCard(work: RankedTitle): void {
        const card = document.createElement('button');
        card.type = 'button';
        card.value = work.id;
        card.setAttribute('aria-pressed', String(work === cell.chosen));
        const poster = document.createElement('span');
        poster.textContent = 'Нет обложки';
        if (work.cover && exportCover(work.cover)) {
            const image = new Image();
            image.alt = '';
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            image.onerror = () => { poster.textContent = 'Нет обложки'; };
            poster.replaceChildren(image);
            image.src = work.cover;
        }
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
    /** Возвращает фокус в сетку и удаляет список до следующего открытия. */
    function close(): void {
        dialog.close();
        dialog.remove();
    }
}

/** Сохраняет рабочую область при изменении состава коллажа в том же формате. */
function mountTop(slot: HTMLElement, covers: Map<string, HTMLImageElement>, top: TopImage, palette: Palette,
    selection?: (TagSelection & { panel: HTMLElement }) | { cells: TitleCell[] }) {
    const urls = top.items.map(item => exportCover(item.cover));
    const reuse = !!slot.querySelector('.share-stage');
    if (!reuse) slot.innerHTML = `<div class="share-stage" tabindex="0" role="region" aria-label="Предпросмотр рейтинга">
        <div class="share-preview"><div class="share-sheet"><canvas aria-label="Рейтинг"></canvas></div></div>
    </div>
    <div class="share-actions">
        <div class="share-zoom">
            ${zoomButton('out', 'Уменьшить')}
            <button type="button" class="text-button" title="Вписать в окно" aria-label="Вписать в окно">100%</button>
            ${zoomButton('in', 'Увеличить')}
        </div>
        <p class="small" role="status"></p>
        ${renderButton({ label: 'Скачать PNG', variant: 'primary' })}
    </div>`;
    const preview = slot.querySelector<HTMLElement>('.share-preview')!;
    const sheet = preview.querySelector<HTMLElement>('.share-sheet')!;
    const canvas = preview.querySelector('canvas')!;
    const status = slot.querySelector<HTMLElement>('[role="status"]')!;
    const button = slot.querySelector<HTMLButtonElement>('.primary')!;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        status.textContent = 'Браузер не поддерживает создание картинки.';
        button.disabled = true;
        return;
    }
    button.disabled = false;
    status.textContent = '';
    sheet.querySelectorAll('.share-work').forEach(control => control.remove());
    const grid = top.layout !== 'list';
    const painted = new Map<number, ReturnType<typeof drawGridCover>>();
    const sources = new Set(top.items.map(item => item.cover));
    for (const [source, img] of covers) {
        img.onload = null;
        if (grid || !sources.has(source)) img.remove();
        if (!sources.has(source)) covers.delete(source);
    }
    const boxes = grid ? drawGrid(ctx, top, palette) : drawTop(ctx, top, palette);
    const fitHeading = () => {
        const crop = headingCrop(top);
        preview.style.setProperty('--ratio', String(canvas.width / (canvas.height - crop)));
        sheet.style.marginTop = `-${100 * crop / canvas.width}%`;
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
        if (!button.disabled) status.textContent = '';
    };

    if (selection && 'panel' in selection) mountCategories(selection.panel, selection, redraw);
    boxes.forEach(({ x, y, w, h }, index) => {
        if (selection) {
            const position = `left:${200*x/canvas.width}%;width:${200*w/canvas.width}%;top:${200*y/canvas.height}%;height:${200*h/canvas.height}%`;
            refreshButtons.push(addCellSelect(sheet, selection.cells, index, position, redraw));
        }
        showCover(index);
    });

    /** Запоздавшая загрузка не должна перекрыть новый выбор. */
    function showCover(index: number): void {
        const { x, y, w, h } = boxes[index]!;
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
                painted.set(index, drawGridCover(ctx!, boxes[index]!, img, top, palette, index));
            } else {
                // Один постер может появиться в нескольких категориях до конца загрузки.
                img.onload = () => {
                    img.onload = null;
                    if (!canvas.isConnected || covers.get(source) !== img) return;
                    top.items.forEach((current, i) => {
                        if (current.cover === source) painted.set(i, drawGridCover(ctx!, boxes[i]!, img, top, palette, i));
                    });
                };
            }
        } else {
            img.style.cssText = `left:${100*x/canvas.width}%;top:${100*y/canvas.height}%;width:${100*w/canvas.width}%;height:${100*h/canvas.height}%`;
            if (img.parentNode !== sheet) sheet.append(img);
        }
        if (!cached) img.src = source;
    }

    button.onclick = async function download() {
        const exportPalette = palette;
        button.disabled = true;
        status.textContent = 'Готовим картинку…';
        try {
            const snapshot = { ...top, items: top.items.slice() };
            const crop = headingCrop(snapshot);
            const output = document.createElement('canvas');
            output.width = canvas.width;
            output.height = canvas.height - crop;
            const context = output.getContext('2d')!;
            context.imageSmoothingQuality = 'high';
            // Прямые обложки в предпросмотре не разрешают чтение пикселей через Canvas.
            if (grid) drawGrid(context, snapshot, exportPalette, crop);
            else {
                context.translate(0, -crop);
                context.drawImage(canvas, 0, 0);
            }
            const images = await Promise.all(urls.map(loadCover));
            if (!canvas.isConnected || button.onclick !== download) return;
            images.forEach((img, i) => {
                if (!img) return;
                if (grid) return drawGridCover(context, boxes[i]!, img, snapshot, exportPalette, i);
                const { x, y, w, h } = boxes[i]!;
                const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
                const width = img.naturalWidth * scale;
                const height = img.naturalHeight * scale;
                context.drawImage(img, x + (w - width) / 2, y + (h - height) / 2, width, height);
            });
            const blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve, 'image/png'));
            if (!canvas.isConnected || button.onclick !== download) return;
            if (!blob) throw new Error();
            downloadBlob('DocchiRank-top.png', blob);
            const missing = images.filter(img => !img).length;
            status.textContent = missing ? `В PNG отсутствуют обложки (${missing}). Можно попробовать скачать ещё раз.` : '';
        } catch {
            if (button.onclick === download) status.textContent = 'Не удалось создать PNG. Попробуй ещё раз.';
        } finally {
            if (button.onclick === download) button.disabled = false;
        }
    };
    const drawHeading = grid ? drawGridHeading : drawTopHeading;
    return {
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
        },
        /** Оставляет обложки, кнопки и незавершённый выбор категории на месте. */
        recolor(next: Palette) {
            if (palette === next) return;
            palette = next;
            if (grid) drawGrid(ctx, top, palette, 0, painted);
            else drawTop(ctx, top, palette);
        },
    };
}

/** Убирает шапку в пикселях PNG, оставляя поля и отдельную подпись жанра или темы. */
function headingCrop(top: TopImage): number {
    if (top.heading.trim()) return 0;
    if (top.layout === 'tiers') return 2 * 94;
    if (top.tag) return 2 * (top.layout === 'list' ? 105 : 94);
    return 2 * ({ list: 128, grid: 140, wide: 92, genres: 104 })[top.layout];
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

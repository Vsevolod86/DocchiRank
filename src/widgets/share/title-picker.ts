import { i18n, format } from '../../shared/i18n/i18n';
import { chooseTitle, replacementOptions, type CellSelection, type RankedTitle, type TitleCell } from '../../features/share/collage-cells';
import { previewCover } from '../../integrations/cover-loader';
import { showTemporaryDialog, renderDialogHeader } from '../../shared/ui/dialog';

const QUICK_CHOICES = 3;

/** Открывает карточки тайтлов с обложки, сохраняя перемещение увеличенной сетки. */
export function addCellSelect(preview: HTMLElement, selection: CellSelection, index: number, position: string,
    redraw: (index: number) => void): () => void {
    const { cells } = selection;
    const control = document.createElement('span');
    control.className = 'collage-work';
    control.style.cssText = position;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.title = i18n.share.changeTitle;
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.onpointerdown = event => event.stopPropagation();
    trigger.onclick = () => {
        showCellOptions(preview.closest<HTMLElement>('#collage-top')!, cells, index, work => {
            chooseTitle(selection, index, work).forEach(redraw);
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
        trigger.setAttribute('aria-label', format(i18n.share.changeTitleWithName, { label: cell.label, title: cell.chosen.title }));
    }
}

/** Показывает крайние группы охвата и оценки Shikimori независимо друг от друга. */
function addPickerBadges(poster: HTMLElement, { popularity, ratings }: RankedTitle): void {
    const badges = document.createElement('span');
    badges.className = 'collage-picker-badges';
    if (popularity === 'popular') badge('popular', i18n.share.popular, i18n.share.highReachOnShikimori);
    if (popularity === 'niche') badge('niche', i18n.share.niche, i18n.share.lowReachOnShikimori);
    if (ratings?.group.endsWith('-high')) badge('high', i18n.share.acclaimed, i18n.share.aboveBaseline);
    if (ratings?.group.endsWith('-low')) badge('low', i18n.share.criticized, i18n.share.belowBaseline);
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
    dialog.dataset.cellIndex = String(index);
    const works = replacementOptions(cell, cells);
    const quick = works.slice(0, QUICK_CHOICES);
    dialog.style.setProperty('--card-count', String(quick.length));
    dialog.setAttribute('aria-labelledby', 'collage-picker-title');
    dialog.innerHTML = renderDialogHeader({
        headerClass: 'settings-dialog-heading', headingId: 'collage-picker-title',
        title: format(i18n.share.changeTitleLabel, { label: cell.label }), closeLabel: i18n.common.close,
    }) + '<div class="collage-picker-body"><div class="collage-picker-options"></div></div>';
    const list = dialog.querySelector<HTMLElement>('.collage-picker-options')!;
    quick.forEach(addCard);
    if (works.length > quick.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'text-button collage-picker-more';
        const current = works.indexOf(cell.chosen);
        more.textContent = format(i18n.share.showAll, { count: works.length }) + (!quick.includes(cell.chosen) ? ` ${format(i18n.share.selected, { count: current + 1 })}` : '');
        list.after(more);
        more.onclick = () => {
            more.remove();
            dialog.classList.add('expanded');
            list.replaceChildren();
            works.forEach(addCard);
            const search = document.createElement('input');
            search.type = 'search';
            search.className = 'input-field input-field--outlined';
            search.placeholder = i18n.share.searchByTitle;
            search.setAttribute('aria-label', search.placeholder);
            const empty = document.createElement('p');
            empty.textContent = i18n.share.noResults;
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
        poster.textContent = i18n.share.noCover;
        const url = previewCover(work.cover);
        if (url) {
            const image = new Image();
            image.alt = '';
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            image.onerror = () => image.replaceWith(i18n.share.noCover);
            poster.replaceChildren(image);
            image.src = url;
        }
        addPickerBadges(poster, work);
        const description = document.createElement('div');
        description.textContent = work.title;
        const used = cells.flatMap((other, i) => i !== index && other.chosen.id === work.id ? [i + 1] : []);
        if (used.length) {
            const note = document.createElement('small');
            note.textContent = cell.remember ? i18n.share.swap : `${used.length === 1 ? i18n.share.inCell : i18n.share.inCells} ${used.join(', ')}`;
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

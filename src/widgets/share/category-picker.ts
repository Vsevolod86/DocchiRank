import { i18n, format } from '../../shared/i18n/i18n';
import { exchangeCategories } from '../../features/share/category-selection';
import type { Category, TagSelection } from '../../features/share/collage-cells';

/** Выделяет занятые позиции и меняет категории прямо в панели настроек. */
export function mountCategories(panel: HTMLElement, selection: TagSelection, redraw: (index: number) => void): void {
    const { cells, options } = selection;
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
                const changed = exchangeCategories(selection, pending, tag);
                if (!changed.length) {
                    hint.textContent = i18n.share.noReplacements;
                    return;
                }
                pending = undefined;
                changed.forEach(redraw);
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
        hint.textContent = !pending ? i18n.share.swapHint
            : cells.includes(pending) ? format(i18n.share.whatShouldReplace, { label: pending.label }) : format(i18n.share.whatShouldReplaceLabel, { label: pending.label });
        buttons.forEach((button, i) => {
            const tag = options[i]!;
            const index = cells.indexOf(tag);
            if (index >= 0) button.dataset.cell = String(index + 1);
            else delete button.dataset.cell;
            button.setAttribute('aria-pressed', String(tag === pending));
            button.setAttribute('aria-label', index >= 0 ? format(i18n.share.cell, { label: tag.label, cell: index + 1 }) : tag.label);
        });
    }
}

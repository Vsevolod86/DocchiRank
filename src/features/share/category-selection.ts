import { tagName, tagOptions, workTags } from '../../entities/work/tags';
import type { WorkTagKind } from '../../entities/work/model';
import type { ShareTitle } from './share-view-data';
import type { ShareDraft } from './share-drafts';
import { categoryCoverOptions } from './category-covers';
import type { Category, RankedTitle, TagSelection } from './collage-cells';

export function categorySelection(filtered: ShareTitle[], selectionKey: string, draft: ShareDraft): TagSelection {
    const entries = filtered.map((item, index) => ({ ...item, rank: index + 1, title: item.russian }));
    function categories(kind: WorkTagKind): Category[] {
        const byTag = new Map<string, RankedTitle[]>();
        for (const work of entries) {
            for (const tag of workTags(work, kind)) {
                const matches = byTag.get(tag.id);
                if (!matches) byTag.set(tag.id, [work]);
                else if (matches.at(-1) !== work) matches.push(work);
            }
        }
        return tagOptions(entries, kind).map(tag => {
            const works = byTag.get(tag.id)!;
            return {
                id: `${kind}:${tag.id}`, label: tagName(tag), kind,
                works, chosen: works[0]!, assigned: undefined,
            };
        });
    }
    const genres = categories('genre');
    const themes = categories('theme');
    const options = [...genres, ...themes];
    const saved = draft.tags.get(selectionKey);
    // Путь постера и название произведения не влияют на автоподбор.
    const source = JSON.stringify(entries.map(item => [
        item.id, item.ratings?.user.zScore, item.franchise, item.genres.map(tag => tag.id), item.themes.map(tag => tag.id),
    ]));
    const restoreGrid = saved?.source === source;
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
    const visible: Category[] = [];
    for (const cell of cells) {
        if (!occupied.includes(cell)) {
            if (!assignCategory(cell, occupied)) continue;
            occupied.push(cell);
        }
        visible.push(cell);
        if (visible.length === 9) break;
    }
    return {
        cells: visible, options,
        save() {
            draft.tags.set(selectionKey, {
                source, cells: visible.map(cell => cell.id),
                titles: new Map(options.filter(tag => tag.assigned).map(tag =>
                    [tag.id, { id: tag.chosen.id, manual: tag.assigned === 'manual' }])),
            });
        },
    };
}

/** Меняет категории местами или подбирает свободную обложку для входящей категории. */
export function exchangeCategories(selection: TagSelection, from: Category, to: Category): number[] {
    const { cells } = selection;
    const first = cells.indexOf(from);
    const second = cells.indexOf(to);
    if ((first < 0 && second < 0) || from === to) return [];
    const incoming = first < 0 ? from : second < 0 ? to : undefined;
    if (incoming && !assignCategory(incoming, cells.filter((_, i) => i !== Math.max(first, second)))) return [];
    if (first >= 0) cells[first] = to;
    if (second >= 0) cells[second] = from;
    selection.save();
    return [second, first].filter(i => i >= 0);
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

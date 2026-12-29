import type { WorkTagKind } from '../../entities/collection/model';
import { categoryCoverOptions } from './category-covers';
import type { TopImage } from './collage-formats';
import type { ClassifiedTitle } from './collage-presets';
import { tierReplacementOptions, type TierLetter } from './tier-list';

export type RankedTitle = TopImage['items'][number] & ClassifiedTitle;

/** Выбор тайтла из списка своей категории или тира. */
export interface TitleCell {
    label: string;
    tier?: TierLetter;
    works: RankedTitle[];
    chosen: RankedTitle;
    remember?: (id: string) => void;
}

/** Ручной выбор остаётся за категорией при перестановке ячеек. */
export interface Category extends TitleCell {
    id: string;
    kind: WorkTagKind;
    assigned: 'auto' | 'manual' | undefined;
}

/** Доступные категории и текущая раскладка для одного сочетания фильтров. */
export interface TagSelection {
    options: Category[];
    cells: Category[];
    save(): void;
}

export type CellSelection = TagSelection | { cells: TitleCell[] };

/** В категориях допустим повтор, а в пределах ряда две обложки меняются местами. */
export function chooseTitle(selection: CellSelection, index: number, work: RankedTitle): number[] {
    const cell = selection.cells[index]!;
    if (cell.chosen === work || !cell.works.includes(work)) return [];
    const changed = [index];
    if ('options' in selection) {
        selection.cells[index]!.assigned = 'manual';
    } else {
        const occupied = selection.cells.findIndex(other => other.works === cell.works && other.chosen.id === work.id);
        if (occupied >= 0) {
            const other = selection.cells[occupied]!;
            other.chosen = cell.chosen;
            other.remember?.(other.chosen.id);
            changed.unshift(occupied);
        }
        cell.remember?.(work.id);
    }
    cell.chosen = work;
    if ('options' in selection) selection.save();
    return changed;
}

/** Возвращает общие данные ячейки для предпросмотра и экспорта. */
export function cellItem(cell: TitleCell): TopImage['items'][number] {
    return 'kind' in cell ? { ...cell.chosen, caption: cell.label } : cell.chosen;
}

/** Считает заменяемую ячейку свободной, сохраняя общий массив тира для обмена обложками. */
export function replacementOptions(cell: TitleCell, cells: readonly TitleCell[]): RankedTitle[] {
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

import { i18n } from '../../shared/i18n/i18n';
import { categorySelection } from './category-selection';
import { cellItem, type CellSelection, type RankedTitle, type TitleCell } from './collage-cells';
import { collageFormats, isCollagePreset, tierLevels, type CollagePreset, type TopImage } from './collage-formats';
import { presetGroups } from './collage-presets';
import { filterCollageTitles } from './collage-selection';
import type { FormatSettings, SavedTier, ShareDraft } from './share-drafts';
import type { ShareTitle, ShareViewData } from './share-view-data';
import { tierCoverPositions, tierEnds, type TierLetter } from './tier-list';

export interface Collage {
    top: TopImage;
    selection?: CellSelection;
}

/** Применяет фильтры один раз для счётчиков, картинки и всех доступных замен. */
export function buildCollage(data: ShareViewData, draft: ShareDraft, settings: FormatSettings) {
    const { layout } = draft;
    const selection = filterCollageTitles(settings.filters, data.ranked, isCollagePreset(layout) ? layout : undefined);
    const { filtered, selectionKey } = selection;
    const heading = settings.heading ?? collageFormats[layout].heading ?? data.heading;
    const header = { heading, tag: data.tag, author: data.author };
    return { selection, collage: filtered.length ? compose() : undefined };

    function compose(): Collage | undefined {
        if (isCollagePreset(layout)) {
            const { cells, rows, columns } = presetRows(layout, filtered, selectionKey, draft, settings, data.groupCount);
            return { top: { ...header, layout, rows, columns, items: cells.map(cellItem) }, selection: { cells } };
        }
        if (layout === 'tiers') {
            const { cells, tiers } = tierRows(filtered, selectionKey, draft, settings.tierLimit);
            return { top: { ...header, layout, tiers, items: cells.map(cellItem) }, selection: { cells } };
        }
        if (layout === 'genres') {
            const tags = categorySelection(filtered, selectionKey, draft);
            if (!tags.cells.length) return;
            // При переводе меняется алфавитный порядок вариантов, но не расположение обложек.
            tags.save();
            return { top: { ...header, layout, items: tags.cells.map(cellItem) }, selection: tags };
        }
        const items = filtered.slice(0, 10).map((item, index) => ({
            rank: index + 1, title: settings.original ? item.original : item.russian, cover: item.cover, year: item.year,
        }));
        return { top: { ...header, layout, items } };
    }
}

function presetRows(layout: CollagePreset, filtered: ShareTitle[], selectionKey: string, draft: ShareDraft,
    settings: FormatSettings, groupCount: number) {
    const { presetTitles } = draft;
    const key = layout + ':' + selectionKey;
    const previous = presetTitles.get(key);
    const manual = new Map(previous?.manual);
    // Обновление названий и обложек не должно запускать повторный подбор.
    const source = JSON.stringify([groupCount, filtered.map(item => [
        item.id, item.place, item.ratings?.user.zScore, item.ratings?.community.zScore,
        item.popularityIndex, item.franchise,
    ])]);
    const visible = new Map(previous?.source === source ? previous.visible : manual);
    const columns = layout === 'opinion' ? settings.opinionColumns : 3;
    const candidates = filtered.map((item, index) => ({
        ...item, rank: index + 1, title: item.russian,
    }));
    const groups = presetGroups(layout, candidates, columns, visible, groupCount);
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
    return { cells, rows, columns };
}

function tierRows(filtered: ShareTitle[], selectionKey: string, draft: ShareDraft, limit: number) {
    const { tierCounts, tierTitles } = draft;
    const ends = tierEnds(filtered);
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
    return { cells, tiers };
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
        label: i18n.share.tier + letter, tier: letter, works, chosen,
        remember(id) {
            manual.set(index, id);
            visible[index] = id;
            // Смена длины сама по себе не должна затирать последнюю отредактированную раскладку.
            saved.set(key, { automatic: defaults, visible, manual });
        },
    }));
}

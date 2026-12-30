import { i18n, format } from '../../shared/i18n/i18n';
import { cellItem } from '../../features/share/collage-cells';
import type { Palette, TopImage } from '../../features/share/collage-formats';
import type { Collage } from '../../features/share/collage-model';
import type { TierLetter } from '../../features/share/tier-list';
import { loadExportCovers, type PreviewCovers } from '../../integrations/cover-loader';
import { renderButton } from '../../shared/ui/button';
import { renderStatusMessage } from '../../shared/ui/status-message';
import { mountCategories } from './category-picker';
import { bindCollageDownload } from './collage-download';
import { bindZoom } from './collage-zoom';
import { tierLabelBox, drawGrid, drawGridCell, drawGridCover, drawGridHeading } from './cover-grid';
import { addCellSelect } from './title-picker';
import { drawTop, drawTopHeading, PREVIEW_SCALE } from './top-image';

/** Сохраняет рабочую область при изменении состава коллажа в том же формате. */
export function mountPreview(slot: HTMLElement, covers: PreviewCovers, resolution: HTMLSelectElement,
    { top, selection }: Collage, palette: Palette, tagPanel: HTMLElement, resize: (letter: TierLetter, count: number) => void) {
    const reuse = !!slot.querySelector('.collage-stage');
    if (!reuse) slot.innerHTML = `<div class="collage-stage" tabindex="0" role="region" aria-label="${i18n.share.rankingPreview}">
        <div class="collage-preview"><div class="collage-sheet"><canvas aria-label="${i18n.share.ranking}"></canvas></div></div>
    </div>
    <div class="collage-actions">
        <div class="collage-zoom">
            ${zoomButton('out', i18n.share.zoomOut)}
            <button type="button" class="text-button" title="${i18n.share.fitToWindow}" aria-label="${i18n.share.fitToWindow}">100%</button>
            ${zoomButton('in', i18n.share.zoomIn)}
        </div>
        ${renderStatusMessage({ className: 'small' })}
        ${renderButton({ label: i18n.share.downloadLabel, variant: 'primary' })}
    </div>`;
    const preview = slot.querySelector<HTMLElement>('.collage-preview')!;
    const sheet = preview.querySelector<HTMLElement>('.collage-sheet')!;
    const canvas = preview.querySelector('canvas')!;
    const status = slot.querySelector<HTMLElement>('[role="status"]')!;
    const button = slot.querySelector<HTMLButtonElement>('.primary')!;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        resolution.closest('details')!.hidden = true;
        status.textContent = i18n.share.noCanvas;
        button.disabled = true;
        return;
    }
    button.disabled = false;
    status.textContent = '';
    sheet.querySelectorAll('.collage-work, .tier-adjust').forEach(control => control.remove());
    const grid = top.layout !== 'list';
    const painted = new Map<number, ReturnType<typeof drawGridCover>>();
    const sources = new Set(top.items.map(item => item.cover));
    covers.retain(sources, true);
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
        painted.delete(index);
        drawGridCell(ctx, boxes[index]!, top, palette, index);
        showCover(index);
        refreshDownload();
    };

    if (selection && 'options' in selection) mountCategories(tagPanel, selection, redraw);
    if (top.layout === 'tiers') {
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
                control.setAttribute('aria-label', format(i18n.share.aTitleInRow, { action: delta > 0 ? i18n.share.add : i18n.share.remove, tier: letter }));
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
            refreshButtons.push(addCellSelect(sheet, selection, index, position(box), redraw));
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
        if (!item.cover) return;
        const source = item.cover;
        const img = covers.get(source);
        if (!img) return;
        img.alt = item.title;
        if (grid) {
            if (img.naturalWidth) {
                painted.set(index, drawGridCover(ctx!, boxes[index]!, img, top, palette));
            } else {
                // Один постер может появиться в нескольких категориях до конца загрузки.
                img.onload = () => {
                    img.onload = null;
                    if (!canvas.isConnected || !covers.has(source, img)) return;
                    top.items.forEach((current, i) => {
                        if (current.cover === source) painted.set(i, drawGridCover(ctx!, boxes[i]!, img, top, palette));
                    });
                };
            }
        } else {
            img.style.cssText = position(boxes[index]!);
            if (img.parentNode !== sheet) sheet.append(img);
        }
    }

    const { refreshDownload, dispose } = bindCollageDownload(button, status, resolution, async signal => {
        const exportPalette = palette;
        const snapshot = { ...top, items: top.items.slice() };
        const size = { scale: Number(resolution.value), crop: headingCrop(snapshot) };
        const { images, missing } = await loadExportCovers(snapshot.items.map(item => item.cover), signal);
        if (signal.aborted) return;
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
        return { canvas: output, missing };
    });
    const drawHeading = grid ? drawGridHeading : drawTopHeading;
    return {
        refreshDownload, dispose,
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
            covers.retain(new Set(items.map(item => item.cover)));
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

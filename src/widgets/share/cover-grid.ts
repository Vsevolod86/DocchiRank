import type { Palette, TopImage } from '../../features/share/collage-formats';
import { prepareCanvas, PREVIEW_SCALE } from './top-image';

/** Область постера в координатах макета. */
interface GridCell {
    x: number;
    y: number;
    w: number;
    h: number;
}

const byGenre = { columns: 3, width: 1080, margin: 30, gap: 18, top: 134, height: 446, step: 534 };
const horizontal = { columns: 5, width: 1600, margin: 40, gap: 15, top: 132, height: 395, step: 462 };

const tierGrid = { labelWidth: 143, coverWidth: 172, margin: 26, gap: 5, top: 120, height: 238 };
const rowHeading = 86;

/** Самый длинный ряд задаёт ширину листа при одинаковом размере обложек во всех тирах. */
function tierLayout({ tiers }: Extract<TopImage, { layout: 'tiers' }>) {
    const columns = Math.max(...tiers.map(tier => tier.count));
    const { margin, labelWidth, coverWidth, gap, height } = tierGrid;
    const width = 2 * margin + labelWidth + columns * (coverWidth + gap);
    return { ...tierGrid, columns, width, step: height + gap };
}

/** Область буквы тира для отрисовки и управления длиной ряда. */
export function tierLabelBox(y: number): GridCell {
    const { margin, height, labelWidth } = tierGrid;
    return { x: margin, y, w: labelWidth, h: height };
}

/** Выделяет место под подпись каждого ряда. */
function presetLayout({ columns }: Extract<TopImage, { rows: unknown }>) {
    const height = columns === 5 ? 268 : 454;
    const gap = 14;
    return { ...byGenre, columns, height, gap, step: rowHeading + height + gap };
}

/** Рисует сетку с подписями вместо отсутствующих обложек и центрирует неполный ряд. */
export function drawGrid(ctx: CanvasRenderingContext2D, top: TopImage, palette: Palette, size?: { scale: number; crop: number },
    painted?: ReadonlyMap<number, GridCell>): GridCell[] {
    const wide = top.layout === 'wide';
    const layout = 'rows' in top ? presetLayout(top)
        : top.layout === 'tiers' ? tierLayout(top) : wide ? horizontal : byGenre;
    const { columns, width, margin, gap, step } = layout;
    const count = top.items.length;
    const start = layout.top + (top.tag ? 56 : 0);
    const cellWidth = (width - 2 * margin + gap) / columns - gap;
    const rows = 'rows' in top ? top.rows.length : top.layout === 'tiers' ? top.tiers.length : Math.ceil(count / columns);
    const bottom = start + rows * step - gap;
    const height = bottom + (wide ? 89 : 80);
    if (!painted) {
        prepareCanvas(ctx, width, height, size);
    } else if (painted.size) {
        // При смене палитры исключаем готовые постеры из заливки, включая размытые поля сетки.
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        for (const { x, y, w, h } of painted.values()) ctx.rect(x, y, w, h);
        ctx.clip('evenodd');
    }
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, width, height);

    const right = width - margin;
    drawGridHeading(ctx, top, palette);

    ctx.fillStyle = palette.accent;
    if (wide) ctx.fillRect(margin, bottom, width - 2 * margin, 3);
    ctx.fillStyle = palette.ink;
    ctx.textAlign = 'left';
    ctx.font = '700 31px "Segoe UI", sans-serif';
    const brandWidth = Math.min(300, (right - margin) / 2);
    if (top.author) ctx.fillText('@' + top.author, margin, bottom + 40, right - margin - brandWidth);
    ctx.textAlign = 'right';
    ctx.font = '700 36px "Segoe UI", sans-serif';
    ctx.fillText('DocchiRank', right, bottom + 40, brandWidth - 16);

    const boxes = 'rows' in top ? drawPresetRows(ctx, top, palette, start)
        : top.layout === 'tiers' ? drawTierRows(ctx, top, palette, start, painted) : top.items.map((_, index) => {
        const col = index % columns;
        const row = Math.floor(index / columns);
        const rowSize = Math.min(columns, count - row * columns);
        const x = margin + (col + (columns - rowSize) / 2) * (cellWidth + gap);
        const y = start + row * step;
        const box = { x, y, w: cellWidth, h: layout.height };
        drawGridCell(ctx, box, top, palette, index);
        return box;
    });
    if (painted?.size) {
        ctx.restore();
    }
    return boxes;
}

/** Центрирует каждый ряд независимо, сохраняя порядок кнопок замены и обложек в PNG. */
function drawPresetRows(ctx: CanvasRenderingContext2D, top: Extract<TopImage, { rows: unknown }>,
    palette: Palette, start: number): GridCell[] {
    const { width, margin, columns, step, gap, height } = presetLayout(top);
    const stride = (width - 2 * margin + gap) / columns;
    const cells: GridCell[] = [];
    for (const [row, { label, count }] of top.rows.entries()) {
        const y = start + row * step;
        ctx.fillStyle = row % 2 ? palette.ink : palette.accent;
        ctx.fillRect(margin, y + 14, 64, 52);
        ctx.fillStyle = palette.paper;
        ctx.textAlign = 'center';
        ctx.font = '800 31px "Segoe UI", sans-serif';
        ctx.fillText(String(row + 1).padStart(2, '0'), margin + 32, y + 39);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.font = '700 43px "Segoe UI", sans-serif';
        ctx.fillText(label, margin + 84, y + 38);
        const line = margin + 108 + ctx.measureText(label).width;
        ctx.fillStyle = palette.line;
        ctx.fillRect(line, y + 40, width - margin - line, 2);
        for (let col = 0; col < count; col++) {
            const x = margin + (col + (columns - count) / 2) * stride;
            const cell = { x: Math.round(x), y: y + rowHeading, w: Math.round(stride - gap), h: height };
            drawGridCell(ctx, cell, top, palette, cells.length);
            cells.push(cell);
        }
    }
    return cells;
}

/** Центрирует обложки каждого уровня в полосе справа от буквенной плашки. */
function drawTierRows(ctx: CanvasRenderingContext2D, top: Extract<TopImage, { layout: 'tiers' }>,
    palette: Palette, start: number, painted?: ReadonlyMap<number, GridCell>): GridCell[] {
    const { margin, gap, height, step, width, columns, labelWidth, coverWidth } = tierLayout(top);
    const stride = coverWidth + gap;
    const left = margin + labelWidth + gap;
    const rowWidth = width - margin - left;
    const cells: GridCell[] = [];
    top.tiers.forEach(({ letter, color, count }, row) => {
        const y = start + row * step;
        ctx.fillStyle = color;
        ctx.fillRect(margin, y, labelWidth, height);
        ctx.fillStyle = '#17171c';
        ctx.font = '900 96px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(letter, margin + labelWidth / 2, y + height / 2);
        ctx.fillStyle = palette.line;
        ctx.fillRect(left, y, rowWidth, height);
        for (let col = 0; col < count; col++) {
            const x = left + (col + (columns - count) / 2) * stride;
            const cell = { x, y, w: coverWidth, h: height };
            if (!painted?.has(cells.length)) drawGridCell(ctx, cell, top, palette, cells.length);
            cells.push(cell);
        }
    });
    return cells;
}

/** Обновляет шапку до первой строки обложек, включая декоративные линии. */
export function drawGridHeading(ctx: CanvasRenderingContext2D, top: TopImage, palette: Palette): void {
    const wide = top.layout === 'wide';
    if (top.layout === 'tiers') {
        const { width, margin } = tierLayout(top);
        ctx.fillStyle = palette.paper;
        ctx.fillRect(0, 0, width, tierGrid.top + (top.tag ? 56 : 0));
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.font = '900 64px "Segoe UI", sans-serif';
        ctx.fillText(top.heading.toUpperCase(), margin, 60, width - 2 * margin);
        if (top.tag) {
            ctx.font = '700 32px "Segoe UI", sans-serif';
            ctx.fillText(top.tag, margin, 136, width - 2 * margin);
        }
        return;
    }
    const { width, margin, top: headerHeight } = wide ? horizontal : byGenre;
    const start = headerHeight + (top.tag ? 56 : 0);
    const right = width - margin;
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, width, start);
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.ink;
    if (!wide) {
        ctx.textAlign = 'center';
        ctx.font = '700 64px "Segoe UI", sans-serif';
        const rule = (width - ctx.measureText(top.heading).width) / 2 - margin - 32;
        if (rule > 36 && top.heading.trim()) {
            ctx.fillStyle = palette.accent;
            ctx.fillRect(margin, 67, rule, 4);
            ctx.fillRect(right - rule, 67, rule, 4);
        }
        ctx.fillStyle = palette.ink;
        ctx.fillText(top.heading, width / 2, 64, right - margin);
    } else {
        ctx.font = '900 67px "Segoe UI", sans-serif';
        ctx.fillText(top.heading, margin, 66, right - margin);
    }
    if (top.tag) {
        ctx.font = '700 32px "Segoe UI", sans-serif';
        ctx.fillText(top.tag, wide ? margin : width / 2, 136, right - margin);
    }
}

/** Восстанавливает фон и подпись одной ячейки перед загрузкой новой обложки. */
export function drawGridCell(ctx: CanvasRenderingContext2D, box: GridCell, top: TopImage, palette: Palette, index: number): void {
    const { x, y } = box;
    const item = top.items[index]!;
    ctx.fillStyle = palette.line;
    ctx.fillRect(x, y, box.w, box.h);
    ctx.fillStyle = palette.ink;
    ctx.font = '700 26px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(item.title, x + box.w / 2, y + box.h / 2, box.w - 24);
    if (item.caption) {
        const captionHeight = byGenre.step - byGenre.gap - box.h;
        ctx.fillStyle = palette.paper;
        ctx.fillRect(x, y + box.h, box.w, captionHeight);
        ctx.fillStyle = palette.ink + '12';
        ctx.fillRect(x, y + box.h, box.w, captionHeight);
        ctx.fillStyle = palette.ink;
        ctx.font = '600 35px "Segoe UI", sans-serif';
        ctx.fillText(item.caption, x + box.w / 2, y + box.h + captionHeight / 2 - 1, box.w - 64);
    } else if (top.layout === 'wide') {
        ctx.fillStyle = palette.paper;
        ctx.fillRect(x, y + box.h, box.w, horizontal.step - box.h - horizontal.gap);
        const middle = x + box.w / 2;
        const baseline = y + box.h + 27;
        ctx.fillStyle = palette.accent;
        ctx.font = '900 34px "Segoe UI", sans-serif';
        ctx.fillText(String(item.rank).padStart(2, '0'), middle - 54, baseline);
        ctx.fillStyle = palette.line;
        ctx.fillRect(middle - 13, baseline - 12, 2, 24);
        ctx.fillStyle = palette.ink;
        ctx.font = '600 27px "Segoe UI", sans-serif';
        ctx.fillText(String(item.year || '—'), middle + 42, baseline);
    }
}

/** Вписывает постер целиком, заполняя поля размытой копией того же изображения. */
export function drawGridCover(ctx: CanvasRenderingContext2D, box: GridCell, img: HTMLImageElement,
    top: TopImage, palette: Palette, pixelScale = PREVIEW_SCALE): GridCell {
    const { x, y, w, h } = box;
    const sx = w / img.naturalWidth;
    const sy = h / img.naturalHeight;
    if (top.layout === 'tiers') {
        ctx.fillStyle = palette.line;
        ctx.fillRect(x, y, w, h);
        return paint(Math.min(sx, sy));
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    // Полупрозрачные края размытия не должны зависеть от прежней палитры.
    ctx.fillStyle = '#17171c';
    ctx.fillRect(x, y, w, h);
    ctx.filter = `blur(${15 * pixelScale}px) brightness(58%)`;
    paint(Math.max(sx, sy) * 1.2);
    ctx.restore();
    paint(Math.min(sx, sy));

    return box;

    /** Возвращает занятую обложкой область без однотонных полей. */
    function paint(scale: number): GridCell {
        // Границы картинки и маски должны совпадать до пикселя.
        const snap = (value: number) => Math.round(value * pixelScale) / pixelScale;
        const width = snap(img.naturalWidth * scale);
        const height = snap(img.naturalHeight * scale);
        const left = snap(x + (w - width) / 2);
        const upper = snap(y + (h - height) / 2);
        ctx.drawImage(img, left, upper, width, height);
        return { x: left, y: upper, w: width, h: height };
    }
}

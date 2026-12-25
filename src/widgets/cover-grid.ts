import type { Palette, TopImage } from './top-image';

/** Область постера в координатах макета до удвоения разрешения. */
interface GridCell {
    x: number;
    y: number;
    w: number;
    h: number;
}

const vertical = { columns: 3, width: 1080, margin: 24, gap: 9, top: 164, height: 467, step: 476 };
const byGenre = { ...vertical, margin: 30, gap: 18, top: 134, height: 446, step: 534 };
const horizontal = { columns: 5, width: 1600, margin: 40, gap: 15, top: 132, height: 395, step: 462 };

const tierGrid = { columns: 5, width: 1080, margin: 26, gap: 5, top: 120, height: 238, step: 243 };

/** Ограничивает высоту коротких рядов и уменьшает обложки в длинных. */
function tierLayout(limit: number) {
    const columns = Math.max(3, limit);
    const height = Math.round(tierGrid.height * tierGrid.columns / columns);
    return { ...tierGrid, columns, height, step: height + tierGrid.gap };
}

/** Рисует сетку с подписями вместо отсутствующих обложек и центрирует неполный ряд. */
export function drawGrid(ctx: CanvasRenderingContext2D, top: TopImage, palette: Palette, cropPixels = 0,
    painted?: ReadonlyMap<number, GridCell>): GridCell[] {
    const wide = top.layout === 'wide';
    const layout = top.layout === 'tiers' ? tierLayout(top.limit) : wide ? horizontal : top.layout === 'genres' ? byGenre : vertical;
    const { columns, width, margin, gap, step } = layout;
    const count = top.items.length;
    const start = layout.top + (top.tag ? 56 : 0);
    const cellWidth = (width - 2 * margin + gap) / columns - gap;
    const rows = top.layout === 'tiers' ? top.tiers.length : Math.ceil(count / columns);
    const bottom = start + rows * step - gap;
    const height = bottom + (wide ? 89 : 80);
    if (!painted) {
        ctx.canvas.width = width * 2;
        ctx.canvas.height = height * 2 - cropPixels;
        if (cropPixels) ctx.translate(0, -cropPixels);
        ctx.scale(2, 2);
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
    if (top.author) ctx.fillText('@' + top.author, margin, bottom + 40, right - margin - 300);
    ctx.textAlign = 'right';
    ctx.font = '700 36px "Segoe UI", sans-serif';
    ctx.fillText('DocchiRank', right, bottom + 40);

    const boxes = top.layout === 'tiers' ? drawTierRows(ctx, top, palette, start, painted) : top.items.map((_, index) => {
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
        if (top.layout === 'grid') {
            for (const index of painted.keys()) drawRank(ctx, boxes[index]!, palette, top.items[index]!.rank);
        }
    }
    return boxes;
}

/** Центрирует обложки каждого уровня в полосе справа от буквенной плашки. */
function drawTierRows(ctx: CanvasRenderingContext2D, top: Extract<TopImage, { layout: 'tiers' }>,
    palette: Palette, start: number, painted?: ReadonlyMap<number, GridCell>): GridCell[] {
    const { margin, gap, height, step, width, columns } = tierLayout(top.limit);
    const labelWidth = 141;
    const left = margin + labelWidth + gap;
    const rowWidth = width - margin - left;
    const stride = (rowWidth + gap) / columns;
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
            const x = Math.round(2 * (left + (col + (columns - count) / 2) * stride)) / 2;
            const cell = { x, y, w: Math.round(2 * (stride - gap)) / 2, h: height };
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
        const { width, margin } = tierGrid;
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
    const genres = top.layout === 'genres';
    const { width, margin, top: headerHeight } = wide ? horizontal : genres ? byGenre : vertical;
    const start = headerHeight + (top.tag ? 56 : 0);
    const right = width - margin;
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, width, start);
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.ink;
    if (genres) {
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
        ctx.font = wide ? '900 67px "Segoe UI", sans-serif' : '700 75px Georgia, serif';
        ctx.fillText(top.heading, margin, 66, right - margin);
    }
    if (top.tag) {
        ctx.font = '700 32px "Segoe UI", sans-serif';
        ctx.fillText(top.tag, genres ? width / 2 : margin, 136, right - margin);
    }
    if (top.layout === 'grid' && (top.heading.trim() || top.tag)) ctx.fillRect(margin, start - 24, width - margin * 2, 4);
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
    } else if (top.layout === 'grid') drawRank(ctx, box, palette, item.rank);
}

/** Вписывает постер целиком, заполняя поля размытой копией того же изображения. */
export function drawGridCover(ctx: CanvasRenderingContext2D, box: GridCell, img: HTMLImageElement,
    top: TopImage, palette: Palette, index: number): GridCell {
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
    ctx.filter = 'blur(30px) brightness(58%)';
    paint(Math.max(sx, sy) * 1.2);
    ctx.restore();
    paint(Math.min(sx, sy));
    if (top.layout === 'grid') drawRank(ctx, box, palette, top.items[index]!.rank);

    return box;

    /** Возвращает занятую обложкой область без однотонных полей. */
    function paint(scale: number): GridCell {
        // Границы картинки и маски должны совпадать до пикселя при масштабе 2×.
        const width = Math.round(img.naturalWidth * scale * 2) / 2;
        const height = Math.round(img.naturalHeight * scale * 2) / 2;
        const left = Math.round(2 * x + w - width) / 2;
        const upper = Math.round(2 * y + h - height) / 2;
        ctx.drawImage(img, left, upper, width, height);
        return { x: left, y: upper, w: width, h: height };
    }
}

/** Выделяет место на однотонной подложке в углу обложки. */
function drawRank(ctx: CanvasRenderingContext2D, { x, y }: GridCell, palette: Palette, rank: number): void {
    ctx.fillStyle = palette.accent;
    ctx.fillRect(x, y, 66, 54);
    ctx.fillStyle = palette.paper;
    ctx.textAlign = 'center';
    ctx.font = '900 32px "Segoe UI", sans-serif';
    ctx.fillText(String(rank).padStart(2, '0'), x + 33, y + 27);
}

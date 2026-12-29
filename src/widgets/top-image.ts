import type { CollagePreset } from '../features/collection/collage-presets';

export const palettes = [
    { name: 'Кобальт', paper: '#f6f7fc', ink: '#0c101a', accent: '#2346df', line: '#a2aabf' },
    { name: 'Бумага', paper: '#f9f4e9', ink: '#241f1a', accent: '#c53420', line: '#cec3b1' },
    { name: 'Классика', paper: '#0e0e10', ink: '#fafaff', accent: '#ff7776', line: '#222225' },
    { name: 'Сирень', paper: '#f1ecff', ink: '#272044', accent: '#6941bc', line: '#cfc4e4' },
] as const;

export type Palette = typeof palettes[number];

export const tierLevels = [
    { letter: 'S', color: '#ff7776' },
    { letter: 'A', color: '#ffab61' },
    { letter: 'B', color: '#f8da60' },
    { letter: 'C', color: '#8fdba4' },
    { letter: 'D', color: '#80caff' },
    { letter: 'F', color: '#baa1fb' },
] as const;

/** Данные одного топа для предпросмотра и файла. */
export type TopImage = {
    heading: string;
    tag: string;
    author: string;
    items: {
        rank: number; title: string; year: number; cover: string | null; caption?: string;
    }[];
} & (
    | { layout: 'list' | 'wide' | 'genres' }
    | { layout: 'tiers'; tiers: { letter: string; color: string; count: number; maximum: number }[] }
    | { layout: CollagePreset; columns: number; rows: { label: string; count: number }[] }
);

export const PREVIEW_SCALE = 2;

/** Размеры и отступ задаются в координатах макета, масштаб применяется один раз. */
export function prepareCanvas(ctx: CanvasRenderingContext2D, width: number, height: number,
    { scale = PREVIEW_SCALE, crop = 0 } = {}): void {
    ctx.canvas.width = width * scale;
    ctx.canvas.height = (height - crop) * scale;
    ctx.scale(scale, scale);
    if (crop) ctx.translate(0, -crop);
    ctx.imageSmoothingQuality = 'high';
}

/** Рисует рейтинг и возвращает области для обложек в координатах макета. */
export function drawTop(ctx: CanvasRenderingContext2D, top: TopImage, palette: Palette, size?: { scale: number; crop: number }) {
    const { paper, ink, accent, line } = palette;
    const count = top.items.length;
    const leaders = Math.min(3, count);
    const offset = top.tag ? 56 : 0;
    const bottom = 749 + 94 * (count - leaders) + offset;
    prepareCanvas(ctx, 1080, bottom + 93, size);
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 1080, bottom + 93);
    ctx.textBaseline = 'middle';
    drawTopHeading(ctx, top, palette);
    rule(bottom, ink, 2);
    label(top.author ? '@' + top.author : '', 46, bottom + 44, 31, 660, ink);
    label('DocchiRank', 1034, bottom + 44, 36, 275, ink, 'right');
    return top.items.map(({ title, rank }, index) => {
        const number = String(rank).padStart(2, '0');
        if (index < leaders) {
            const x = 46 + (3 - leaders) * 169 + index * 338;
            rankedTitle(number, title, x + 156, 682 + offset);
            return { x, y: 160 + offset, w: 312, h: 462 };
        }
        const y = 790 + (index - leaders) * 94 + offset;
        rule(y - 47, line, 2);
        label(number, 73, y, 37, 54, accent, 'center');
        name(title, 223, y, 33, 806, 'left');
        return { x: 128, y: y - 41, w: 68, h: 82 };
    });

    /** Центрирует номер и название под обложкой по ширине самой длинной строки. */
    function rankedTitle(number: string, title: string, center: number, y: number): void {
        const gap = 14;
        ctx.font = '700 35px "Segoe UI", sans-serif';
        const numberWidth = ctx.measureText(number).width;
        const available = 312 - numberWidth - gap;
        const { lines, font } = fitTitle(title, 29, available);
        ctx.font = `700 ${font}px "Segoe UI", sans-serif`;
        const width = Math.min(available, Math.max(...lines.map(line => ctx.measureText(line).width)));
        const left = center - (numberWidth + gap + width) / 2;
        label(number, left, y, 35, numberWidth, accent);
        drawLines(lines, left + numberWidth + gap, y, font, available, 'left');
    }

    /** Размещает подпись в выделенной колонке. */
    function name(value: string, x: number, y: number, size: number, width: number, align: CanvasTextAlign): void {
        const { lines, font } = fitTitle(value, size, width);
        drawLines(lines, x, y, font, width, align);
    }

    /** Выравнивает центр подписи по вертикали независимо от числа строк. */
    function drawLines(lines: string[], x: number, y: number, font: number, width: number, align: CanvasTextAlign): void {
        lines.forEach((text, i) => label(text, x, y + (i - (lines.length - 1) / 2) * font * 1.14, font, width, ink, align));
    }

    /** Сохраняет читаемый размер, балансируя две строки по измеренной ширине. */
    function fitTitle(value: string, size: number, width: number) {
        const text = value.trim().replace(/\s+/g, ' ');
        ctx.font = `700 ${size}px "Segoe UI", sans-serif`;
        const measure = (s: string) => ctx.measureText(s).width;
        if (measure(text) <= width || !text.includes(' ')) return { lines: [text], font: size };
        const middle = measure(text) / 2;
        let cut = text.indexOf(' ');
        let distance = Infinity;
        for (let i = cut; i >= 0; i = text.indexOf(' ', i + 1)) {
            const delta = Math.abs(measure(text.slice(0, i)) - middle);
            if (delta >= distance) break;
            distance = delta;
            cut = i;
        }
        const first = text.slice(0, cut);
        const second = text.slice(cut + 1);
        const longest = Math.max(measure(first), measure(second));
        const font = Math.min(size, Math.max(19, Math.floor(size * width / longest)));
        return { lines: [first, second], font };
    }

    /** Ограничивает ширину текста границами его колонки. */
    function label(value: string, x: number, y: number, size: number, width: number, color: string,
        align: CanvasTextAlign = 'left'): void {
        ctx.font = `700 ${size}px "Segoe UI", sans-serif`;
        ctx.textAlign = align;
        ctx.fillStyle = color;
        ctx.fillText(value, x, y, width);
    }

    /** Отделяет заголовок, строки и подпись. */
    function rule(y: number, color: string, thickness: number): void {
        ctx.fillStyle = color;
        ctx.fillRect(46, y, 988, thickness);
    }
}

/** Перерисовывает заголовок списка до разделительной линии. */
export function drawTopHeading(ctx: CanvasRenderingContext2D, top: TopImage, palette: Palette): void {
    ctx.fillStyle = palette.paper;
    const divider = 138 + (top.tag ? 56 : 0);
    ctx.fillRect(0, 0, 1080, divider + 4);
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.ink;
    ctx.font = '700 74px Georgia, serif';
    ctx.fillText(top.heading, 45, 70, 990);
    if (top.heading.trim() || top.tag) ctx.fillRect(46, divider, 988, 4);
    if (top.tag) {
        ctx.fillStyle = palette.accent;
        ctx.font = '700 36px "Segoe UI", sans-serif';
        ctx.fillText(top.tag, 46, 147, 975);
    }
}

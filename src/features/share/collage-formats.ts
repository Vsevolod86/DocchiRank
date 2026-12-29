import type { TierLetter } from './tier-list';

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

/** null в заголовке означает название по типу коллекции. */
interface FormatOptions {
    label: string;
    heading: string | null;
    palette: Palette['name'];
    controls: 'titles' | 'tiers' | 'categories' | 'columns' | null;
}

export const collageFormats = {
    wide: { label: 'Мой топ (5×2)', heading: null, palette: 'Кобальт', controls: null },
    list: { label: 'Мой топ', heading: null, palette: 'Бумага', controls: 'titles' },
    tiers: { label: 'Тир-лист', heading: 'Мой тир-лист', palette: 'Классика', controls: 'tiers' },
    genres: { label: 'Жанры и темы', heading: 'Лучшие в своём жанре', palette: 'Сирень', controls: 'categories' },
    taste: { label: 'Мой вкус', heading: 'Мой вкус', palette: 'Кобальт', controls: null },
    opinion: { label: 'Вопреки обществу', heading: 'Вопреки обществу', palette: 'Классика', controls: 'columns' },
} as const satisfies Record<string, FormatOptions>;

export type CollageLayout = keyof typeof collageFormats;
export const layouts = Object.keys(collageFormats) as CollageLayout[];
export type CollagePreset = Extract<CollageLayout, 'taste' | 'opinion'>;

export function isCollagePreset(layout: CollageLayout): layout is CollagePreset {
    return layout === 'taste' || layout === 'opinion';
}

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
    | { layout: 'tiers'; tiers: { letter: TierLetter; color: string; count: number; maximum: number }[] }
    | { layout: CollagePreset; columns: number; rows: { label: string; count: number }[] }
);

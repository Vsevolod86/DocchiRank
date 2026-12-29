import { collageFormats, layouts, palettes, type CollageLayout, type Palette } from '../../features/share/collage-formats';
import { DownloadPreferences } from './collage-download';

const paletteKey = (layout: CollageLayout) => 'docchirank.collage-palette.' + layout;

/** Выбор палитры и параметры файла общие для всех рейтингов открытого приложения. */
export class SharePreferences {
    readonly downloads = new DownloadPreferences();
    private readonly paletteNames = new Map<CollageLayout, Palette['name']>();

    constructor() {
        try {
            for (const layout of layouts) {
                const saved = localStorage.getItem(paletteKey(layout));
                const palette = palettes.find(item => item.name === saved);
                if (palette) this.paletteNames.set(layout, palette.name);
            }
        } catch { /* При недоступном хранилище остаются исходные палитры. */ }
    }

    paletteFor(layout: CollageLayout): Palette['name'] {
        return this.paletteNames.get(layout) ?? collageFormats[layout].palette;
    }

    rememberPalette(layout: CollageLayout, palette: Palette): void {
        this.paletteNames.set(layout, palette.name);
        try { localStorage.setItem(paletteKey(layout), palette.name); }
        catch { /* Выбор остаётся в памяти до перезагрузки. */ }
    }
}

import type { Preferences } from '../../storage/preferences';
import { collageFormats, palettes, type CollageLayout, type Palette } from '../../features/share/collage-formats';
import { DownloadPreferences } from './collage-download';

const paletteKey = (layout: CollageLayout) => 'docchirank.collage-palette.' + layout;

/** Выбор палитры и параметры файла общие для всех рейтингов открытого приложения. */
export class SharePreferences {
    readonly downloads: DownloadPreferences;

    constructor(private readonly preferences: Preferences) {
        this.downloads = new DownloadPreferences(preferences);
    }

    paletteFor(layout: CollageLayout): Palette['name'] {
        return this.preferences.choice(paletteKey(layout), palettes.map(item => item.name), collageFormats[layout].palette);
    }

    rememberPalette(layout: CollageLayout, palette: Palette): void {
        this.preferences.write(paletteKey(layout), palette.name);
    }
}

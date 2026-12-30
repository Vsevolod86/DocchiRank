import { DEMO_SNAPSHOT } from '../demo/data';

const timeout = 15_000;
const poster = /^\/uploads\/poster\/(animes|mangas)\/\d+\/[\w-]+\.(webp|jpg|png)$/;

function coverSource(cover: string | null, forExport: boolean): string | null {
    if (!cover) return null;
    if (cover.startsWith('data:')) return DEMO_SNAPSHOT.works.some(work => work.coverUrl === cover) ? cover : null;
    let url: URL;
    try { url = new URL(cover, document.baseURI); }
    catch { return null; }
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return null;
    if (url.origin === location.origin) return url.href;
    if (url.origin !== 'https://shikimori.io' || !poster.test(url.pathname)) return null;
    // Прокси получает только проверенный путь, без параметров и фрагмента из копии.
    return forExport ? 'https://wsrv.nl/?url=shikimori.io' + url.pathname : url.href;
}

/** Карточки и предпросмотр запрашивают постеры напрямую. */
export function previewCover(cover: string | null): string | null {
    return coverSource(cover, false);
}

/** Активная раскладка может использовать один постер в нескольких ячейках. */
export class PreviewCovers {
    private readonly images = new Map<string, HTMLImageElement>();

    get(source: string): HTMLImageElement | undefined {
        const cached = this.images.get(source);
        if (cached) return cached;
        const url = previewCover(source);
        if (!url) return;
        const img = new Image();
        this.images.set(source, img);
        img.draggable = false;
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => this.delete(source);
        img.src = url;
        return img;
    }

    has(source: string, image: HTMLImageElement): boolean {
        return this.images.get(source) === image;
    }

    delete(source: string): void {
        const image = this.images.get(source);
        if (!image) return;
        this.images.delete(source);
        image.onload = image.onerror = null;
        image.remove();
        if (!image.complete) image.removeAttribute('src');
    }

    retain(sources: ReadonlySet<string | null>, detach = false): void {
        for (const [source, image] of this.images) {
            if (!sources.has(source)) this.delete(source);
            else if (detach) {
                image.onload = null;
                image.remove();
            }
        }
    }
}

/** Один отказ не меняет порядок остальных изображений. Отмена прекращает ожидание всей партии. */
export async function loadExportCovers(covers: readonly (string | null)[], signal: AbortSignal) {
    const urls = covers.map(cover => coverSource(cover, true));
    const requests = new Map<string, Promise<HTMLImageElement | null>>();
    const images = await Promise.all(urls.map(url => {
        if (!url || signal.aborted) return null;
        if (!requests.has(url)) requests.set(url, loadCover(url, signal));
        return requests.get(url)!;
    }));
    return { images, missing: images.filter((img, i) => urls[i] && !img).length };
}

function loadCover(url: string, signal: AbortSignal): Promise<HTMLImageElement | null> {
    return new Promise(resolve => {
        const image = new Image();
        const fail = () => finish(null);
        const timer = setTimeout(fail, timeout);
        signal.addEventListener('abort', fail, { once: true });
        image.crossOrigin = 'anonymous';
        image.referrerPolicy = 'no-referrer';
        image.onload = () => finish(image);
        image.onerror = fail;
        image.src = url;

        function finish(result: HTMLImageElement | null): void {
            clearTimeout(timer);
            signal.removeEventListener('abort', fail);
            image.onload = image.onerror = null;
            if (!result) image.removeAttribute('src');
            resolve(result);
        }
    });
}

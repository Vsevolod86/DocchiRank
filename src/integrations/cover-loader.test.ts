// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { loadExportCovers, previewCover, PreviewCovers } from './cover-loader';

const poster = 'https://shikimori.io/uploads/poster/animes/12/main.webp';
const images: TestImage[] = [];

class TestImage {
    src = '';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    remove = vi.fn();
    removeAttribute = vi.fn();
    constructor() { images.push(this); }
}

afterEach(() => {
    images.length = 0;
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('скачивает проверенный постер без параметров через прокси, а в предпросмотре открывает напрямую', async () => {
    vi.stubGlobal('Image', TestImage);
    const cover = poster + '?x=1&url=other#test';
    expect(previewCover(cover)).toBe(cover);
    const blocked = [
        'https://other.example/image.jpg', poster.replace('shikimori.io', 'shikimori.io.example'),
        poster.replace('https:', 'http:'), poster.replace('animes', 'profile'),
        poster.replace('main.webp', 'main%2Ffile.webp'), poster.replace('12', 'abc'),
        poster.replace('main.webp', 'main.svg'), 'data:image/png;base64,abc', 'https://[',
    ];
    const result = loadExportCovers([...blocked, cover, poster], new AbortController().signal);
    expect(images.map(image => image.src)).toEqual(['https://wsrv.nl/?url=shikimori.io/uploads/poster/animes/12/main.webp']);
    images[0]!.onload!();
    expect((await result).images).toEqual([...blocked.map(() => null), images[0], images[0]]);
});

it('сохраняет порядок при частичном отказе и снимает таймер зависшей обложки', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Image', TestImage);
    const promise = loadExportCovers([poster, null, poster.replace('12', '13'), poster.replace('12', '14')],
        new AbortController().signal);
    images[2]!.onload!();
    images[0]!.onerror!();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await promise).toEqual({ images: [null, null, null, images[2]], missing: 2 });
    expect(images[1]!.removeAttribute).toHaveBeenCalledWith('src');
    expect(vi.getTimerCount()).toBe(0);
});

it('отменяет загрузку при смене версии и отсоединяет старые изображения предпросмотра', async () => {
    vi.stubGlobal('Image', TestImage);
    const controller = new AbortController();
    const promise = loadExportCovers([poster], controller.signal);
    controller.abort();
    expect((await promise).images).toEqual([null]);
    expect(images[0]!.onload).toBeNull();
    expect(images[0]!.removeAttribute).toHaveBeenCalledWith('src');
    const covers = new PreviewCovers();
    const old = covers.get(poster)!;
    old.onload = vi.fn();
    covers.retain(new Set());
    expect(old.onload).toBeNull();
    expect(covers.get(poster)).not.toBe(old);
    expect(covers.has(poster, old)).toBe(false);
});

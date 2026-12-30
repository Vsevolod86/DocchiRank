// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { bindCollageDownload, downloadSettings } from './collage-download';

afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

it('не скачивает устаревший JPG при смене формата во время кодирования', async () => {
    document.body.innerHTML = '<button>Скачать</button><span></span>' + downloadSettings();
    const button = document.querySelector('button')!;
    const scale = document.querySelector('select')!;
    const canvas = document.createElement('canvas');
    const pending: BlobCallback[] = [];
    vi.spyOn(canvas, 'toBlob').mockImplementation(done => { pending.push(done); });
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    bindCollageDownload(button, document.querySelector('span')!, scale, async () => ({ canvas, missing: 0 }));
    button.click();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    document.querySelector<HTMLInputElement>('[value="png"]')!.click();
    pending[0]!(new Blob(['old'], { type: 'image/jpeg' }));
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(download).not.toHaveBeenCalled();
    button.click();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[1]!(new Blob(['new'], { type: 'image/png' }));
    await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
});

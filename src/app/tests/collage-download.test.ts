// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { observePosterText } from './canvas';
import { RatingApp } from './rating-app';
let app: RatingApp;
beforeEach(async ({ onTestFinished }) => {
  app = new RatingApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('границы оценок результата', () => {
  it('применяет общий размер ко всем макетам и пересчитывает разрешение при удалении заголовка', async () => {
    observePosterText();
    const sizes: number[][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type) {
      sizes.push([this.width, this.height]);
      done(new Blob([], { type: type! }));
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:collage');
    await app.openShare();
    const resolution = app.root.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
    const changeSize = (value: string) => {
      resolution.value = value;
      resolution.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const canvas = app.root.querySelector<HTMLCanvasElement>('.collage-preview canvas')!;
    expect(resolution.value).toBe('2');
    expect(resolution.selectedOptions[0]!.textContent).toBe(`3200 × ${canvas.height} px`);
    changeSize('1');
    app.button('[data-zoom="in"]').click();
    expect(canvas.width).toBe(3200);
    app.button('.collage-actions .primary').click();
    await vi.waitFor(() => expect(sizes).toEqual([[1600, canvas.height / 2]]));
    app.selectShareLayout('list');
    expect(resolution.value).toBe('1');
    expect(resolution.selectedOptions[0]!.textContent).toBe('1080 × 936 px');
    changeSize('3');
    const heading = app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    heading.value = '';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    expect(resolution.selectedOptions[0]!.textContent).toBe('3240 × 2424 px');
    app.button('.collage-actions .primary').click();
    await vi.waitFor(() => expect(sizes.slice(1)).toEqual([[3240, 2424]]));
    app.selectShareLayout('wide');
    expect(resolution.value).toBe('3');
    app.toggleFilter('kind', 'movie');
    expect(resolution.closest('details')!.hidden).toBe(true);
    app.button('[data-reset-collage-filters]').click();
    expect(resolution.closest('details')!.hidden).toBe(false);
    expect(resolution.value).toBe('3');
    app.selectShareLayout('list');
    expect(resolution.value).toBe('3');
  });

  it('начинает со среднего JPG и запоминает выбор без скачивания после перезапуска', async () => {
    observePosterText();
    await app.openShare();
    const scale = () => app.root.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
    const format = () => app.root.querySelector<HTMLInputElement>('[name="export-format"]:checked')!.value;
    expect([format(), scale().value]).toEqual(['jpg', '2']);
    app.selectShareLayout('list');
    app.root.querySelector<HTMLInputElement>('[name="export-format"][value="png"]')!.click();
    scale().value = '1';
    scale().dispatchEvent(new Event('input', { bubbles: true }));
    await app.startApp();
    await app.openShare();
    for (const layout of ['wide', 'tiers', 'opinion', 'genres', 'taste', 'list']) {
      app.selectShareLayout(layout);
      expect([format(), scale().value]).toEqual(['png', '1']);
    }
  });

  it('без доступа к хранилищу применяет выбор ко всем макетам до перезагрузки', async () => {
    localStorage.setItem('docchirank.collage-download', '{"format":"bmp","scale":"9"}');
    await app.startApp();
    observePosterText();
    await app.openShare();
    const scale = app.root.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
    expect(scale.value).toBe('2');
    expect(app.root.querySelector<HTMLInputElement>('[name="export-format"]:checked')!.value).toBe('jpg');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Недоступно');
    });
    scale.value = '3';
    scale.dispatchEvent(new Event('input', { bubbles: true }));
    app.selectShareLayout('tiers');
    expect(scale.value).toBe('3');
  });

  it('показывает размер и разрешение каждого файла и скачивает только выбранный формат', async () => {
    observePosterText();
    const png = new Blob([new Uint8Array(2 * 1024 ** 2)], { type: 'image/png' });
    const jpg = new Blob([new Uint8Array(240 * 1024)], { type: 'image/jpeg' });
    const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => {
      done(type === 'image/jpeg' ? jpg : png);
    });
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:collage');
    await app.openShare();
    const trigger = app.button('.collage-actions .primary');
    const section = app.root.querySelector<HTMLDetailsElement>('.collage-options > .collage-download:last-child')!;
    const format = (value: string) =>
      section.querySelector<HTMLInputElement>(`[name="export-format"][value="${value}"]`)!;
    expect(trigger.textContent).toBe('Скачать');
    expect(trigger.hasAttribute('aria-expanded')).toBe(false);
    expect(format('jpg').checked).toBe(true);
    expect(encode).not.toHaveBeenCalled();
    section.querySelector('summary')!.click();
    const choice = (value: string) => format(value).closest('label')!;
    await vi.waitFor(() => expect(choice('jpg').querySelector('strong')!.textContent).toBe('240 КБ'));
    expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.95);
    expect(choice('png').querySelector('strong')!.textContent).toBe('2 МБ');
    expect(choice('jpg').querySelector('strong')!.textContent).toBe('240 КБ');
    expect(choice('jpg').querySelector('small')!.textContent).toBe('(3200 × 1336 px)');
    expect(download).not.toHaveBeenCalled();
    format('jpg').click();
    expect(download).not.toHaveBeenCalled();
    trigger.click();
    await vi.waitFor(() => expect(url).toHaveBeenCalledWith(jpg));
    expect((download.mock.contexts[0] as HTMLAnchorElement).download).toBe('DocchiRank-top.jpg');
    format('png').click();
    trigger.click();
    await vi.waitFor(() => expect(url).toHaveBeenLastCalledWith(png));
    expect((download.mock.contexts[1] as HTMLAnchorElement).download).toBe('DocchiRank-top.png');
    expect(encode).toHaveBeenCalledTimes(2);
    app.selectShareLayout('list');
    expect(format('png').checked).toBe(true);
    format('jpg').click();
    app.selectShareLayout('wide');
    expect(format('jpg').checked).toBe(true);
  });

  it('после изменения заголовка скачивает только свежую версию коллажа', async () => {
    observePosterText();
    const pending: BlobCallback[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => {
      pending.push(done);
    });
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:collage');
    await app.openShare();
    const trigger = app.button('.collage-actions .primary');
    trigger.click();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const heading = app.root.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    heading.value = 'Мой новый топ';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    trigger.click();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    const fresh = new Blob(['fresh'], { type: 'image/jpeg' });
    pending[0]!(new Blob(['old'], { type: 'image/jpeg' }));
    pending[1]!(fresh);
    await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(url).toHaveBeenCalledWith(fresh);
  });

  it('при скачивании одним нажатием не выдаёт PNG за JPG', async () => {
    observePosterText();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
      done(new Blob([], { type: 'image/png' })),
    );
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await app.openShare();
    app.root.querySelector<HTMLInputElement>('[name="export-format"][value="jpg"]')!.click();
    app.button('.collage-actions .primary').click();
    await vi.waitFor(() =>
      expect(app.root.querySelector('.collage-actions [role="status"]')!.textContent).toContain('Не удалось'),
    );
    expect(download).not.toHaveBeenCalled();
  });

  it('ограничивает увеличение коллажа кнопкой и колёсиком до 200%', async () => {
    observePosterText();
    await app.openShare();
    const larger = app.button('[data-zoom="in"]');
    for (let i = 0; i < 4; i++) larger.click();
    expect(larger.disabled).toBe(true);
    app.root.querySelector('.collage-preview')!.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
    expect(app.button('.collage-zoom .text-button').textContent).toBe('200%');
  });

  it('меняет названия без перезагрузки обложек и сброса масштаба', async () => {
    const collection = app.store.get('ratings')!;
    collection.works.find((work) => work.id === app.ids[0])!.coverUrl =
      'https://shikimori.io/uploads/poster/animes/123/main.webp';
    await app.store.set(collection);
    await app.startApp();
    const fillText = observePosterText();
    await app.openShare();
    app.selectShareLayout('list');
    const image = app.root.querySelector('.collage-sheet img');
    expect(image).not.toBeNull();
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    app.root.querySelector('.collage-preview')!.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    fillText.mockClear();
    app.root.querySelector<HTMLInputElement>('[name="collage-title"][value="original"]')!.click();
    const work = app.store.get('ratings')!.works.find((item) => item.id === app.ids[0])!;
    expect(app.root.querySelector('.collage-sheet img')).toBe(image);
    expect(fillText.mock.calls.map(([text]) => text)).toContain(work.name);
    expect(app.button('.collage-zoom .text-button').textContent).toBe('125%');
    app.button('[data-zoom="out"]').click();
    expect(app.button('.collage-zoom .text-button').textContent).toBe('100%');
  });
});

// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_SNAPSHOT } from '../../demo/data';
import { ComparisonApp } from './comparison-app';
let app: ComparisonApp;
beforeEach(async ({ onTestFinished }) => {
  app = new ComparisonApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('сравнение реальной коллекции', () => {
  it('обновляет общие теги по видимому слайду и учитывает весь список группы', async () => {
    const snapshot = await app.source.load('public-user');
    // Каждый тайтл исключает один уникальный жанр из пересечения.
    const genres = snapshot.works.map((_, i) => ({ id: String(i + 1), name: 'Жанр ' + i }));
    snapshot.works.forEach((work, i) => {
      work.genres = genres.filter((_, j) => i !== j);
      work.themes = [{ id: '1', name: 'Школа' }];
    });
    vi.mocked(app.source.load).mockResolvedValue(snapshot);
    await app.importAndStart();
    app.button('[data-panel-group="settings"]').click();
    vi.useFakeTimers();
    try {
      app.button('[data-action="answer"][data-answer="tie"]').click();
      const names = () => [...app.root.querySelectorAll('.comparison-tag')].map((tag) => tag.textContent);
      const first = names();
      expect(first).toHaveLength(3);
      expect(first.at(-1)).toBe('Школа');
      vi.advanceTimersByTime(2500);
      const second = names();
      expect(second).not.toEqual(first);
      app.chooseGroupDisplay('list');
      expect(names()).toEqual(first.filter((name) => second.includes(name)));
      app.root.querySelector<HTMLInputElement>('[name="show-common-tags"]')!.click();
      expect(app.root.querySelector('.comparison-tags')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('показывает состав группы равных и принимает один ответ за всю сторону', async () => {
    await app.startDemoComparison();
    for (let count = 0; count < 3; count++) app.button('[data-action="answer"][data-answer="tie"]').click();
    app.button('[data-panel-group="settings"]').click();
    app.chooseGroupDisplay('list');

    const group = app.root.querySelector<HTMLElement>('.comparison-group')!;
    expect(group.getAttribute('aria-label')).toBe('4 тайтла на одном месте');
    expect(group.querySelectorAll('ul:not([hidden]) .comparison-group-cover img')).toHaveLength(4);
    expect(group.querySelectorAll('button')).toHaveLength(1);
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="russianTitle"]')!.click();
    app.root.querySelector<HTMLInputElement>('[name="display-field"][value="originalTitle"]')!.click();

    const groupList = app.root.querySelector<HTMLElement>('.comparison-group-scroll')!;
    expect(groupList.querySelectorAll('li > span.visually-hidden')).toHaveLength(4);
    expect(groupList.tabIndex).toBe(-1);
    groupList.focus();
    expect(document.activeElement).not.toBe(groupList);
    const shortcut = groupList
      .closest('.comparison-group')!
      .querySelector('[aria-keyshortcuts]')!
      .getAttribute('aria-keyshortcuts')!;
    expect(app.pressKey(shortcut)).toBe(true);
    expect(app.root.querySelector('.comparison-progress-label strong')?.textContent).toBe('4');
  });

  it('сохраняет видимую карточку и паузу карусели при смене языка', async () => {
    await app.startDemoComparison();
    vi.useFakeTimers();
    try {
      app.button('[data-action="answer"][data-answer="tie"]').click();
      const position = () => app.root.querySelector('[data-carousel-position]')!.textContent;
      const first = position();
      vi.advanceTimersByTime(2500);
      const second = position();
      expect(second).not.toBe(first);
      app.button('[data-carousel-pause]').click();
      const language = app.root.querySelector<HTMLSelectElement>('[data-locale]')!;
      for (const value of ['en', 'ru']) {
        language.value = value;
        language.dispatchEvent(new Event('change', { bubbles: true }));
        expect(app.button('[data-carousel-pause]').getAttribute('aria-pressed')).toBe('true');
        expect(position()).toBe(second);
        vi.advanceTimersByTime(2500);
        expect(position()).toBe(second);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('переключает способ показа группы и циклически меняет карточки каждые 2,5 секунды', async () => {
    await app.startDemoComparison();
    app.button('[data-action="answer"][data-answer="tie"]').click();
    const group = app.root.querySelector('[data-comparison-carousel]')!;
    const onLeft = group.hasAttribute('data-comparison-left');
    const slideIds = [...group.querySelectorAll<HTMLElement>('[data-carousel-work]')].map(
      (card) => card.dataset.carouselWork,
    );
    const dates = slideIds.map((id) => Date.parse(DEMO_SNAPSHOT.works.find((work) => work.id === id)!.releaseDate!));
    expect(dates[0]).toBeLessThan(dates[1]!);
    const firstWork = group.getAttribute(onLeft ? 'data-comparison-left' : 'data-comparison-right')!;
    const firstIndex = slideIds.indexOf(firstWork);
    const nextIndex = (firstIndex + 1) % slideIds.length;
    app.button('[data-panel-group="settings"]').click();
    expect(
      app.root.querySelector<HTMLOptionElement>('select[name="comparison-group-display"] option[selected]')?.value,
    ).toBe('carousel');
    expect(group.querySelector('.comparison-carousel-pause')).not.toBeNull();

    vi.useFakeTimers();
    try {
      app.chooseGroupDisplay('representative');
      const manual = app.root.querySelector('[data-comparison-carousel]')!;
      expect(
        manual
          .querySelector('[data-carousel-slide]:not([hidden]) [data-carousel-work]')
          ?.getAttribute('data-carousel-work'),
      ).toBe(firstWork);
      expect(manual.querySelector('.comparison-carousel-pause')).toBeNull();
      expect(manual.querySelector('.comparison-carousel-counter strong')?.textContent).toBe('2');
      vi.spyOn(manual, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 160, 250));
      for (const footer of manual.querySelectorAll('.card-meta')) {
        vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 220, 160, 20));
      }
      manual.dispatchEvent(new PointerEvent('pointerenter', { clientX: 250, pointerType: 'mouse' }));
      expect(manual.querySelector('.comparison-carousel-position')?.textContent).toBe('2');
      manual.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
      vi.advanceTimersByTime(2500);
      expect(manual.querySelector('.comparison-carousel-position')?.textContent).toBe('2');

      app.chooseGroupDisplay('carousel');
      const carousel = app.root.querySelector('[data-comparison-carousel]')!;
      const visibleWork = () =>
        carousel
          .querySelector('[data-carousel-slide]:not([hidden]) [data-carousel-work]')
          ?.getAttribute('data-carousel-work');
      expect(visibleWork()).toBe(firstWork);
      expect(carousel.querySelector('[data-carousel-slide][hidden] img')?.getAttribute('loading')).toBe('eager');
      const counter = carousel.querySelector('.comparison-carousel-counter')!;
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe(String(firstIndex + 1));
      expect(counter.querySelector('strong')?.textContent).toBe('2');
      vi.advanceTimersByTime(2499);
      expect(visibleWork()).toBe(firstWork);
      vi.advanceTimersByTime(1);
      const second = visibleWork();
      expect(second).toBe(slideIds[nextIndex]);
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe(String(nextIndex + 1));
      expect(counter.querySelector('strong')?.textContent).toBe('2');

      const pause = carousel.querySelector<HTMLButtonElement>('.comparison-carousel-pause')!;
      pause.click();
      vi.advanceTimersByTime(2500);
      expect(visibleWork()).toBe(second);
      pause.click();
      vi.advanceTimersByTime(2500);
      expect(visibleWork()).toBe(firstWork);

      vi.spyOn(carousel, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 160, 250));
      for (const description of carousel.querySelectorAll('.choice-description')) {
        vi.spyOn(description, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 150, 160, 100));
      }
      for (const footer of carousel.querySelectorAll('.card-meta')) {
        vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 220, 160, 20));
      }
      const point = (type: string, x: number, pointerType = 'mouse', y = 60) =>
        carousel.dispatchEvent(
          new PointerEvent(type, { bubbles: type === 'pointermove', clientX: x, clientY: y, pointerType }),
        );
      point('pointerenter', 250, 'touch');
      expect(visibleWork()).toBe(firstWork);
      vi.advanceTimersByTime(1000);
      point('pointerenter', 250);
      expect(visibleWork()).toBe(slideIds[1]);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(true);
      vi.advanceTimersByTime(5000);
      expect(visibleWork()).toBe(slideIds[1]);
      point('pointermove', 105, 'mouse', 235);
      expect(visibleWork()).toBe(slideIds[1]);
      point('pointermove', 105, 'mouse', 195);
      expect(visibleWork()).toBe(slideIds[0]);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(false);
      point('pointermove', 250);
      expect(counter.querySelector('.comparison-carousel-position')?.textContent).toBe('2');
      expect(carousel.classList.contains('is-cover-hovered')).toBe(true);
      point('pointerleave', 270);
      expect(carousel.classList.contains('is-cover-hovered')).toBe(false);
      vi.advanceTimersByTime(2499);
      expect(visibleWork()).toBe(slideIds[1]);
      vi.advanceTimersByTime(1);
      expect(visibleWork()).toBe(slideIds[0]);

      app.root.querySelector<HTMLElement>('.comparison-section h1')!.focus();
      expect(app.pressKey(onLeft ? 'ArrowLeft' : 'ArrowRight')).toBe(true);
      expect(app.root.querySelector('.comparison-progress-label strong')?.textContent).toBe('2');
      app.chooseGroupDisplay('list');
      expect(app.root.querySelector('[data-comparison-carousel]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

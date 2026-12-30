// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { ComparisonApp } from './comparison-app';
let app: ComparisonApp;
beforeEach(async ({ onTestFinished }) => {
  app = new ComparisonApp();
  onTestFinished(() => app.close());
  await app.initialize();
});
describe('сравнение реальной коллекции', () => {
  it('выполняет ответы, пропуск и отмену с клавиатуры', async () => {
    await app.importAndStart();
    const session = () => app.store.get('shikimori:42')!.session!;

    expect(app.sendKey('keyup', 'ArrowLeft')).toBe(false);
    expect(app.sendKey('keydown', 'ArrowLeft')).toBe(true);
    expect(app.sendKey('keydown', 'ArrowLeft', { repeat: true })).toBe(true);
    expect(session().history).toHaveLength(0);
    expect(app.sendKey('keyup', 'ArrowLeft')).toBe(true);
    const beforeSkip = session();
    expect(beforeSkip.history.at(-1)?.answer).toBe('left');
    expect(app.pressKey(' ')).toBe(true);
    expect(session().history.at(-1)?.answer).toBe('skip');

    expect(app.pressKey('я', { code: 'KeyZ', ctrlKey: true })).toBe(true);
    expect(session().history.at(-1)?.type).toBe('undo');
    expect(session().progress).toEqual(beforeSkip.progress);

    expect(app.pressKey('ArrowRight')).toBe(true);
    expect(session().history.at(-1)?.answer).toBe('right');
    expect(app.pressKey('ArrowDown')).toBe(true);
    expect(session().history.at(-1)?.answer).toBe('tie');
  });

  it('сохраняет горячие клавиши после отмены и переключения настроек', async () => {
    await app.importAndStart();
    const history = () => app.store.get('shikimori:42')!.session!.history;
    expect(app.pressKey('ArrowLeft')).toBe(true);
    const undo = app.button('[data-action="undo-comparison"]');
    expect(undo.tabIndex).toBe(-1);
    const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    undo.dispatchEvent(mousedown);
    expect(mousedown.defaultPrevented).toBe(true);
    undo.focus();
    expect(document.activeElement).not.toBe(undo);
    undo.click();
    expect(history().at(-1)?.type).toBe('undo');

    app.button('[data-panel-group="settings"]').click();
    const checkbox = app.root.querySelector<HTMLInputElement>('[name="display-field"][value="status"]')!;
    expect(checkbox.tabIndex).toBe(-1);
    checkbox.click();
    expect(app.root.querySelector('.filter-panel')!.contains(document.activeElement)).toBe(false);

    const display = app.root.querySelector<HTMLSelectElement>('[name="comparison-group-display"]')!;
    expect(display.tabIndex).toBe(-1);
    display.focus();
    expect(app.pressKey('ArrowRight')).toBe(true);
    expect(history().at(-1)?.answer).toBe('right');
    expect(document.activeElement).not.toBe(display);
  });

  it('возвращает обычный фокус вне сравнения и игнорирует посторонние клавиши', async () => {
    await app.importAndStart();
    const navigationButton = () => app.button('nav [data-screen="selection"]');
    expect(navigationButton().tabIndex).toBe(-1);
    const initial = app.store.get('shikimori:42')!.session;
    expect(app.pressKey('Tab')).toBe(false);
    expect(app.pressKey('Tab', { shiftKey: true })).toBe(false);
    expect(app.pressKey('ArrowLeft', { repeat: true })).toBe(true);
    expect(app.store.get('shikimori:42')!.session).toEqual(initial);

    app.finishComparison();
    const completed = app.store.get('shikimori:42')!.session;
    expect(navigationButton().tabIndex).toBe(0);
    expect(app.root.querySelector('[data-action="undo-comparison"]')).toBeNull();
    expect(app.pressKey('z', { ctrlKey: true })).toBe(false);
    expect(app.store.get('shikimori:42')!.session).toEqual(completed);

    app.button('[data-screen="comparison"]').click();
    expect(app.pressKey('Tab')).toBe(false);
  });
});

// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { MemoryCollectionStore } from '../storage/collection-store';
import { openApplicationSample } from './application-sample';

it('после повторного открытия демо одна клавиша даёт один ответ и одну запись', async () => {
  const save = vi.spyOn(MemoryCollectionStore.prototype, 'set');
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      openApplicationSample();
      const dialog = document.querySelector<HTMLDialogElement>('.catalog-app-dialog')!;
      dialog.querySelector<HTMLButtonElement>('[data-action="load-demo"]')!.click();
      const start = () => dialog.querySelector<HTMLButtonElement>('[data-action="start-comparison"]');
      await vi.waitFor(() => expect(start()).not.toBeNull());
      start()!.click();
      const heading = () => dialog.querySelector<HTMLElement>('[data-comparison-section] h1')!;
      expect(document.activeElement).toBe(heading());
      save.mockClear();
      for (const type of ['keydown', 'keyup']) {
        document.activeElement!.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowLeft', bubbles: true, cancelable: true }));
      }
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]?.[0].session?.history).toHaveLength(1);
      expect(document.activeElement).toBe(heading());
      dialog.close();
      await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
    }
  } finally {
    document.querySelector<HTMLDialogElement>('.catalog-app-dialog')?.close();
    save.mockRestore();
  }
});

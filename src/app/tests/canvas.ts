import { vi } from 'vitest';

/** Записывает видимые подписи постера в среде без Canvas. */
export function observePosterText() {
  const fillText = vi.fn();
  const context = {
    save: vi.fn(),
    restore: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
    fillText,
    scale: vi.fn(),
    translate: vi.fn(),
    arc: vi.fn(),
    lineTo: vi.fn(),
    roundRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    fill: vi.fn(),
    measureText: () => ({ width: 100 }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return { ...context, canvas: this } as unknown as CanvasRenderingContext2D;
  });
  return fillText;
}

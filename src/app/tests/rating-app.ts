import { expect, vi } from 'vitest';
import { LIST_FIXTURE } from './list-fixture';
import { createCollection } from '../../entities/collection/collection';
import type { Collection } from '../../entities/collection/model';
import { ratingAssignments } from '../../entities/rating/ratings';
import type { ListMetadataSource } from '../../integrations/list-source';
import { PairwiseSorterEngine } from '../../entities/sorting/engine';
import { BrowserCollectionStore } from '../../storage/collection-store';
import { ShareScreen } from '../share-screen';
import { observePosterText } from './canvas';
import { TestApp } from './test-app';

export class RatingApp extends TestApp {
  ids!: string[];
  groups!: string[][];
  readonly lookupProfile = vi.fn<ListMetadataSource['lookupProfile']>();
  readonly loadExport = vi.fn<ListMetadataSource['loadExport']>();
  async initialize() {
    this.store = await BrowserCollectionStore.open(this.database);
    const snapshot = structuredClone(LIST_FIXTURE);
    snapshot.profile = {
      id: '42',
      nickname: 'ratings-user',
      source: 'shikimori',
      url: 'https://shikimori.io/ratings-user',
    };
    this.lookupProfile.mockReset().mockResolvedValue({ ...snapshot.profile, nickname: 'Ratings.User' });
    this.loadExport.mockReset().mockResolvedValue('[]');
    snapshot.works = snapshot.works.map((anime) => ({ ...anime, coverUrl: null, kind: 'tv' }));
    this.ids = snapshot.entries.slice(0, 4).map((entry) => entry.workId);
    this.groups = [[this.ids[0]!], [this.ids[1]!, this.ids[2]!], [this.ids[3]!]];
    const collection = createCollection(snapshot, this.ids, 'ratings');
    this.setOrder(collection, this.groups);
    expect(await this.store.set(collection)).toBe('saved');
    await this.startApp();
  }
  /** Открывает тир-лист, где ряды C и D можно расширить сверх начального лимита. */
  async openTierList() {
    const order = Array.from({ length: 22 }, (_, i) => String(i + 1));
    const collection = createCollection(
      {
        ...LIST_FIXTURE,
        profile: this.store.get('ratings')!.profile,
        works: order.map((id) => ({ ...LIST_FIXTURE.works[0]!, id, completedCount: id === '16' ? 200000 : 0 })),
        entries: order.map((id) => ({ ...LIST_FIXTURE.entries[0]!, id, workId: id })),
      },
      order,
      'ratings',
    );
    this.setOrder(
      collection,
      order.map((id) => [id]),
    );
    expect(await this.store.set(collection)).toBe('saved');
    await this.startApp();
    observePosterText();
    await this.openShare();
    this.selectShareLayout('tiers');
  }
  /** Первый переход ждёт модуль, повторный открывает редактор сразу. */
  async openShare(selector = '[data-screen="share"]'): Promise<void> {
    this.button(selector).click();
    await vi.dynamicImportSettled();
    expect(this.root.querySelector('.collage-page')).not.toBeNull();
  }

  /** Переключает формат в настройках коллажа. */
  selectShareLayout(value: string) {
    const field = this.root.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Выбирает категорию топа в панели или мобильном окне. */
  selectStatisticsTop(host: string, value: string) {
    const field = this.root.querySelector<HTMLSelectElement>(host + ' [name="statistics-top"]')!;
    field.value = value;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Переключает один из флажков фильтра коллажа. */
  toggleFilter(group: 'kind' | 'era' | 'popularity' | 'genre' | 'theme', value: string) {
    this.root.querySelector<HTMLInputElement>(`[name="collage-${group}"][value="${value}"]`)!.click();
  }
  /** Восстанавливает сохранённую коллекцию без сети в новом экземпляре приложения. */
  async startApp(enrich: ListMetadataSource['enrich'] = vi.fn(), share?: ShareScreen): Promise<void> {
    await this.mount({ load: vi.fn(), enrich, lookupProfile: this.lookupProfile, loadExport: this.loadExport }, share);
    this.root.querySelector<HTMLButtonElement>('[data-action="resume-selection"]')?.click();
    await vi.waitFor(() => {
      expect(this.root.querySelector('.result-table')).not.toBeNull();
    });
  }

  /** Устанавливает готовый порядок с заданными классами равных для проверки оценивания. */
  setOrder(collection: Collection, ordered: string[][]): void {
    const engine = new PairwiseSorterEngine({
      known: ordered.map((group) => group.map((id) => ({ id, title: id, userScore: 8, communityScore: 8 }))),
      pending: [],
    });
    collection.session = engine.getState();
    collection.orderedIds = ordered.flat();
    collection.comparisonSelection = { ids: [...collection.orderedIds], scenario: 'new' };
    collection.ratingSetIds = [...collection.orderedIds];
  }

  /** Возвращает сохранённые оценки по ID, независимо от их порядка в DOM. */
  grades(): ReturnType<typeof ratingAssignments> {
    const collection = this.store.get('ratings')!;
    return ratingAssignments(
      collection.orderedIds.map((id) => [id]),
      collection.ratings,
    );
  }

  /** Отправляет обычное изменение выбранного элемента управления. */
  change(name: string, value: string): void {
    const control = this.root.querySelector<HTMLSelectElement>(`[name="${name}"]`)!;
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Перемещает границу через клавиатуру с проверкой допустимой позиции. */
  moveBoundary(score: number, position: number): void {
    for (let step = 0; step <= this.ids.length; step++) {
      const grip = this.button(`[data-rating-divider="${score}"]`);
      const current = Number(grip.dataset.ratingPosition);
      if (current === position) return;
      grip.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: current > position ? 'ArrowUp' : 'ArrowDown',
          bubbles: true,
          cancelable: true,
        }),
      );
    }
    throw new Error(`Не удалось переместить границу ${score} к позиции ${position}.`);
  }

  /** Выставляет одну оценку с помощью пресета и перемещения границы. */
  rateAll(score: number): void {
    this.change('rating-method', 'bell');
    this.change('rating-center', '10');
    if (score !== 10) this.moveBoundary(score, 0);
  }

  /** Выставляет четыре разных балла и фиксирует геометрию строк для проверки жеста. */
  prepareRatingDrag(): void {
    this.rateAll(10);
    this.moveBoundary(9, 1);
    this.moveBoundary(8, 2);
    this.moveBoundary(7, 3);
    this.mockRatingDragGeometry();
  }

  /** Фиксирует координаты допустимых промежутков для синтетического перемещения. */
  mockRatingDragGeometry(): void {
    for (const selector of ['.result-table', '.result-table-wrap']) {
      vi.spyOn(this.root.querySelector(selector)!, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, 600, 500),
      );
    }
    this.root.querySelectorAll('[data-ordered-id]').forEach((row, index) => {
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100 + index * 70, 600, 70));
    });
  }

  /** Имитирует основной указатель мыши или касания на ручке оценки. */
  ratingPointer(grip: HTMLElement, type: string, y: number, pointerType = 'mouse'): void {
    grip.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        pointerId: 1,
        pointerType,
        button: 0,
        clientX: 24,
        clientY: y,
      }),
    );
  }
  async openIntermediate() {
    await this.mount({
      load: vi.fn(),
      enrich: vi.fn(),
      lookupProfile: this.lookupProfile,
      loadExport: this.loadExport,
    });
  }
}

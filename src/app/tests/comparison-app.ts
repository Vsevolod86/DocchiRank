import { expect, vi } from 'vitest';
import { LIST_FIXTURE } from './list-fixture';
import type { ListMetadataSource } from '../../integrations/list-source';
import { PairwiseSorterEngine } from '../../entities/sorting/engine';
import { TestApp } from './test-app';

export class ComparisonApp extends TestApp {
  source!: ListMetadataSource;
  async initialize() {
    const snapshot = structuredClone(LIST_FIXTURE);
    snapshot.works = snapshot.works
      .slice(0, 4)
      .map((anime) => ({ ...anime, coverUrl: `https://shikimori.io/covers/${anime.id}.jpg` }));
    snapshot.entries = snapshot.entries.slice(0, 4);
    snapshot.profile = {
      id: '42',
      nickname: 'public-user',
      source: 'shikimori',
      url: 'https://shikimori.io/public-user',
    };
    this.source = {
      load: vi.fn(async () => structuredClone(snapshot)),
      lookupProfile: vi.fn(async () => snapshot.profile),
      loadExport: vi.fn(),
      enrich: vi.fn(async (data) => ({ snapshot: data, matched: data.works.length, error: null })),
    };
    await this.startApp();
  }
  /** Перезапускает приложение с новым экземпляром постоянного хранилища. */
  async startApp(): Promise<void> {
    await this.mount(this.source);
  }

  /** Запускает демонстрацию с отдельным сравнением каждого тайтла. */
  async startDemoComparison(): Promise<void> {
    this.button('[data-action="load-demo"]').click();
    await vi.waitFor(() => expect(this.root.querySelectorAll('.anime-choice')).toHaveLength(9));
    this.button('[data-action="start-comparison"]').click();
  }

  /** Загружает публичный список, выбирает его и запускает настоящий движок. */
  async importAndStart(): Promise<void> {
    await this.importAndSelect();
    this.button('[data-action="start-comparison"]').click();
    expect(this.root.querySelector('[data-action="answer"]')).not.toBeNull();
  }

  /** Запускает общий рейтинг списка, у которого все тайтлы относятся к одной теме. */
  async importAndStartWithThemes(): Promise<void> {
    const snapshot = await this.source.load('public-user');
    const school = { id: '23', name: 'Школа' };
    snapshot.works = snapshot.works.map((work) => ({ ...work, genres: [], themes: [school] }));
    vi.mocked(this.source.load).mockResolvedValue(snapshot);
    await this.importAndStart();
    await this.persisted;
  }

  /** Запускает импорт по нику без действий на странице набора. */
  submitProfile(): void {
    const method = this.root.querySelector<HTMLSelectElement>('#import-method')!;
    method.value = 'profile';
    method.dispatchEvent(new Event('change', { bubbles: true }));
    this.root.querySelector<HTMLInputElement>('#profile-input')!.value = 'public-user';
    this.root.querySelector<HTMLFormElement>('#profile-form')!.requestSubmit();
  }

  /** Загружает публичный список и отмечает доступные произведения. */
  async importAndSelect(): Promise<void> {
    this.submitProfile();
    await vi.waitFor(() => {
      expect(this.root.querySelectorAll('.anime-choice')).toHaveLength(4);
      expect(this.root.querySelector('[data-action="cancel-import"]')).toBeNull();
    });
    this.button('[data-action="select-all"]').click();
  }

  /** Повторно импортирует ту же выгрузку Shikimori и выбирает все тайтлы. */
  async importFileAndSelect(): Promise<void> {
    const method = this.root.querySelector<HTMLSelectElement>('#import-method')!;
    method.value = 'file';
    method.dispatchEvent(new Event('change', { bubbles: true }));
    const content = JSON.stringify(
      LIST_FIXTURE.works.slice(0, 4).map((work) => ({
        target_id: Number(work.id),
        target_type: 'Anime',
        target_title: work.name,
        status: 'completed',
        score: 0,
      })),
    );
    const files = new DataTransfer();
    files.items.add(new File([content], 'public-user_animes.json'));
    this.root.querySelector<HTMLInputElement>('#json-input')!.files = files.files;
    this.root.querySelector<HTMLFormElement>('#json-import-form')!.requestSubmit();
    await vi.waitFor(() => expect(this.button('[data-action="reset-filters"]').disabled).toBe(false));
    this.button('[data-action="reset-filters"]').click();
    this.button('[data-action="select-all"]').click();
  }

  /** Завершает небольшой пример последовательными согласованными предпочтениями. */
  finishComparison(): void {
    for (let i = 0; i < 50; i++) {
      if (!PairwiseSorterEngine.restore(this.store.get('shikimori:42')!.session).getView().current) return;
      this.button('[data-action="answer"][data-answer="left"]').click();
    }
    throw new Error('Движок не завершил пример за 50 ответов.');
  }

  /** Дожидается предпросмотра или ошибки при чтении локальной копии. */
  async chooseBackup(text: string, expectedPreview = true): Promise<void> {
    this.selectBackup(new File([text], 'docchirank.json', { type: 'application/json' }));
    await vi.waitFor(() => {
      expect(
        this.root.querySelector(expectedPreview ? '.backup-preview' : '.import-error:not([hidden])'),
      ).not.toBeNull();
    });
  }

  /** Передаёт файл стандартному обработчику выбора резервной копии. */
  selectBackup(file: File): void {
    const input = this.root.querySelector<HTMLInputElement>('[name="collection-backup"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Меняет режим через выпадающий список настроек сравнения. */
  chooseGroupDisplay(value: string): void {
    const choice = this.root.querySelector<HTMLSelectElement>('select[name="comparison-group-display"]')!;
    choice.value = value;
    choice.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /** Отправляет полное нажатие клавиши и возвращает признак обработки. */
  pressKey(key: string, options: KeyboardEventInit = {}): boolean {
    const preventedOnPress = this.sendKey('keydown', key, options);
    return this.sendKey('keyup', key, { ...options, repeat: false }) || preventedOnPress;
  }

  /** Отправляет отдельную фазу клавиши сфокусированному элементу. */
  sendKey(type: 'keydown' | 'keyup', key: string, options: KeyboardEventInit = {}): boolean {
    const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...options });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event.defaultPrevented;
  }
}

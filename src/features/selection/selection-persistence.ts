import type { Collection, SavedSelection } from '../../entities/collection/model';
import type { CollectionStore, CollectionSummary } from '../../storage/collection-store';
import type { SelectionStore } from '../../storage/selection-store';

const resumeError = 'Коллекция сохранена, но не удалось обновить быстрый доступ к продолжению.';

/** Доступные сохранения и текущий выбор в карточке «Продолжить». */
export interface ResumeOptions {
  collections: CollectionSummary[];
  selected: CollectionSummary | null;
}

/** Отдельно отслеживает запись каждой коллекции и последний указатель продолжения. */
export class SelectionPersistence {
  private readonly writes = new Set<Promise<unknown>>();

  /** Закрытие приложения ждёт уже начатые операции, включая обновление указателя. */
  async flush(): Promise<void> {
    await Promise.allSettled(this.writes);
  }

  private track<T>(operation: Promise<T>): Promise<T> {
    this.writes.add(operation);
    const done = () => this.writes.delete(operation);
    void operation.then(done, done);
    return operation;
  }

  private saveSequence = 0;
  private selectionSequence = 0;
  private resumeId: string | null;
  private readonly pendingSaves = new Map<string, number>();
  private readonly saveErrors = new Map<string, string>();

  /** Принимает хранилища и последний указатель продолжения. */
  constructor(
    private readonly store: CollectionStore,
    private readonly selectionStore: SelectionStore | undefined,
    saved: SavedSelection | null,
  ) {
    this.resumeId = saved?.collectionId ?? null;
  }

  /** Возвращает ошибку записи без перечисления остальных коллекций. */
  saveError(activeId: string): string | null {
    return this.saveErrors.get(activeId) ?? null;
  }

  /** При отсутствии указанного сохранения предлагает первое доступное. */
  summary(): ResumeOptions {
    const collections = this.store.listSummaries().filter(item => item.source !== 'demo');
    const selected = collections.find(item => item.id === this.resumeId) ?? collections[0] ?? null;
    return { collections, selected };
  }

  /** Возвращает коллекцию, которую сейчас предлагает продолжить приложение. */
  resumeCollection(): Collection | null {
    const { selected } = this.summary();
    return selected && this.store.get(selected.id);
  }

  /** Выбирает коллекцию с существующим сохранением для быстрого продолжения. */
  preferCollection(id: string): boolean {
    if (!this.summary().collections.some(item => item.id === id)) return false;
    this.resumeId = id;
    return true;
  }

  /** Удаляет сохранение и переключает быстрый доступ, если он указывал на удалённую запись. */
  remove(id: string): Promise<string | null> {
    return this.track(this.removeSaved(id));
  }

  private async removeSaved(id: string): Promise<string | null> {
    const result = await this.store.remove(id);
    if (result === 'conflict') return 'Сохранение изменилось в другой вкладке. Обнови страницу и проверь его перед удалением.';
    if (result === 'failed') return 'Не удалось удалить сохранение. Попробуй ещё раз.';

    this.saveErrors.delete(id);
    const savedId = this.selectionStore?.get()?.collectionId;
    if (this.resumeId === id) this.resumeId = savedId === id ? null : savedId ?? null;
    if (this.selectionStore && savedId === id) {
      const { selected } = this.summary();
      this.selectionStore.set(selected && { collectionId: selected.id });
    }
    return null;
  }

  /** Обновляет указатель после открытия без повторной записи коллекции. */
  rememberOpened(collection: Collection): void {
    if (this.pendingSaves.has(collection.id) || this.saveErrors.has(collection.id)) return;
    this.selectionSequence = ++this.saveSequence;
    if (!this.remember(collection.id)) this.saveErrors.set(collection.id, resumeError);
  }

  /** Возвращает ошибку актуальной записи или undefined, если уведомление не нужно. */
  save(collection: Collection): Promise<string | null | undefined> {
    return this.track(this.write(collection));
  }

  private async write(collection: Collection): Promise<string | null | undefined> {
    const id = collection.id;
    const write = this.store.set(collection);
    if (collection.profile.source === 'demo') { await write; return; }
    const ticket = ++this.saveSequence;
    this.pendingSaves.set(id, ticket);
    const result = await write;

    let error: string | null = null;
    if (result === 'conflict') {
      error = 'Эта коллекция изменилась в другой вкладке. Экспортируй изменения из этой вкладки перед перезагрузкой.';
    } else if (result === 'failed') {
      error = 'Не удалось сохранить коллекцию в браузере. Прогресс остаётся в этой вкладке. Экспортируй резервную копию.';
    } else if (ticket > this.selectionSequence) {
      this.selectionSequence = ticket;
      // Новая выборка без сессии не перехватывает кнопку продолжения сохранённого сравнения.
      const previous = !collection.session && this.resumeId && this.resumeId !== id ? this.store.get(this.resumeId) : null;
      if (!previous?.session && !this.remember(id)) error = resumeError;
    }

    if (this.pendingSaves.get(id) !== ticket) return;
    this.pendingSaves.delete(id);
    if (error) this.saveErrors.set(id, error);
    else this.saveErrors.delete(id);
    return error;
  }

  /** Сохраняет указатель и запоминает его для текущей вкладки. */
  private remember(collectionId: string): boolean {
    if (this.selectionStore && !this.selectionStore.set({ collectionId })) return false;
    this.resumeId = collectionId;
    return true;
  }
}

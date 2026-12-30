import { vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { demoSource } from '../../integrations/demo';
import type { ListMetadataSource } from '../../integrations/list-source';
import { BrowserCollectionStore } from '../../storage/collection-store';
import { BrowserSelectionStore } from '../../storage/selection-store';
import { mountApp } from '../mount-app';
import type { ShareScreen } from '../share-screen';

/** База и указатель принадлежат одному тесту и переживают перезапуски приложения внутри него. */
export class TestApp {
  readonly database = new IDBFactory();
  private readonly values = new Map<string, string>();
  readonly storage: Pick<Storage, 'getItem' | 'setItem'> = {
    getItem: (key) => this.values.get(key) ?? null,
    setItem: (key, value) => {
      this.values.set(key, value);
    },
  };
  root!: HTMLElement;
  store!: BrowserCollectionStore;
  persisted?: Promise<unknown>;
  private dispose?: ReturnType<typeof mountApp>;

  protected async mount(source: ListMetadataSource, share?: ShareScreen): Promise<void> {
    await this.dispose?.();
    await this.persisted;
    this.root = document.createElement('div');
    this.root.id = 'app';
    document.body.replaceChildren(this.root);
    this.store = await BrowserCollectionStore.open(this.database);
    const save = this.store.set.bind(this.store);
    vi.spyOn(this.store, 'set').mockImplementation((collection) => (this.persisted = save(collection)));
    this.dispose = mountApp(
      this.root,
      { demo: demoSource, shikimori: source },
      this.store,
      new BrowserSelectionStore(this.storage),
      share,
    );
  }

  button(selector: string): HTMLButtonElement {
    return this.root.querySelector<HTMLButtonElement>(selector)!;
  }

  async close(): Promise<void> {
    try {
      await this.dispose?.();
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
      document.body.replaceChildren();
      localStorage.clear();
    }
  }
}

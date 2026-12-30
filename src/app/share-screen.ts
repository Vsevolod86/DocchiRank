import type { Preferences } from '../storage/preferences';
import type { Collection } from '../entities/collection/model';
import type { PopularityById } from '../entities/classification/popularity';
import type { ResultViewData } from '../features/rating/result-view-data';
import type { PageView } from '../pages/page-view';
import type { SharePage } from '../pages/share';
import { demoSharePage } from '../pages/demo-share';
import { renderButton } from '../shared/ui/button';

/** Chromium может запомнить неудачный import до перезагрузки вкладки. */
async function loadSharePage() {
  if (navigator.onLine === false) throw new Error('Нет подключения к сети');
  return import('../pages/share');
}

/** Загружает редактор один раз, сохраняя черновики только в пределах открытого приложения. */
export class ShareScreen {
  private editor?: SharePage;
  private status: 'idle' | 'loading' | 'failed' = 'idle';

  constructor(private readonly load = loadSharePage) {}

  async open(refresh: () => void, preferences: Preferences): Promise<void> {
    if (this.editor || this.status === 'loading') return;
    this.status = 'loading';
    try {
      const { SharePage } = await this.load();
      this.editor = new SharePage(preferences);
      this.status = 'idle';
    } catch {
      this.status = 'failed';
    }
    refresh();
  }

  forget(id: string): void {
    this.editor?.forget(id);
  }

  page(collection: Collection, result: ResultViewData, popularity: PopularityById): PageView {
    if (this.editor) return this.editor.view(collection, result, popularity);
    const retry = renderButton({ label: 'Повторить загрузку', variant: 'primary', attributes: { 'data-screen': 'share' } });
    if (this.status === 'failed' && collection.profile.source === 'demo') return demoSharePage(collection, retry);
    const status = this.status === 'failed'
      ? `<p role="alert">Не удалось загрузить редактор коллажей. Проверь подключение к сети.</p>${retry}`
      : '<p role="status" data-share-loading>Загружаю редактор коллажей…</p>';
    return {
      content: `<section><h1 tabindex="-1">Поделиться</h1>${status}</section>`,
      panel: null, details: [],
    };
  }
}

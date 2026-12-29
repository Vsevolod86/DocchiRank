import type { Collection } from '../entities/collection/model';
import type { PopularityById } from '../entities/collection/popularity';
import type { ResultViewData } from '../features/collection/result-view-data';
import type { PageView } from '../pages/page-view';
import type { ShareDrafts, sharePage } from '../pages/share';
import { demoSharePage } from '../pages/demo-share';
import { renderButton } from '../shared/ui/button';

/** Загружает редактор один раз, сохраняя черновики только в пределах открытого приложения. */
export class ShareScreen {
  private editor?: { page: typeof sharePage; drafts: ShareDrafts };
  private status: 'idle' | 'loading' | 'failed' = 'idle';

  constructor(private readonly load = () => import('../pages/share')) {}

  async open(refresh: () => void): Promise<void> {
    if (this.editor || this.status === 'loading') return;
    this.status = 'loading';
    try {
      const { sharePage, ShareDrafts } = await this.load();
      this.editor = { page: sharePage, drafts: new ShareDrafts() };
      this.status = 'idle';
    } catch {
      this.status = 'failed';
    }
    refresh();
  }

  save(): void {
    this.editor?.drafts.save();
  }

  page(collection: Collection, result: ResultViewData, popularity: PopularityById): PageView {
    if (this.editor) return this.editor.page(collection, this.editor.drafts, result, popularity);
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

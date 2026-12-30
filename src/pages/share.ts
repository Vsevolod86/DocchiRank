import { i18n } from '../shared/i18n/i18n';
import type { Preferences } from '../storage/preferences';
import type { Collection } from '../entities/collection/model';
import type { PopularityById } from '../entities/classification/popularity';
import type { ResultViewData } from '../features/rating/result-view-data';
import { ShareDrafts, type ShareDraft } from '../features/share/share-drafts';
import { sameShareData, shareViewData, type ShareViewData } from '../features/share/share-view-data';
import { mountCollageEditor } from '../widgets/share/collage-editor';
import { collageFilters } from '../widgets/share/collage-filters';
import { layoutSelect, shareOptions } from '../widgets/share/collage-options';
import { SharePreferences } from '../widgets/share/share-preferences';
import type { PageView, PageWidget } from './page-view';
import shareStyles from './share.css?inline';

/** Отложенная страница живёт до закрытия приложения, редактор — до смены данных или экрана. */
export class SharePage {
    private readonly drafts = new ShareDrafts();
    private readonly preferences: SharePreferences;

    constructor(preferences: Preferences) {
        this.preferences = new SharePreferences(preferences);
    }

    forget(id: string): void {
        this.drafts.forget(id);
    }

    view(collection: Collection, result: ResultViewData, popularity: PopularityById): PageView {
        const data = shareViewData(collection, result, popularity);
        const filters = collageFilters(data.ranked, data.media, data.canRefresh);
        return {
            content: `<section class="collage-page">
                <div class="section-heading">
                    <h1 tabindex="-1">${i18n.share.shareYourFavorites}</h1>
                    <label class="collage-format" data-collage-format title="${i18n.share.collageLayout}">
                        <span class="visually-hidden">${i18n.share.collageLayout}</span>
                        ${layoutSelect()}
                    </label>
                </div>
                <div id="collage-top"></div>
            </section>`,
            panel: {
                className: 'filter-panel collage-panel', label: i18n.share.collageSettings,
                sections: { settings: shareOptions(filters) },
            },
            details: [new CollageDetail(data, this.drafts.forRating(data.id), this.preferences)],
        };
    }
}

class CollageDetail implements PageWidget {
    readonly kind = 'widget';
    readonly id = 'collage-top';

    constructor(private readonly data: ShareViewData, private readonly draft: ShareDraft,
        private readonly preferences: SharePreferences) {}

    matches(previous: PageWidget): boolean {
        return previous instanceof CollageDetail && previous.draft === this.draft && sameShareData(this.data, previous.data);
    }

    mount(slot: HTMLElement, panel: HTMLElement): () => void {
        // CSS приходит с модулем, чтобы после обрыва сети повтор загружал редактор целиком.
        const doc = slot.ownerDocument;
        if (!doc.head.querySelector('style[data-share-styles]')) {
            const style = doc.createElement('style');
            style.dataset.shareStyles = '';
            style.textContent = shareStyles;
            doc.head.append(style);
        }
        return mountCollageEditor(slot, panel, this.data, this.draft, this.preferences);
    }
}

import { exportCollectionButton } from '../features/backup/export-button';
import type { PageDetail, SidePanelView } from '../pages/page-view';
import { renderButton } from '../shared/ui/button';
import { renderDialog } from '../shared/ui/dialog';
import { renderIcon } from '../shared/ui/icon';
import { bindAnimeCardCoverHover, observeAnimeCardTitles } from '../widgets/anime-card-layout';
import { rememberResultTable, setResultSectionExpanded } from '../widgets/result/result-table';
import { startComparisonCarousels } from '../widgets/comparison/comparison-carousels';
import { ResultWidgets } from '../widgets/result/result-widgets';
import type { AppView } from './app-view';
import { ComparisonFocus } from './comparison-focus';
import { SettingsDialog } from './settings-dialog';
import { bindThemeToggle } from './theme';

/** Панель настроек перемещается при открытии, у двух остальных окон собственные контейнеры. */
function mobileDialog(key: string, title: string, closeLabel: string, bodyClass?: string): string {
    return renderDialog({
        id: `mobile-${key}-dialog`, className: 'settings-dialog',
        headingId: `mobile-${key}-heading`, headerClass: 'settings-dialog-heading',
        title, closeLabel, closeAttributes: { 'data-close-settings': 'true' },
        bodyMarkup: bodyClass ? `<div class="${bodyClass}"></div>` : '',
    });
}

/** Владеет постоянной оболочкой и обновляет только участки с изменившейся разметкой. */
export class AppRenderer {
    private readonly shell: HTMLElement;
    private readonly navigation: HTMLElement;
    private readonly content: HTMLElement;
    private readonly comparisonFocus: ComparisonFocus;
    private readonly panel: HTMLElement;
    private readonly panelHandleZone: HTMLElement;
    private readonly settingsDialog: SettingsDialog;
    private readonly statisticsDialog: SettingsDialog;
    private readonly statisticsContent: HTMLElement;
    private readonly distributionDialog: SettingsDialog;
    private readonly distributionElement: HTMLDialogElement;
    private readonly distributionContent: HTMLElement;
    private readonly footer: HTMLElement;
    private readonly saveError: HTMLElement;
    private readonly exportButton: HTMLButtonElement;
    private readonly sections = new Map<string, { markup: string; element: Element }>();
    private readonly unmount = new Map<string, () => void>();
    private previous: AppView | null = null;
    private readonly panelOffsets = new Map<AppView['screen'], number>();
    private resultPosition: { top: number; restore: (target: HTMLElement) => void } | undefined;
    private contentChangedInPlace = false;
    private navigationChangedInPlace = false;
    private animeCardTitles: ResizeObserver | null = null;
    private stopComparisonCarousels: (() => void) | null = null;
    private readonly resultWidgets = new ResultWidgets();

    /** Снимает подсветку распределения после первого нажатия. */
    readonly markDistributionOpened: () => void;

    /** Создаёт оболочку один раз, оставляя навигацию и рабочую область на прежних местах. */
    constructor(private readonly root: HTMLElement) {
        root.innerHTML = `<div class="app-shell">
      <aside class="sidebar" id="app-navigation-panel">
        <div class="sidebar-heading">
          <a class="brand" href="#" data-screen="import" aria-label="DocchiRank — начало">
            <img class="brand-mark" src="${import.meta.env.BASE_URL}docchirank.svg" width="26" height="26" alt="">DocchiRank
          </a>
          <div class="sidebar-actions">
          ${renderButton({
            label: 'Тёмная тема', variant: 'icon', className: 'theme-toggle',
            attributes: { title: 'Тёмная тема', 'data-theme-toggle': '' },
            iconPaths: '<path class="theme-moon" d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/><g class="theme-sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g>',
        })}
          ${renderButton({
            label: 'Статистика', variant: 'icon', className: 'mobile-statistics-toggle', hidden: true,
            attributes: { title: 'Статистика', 'data-action': 'open-statistics',
                'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'mobile-statistics-dialog' },
            iconPaths: '<path d="M4 4v16h16M8 16v-4m5 4V8m5 8V5"/>',
          })}
          ${renderButton({
            label: 'Распределение оценок', variant: 'icon', className: 'mobile-distribution-toggle primary', hidden: true,
            attributes: { id: 'mobile-distribution-toggle', title: 'Распределение оценок', 'data-action': 'open-rating-distribution',
                'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'mobile-distribution-dialog' },
            iconPaths: '<path d="M3 19h18M4 16c3 0 4-9 8-9s5 9 8 9"/>',
          })}
          ${renderButton({
            label: 'Настройки', variant: 'icon', className: 'mobile-settings-toggle', hidden: true,
            attributes: { title: 'Настройки', 'data-action': 'open-settings',
                'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'mobile-settings-dialog' },
            iconPaths: '<path d="M10 3h4l.6 2.5 1 .6 2.5-.7 2 3.5-1.8 1.8v1.2l1.8 1.8-2 3.5-2.5-.7-1 .6L14 20h-4l-.6-2.9-1-.6-2.5.7-2-3.5 1.8-1.8v-1.2L3.9 8.9l2-3.5 2.5.7 1-.6z"/><circle cx="12" cy="11.3" r="2.8"/>',
          })}
          </div>
        </div>
        <nav aria-label="Экраны приложения"></nav>
        <span class="sidebar-footer">© ${new Date().getFullYear()} DocchiRank.</span>
      </aside>
      <div class="workspace">
        <main id="main-content">
          <div class="screen-content"></div>
          <p id="selection-save-error" class="import-error small" role="alert" hidden></p>
          ${exportCollectionButton(true)}
        </main>
        <footer class="page-footer"></footer>
      </div>
      ${sidebarHandle('navigation', 'app-navigation-panel', 'меню')}
      ${sidebarHandle('settings', 'app-settings-panel', 'боковую панель')}
      ${mobileDialog('settings', 'Настройки', 'Закрыть настройки')}
      ${mobileDialog('statistics', 'Статистика', 'Закрыть статистику', 'statistics-dialog-body')}
      ${mobileDialog('distribution', 'Распределение оценок', 'Закрыть распределение оценок', 'rating-editor distribution-dialog-body')}
    </div>`;
        this.shell = root.querySelector('.app-shell')!;
        this.markDistributionOpened = trackFirstInteraction(this.shell, 'distribution-unseen', 'docchirank.rating-distribution-opened');
        const markCenterUsed = trackFirstInteraction(this.shell, 'rating-center-unseen', 'docchirank.rating-center-used');
        const handleCenterInteraction = (event: Event): void => {
            if (event.target instanceof Element && event.target.closest('[data-rating-center]')) markCenterUsed();
        };
        this.shell.addEventListener('click', handleCenterInteraction);
        this.shell.addEventListener('focusin', handleCenterInteraction);
        this.navigation = root.querySelector('nav')!;
        this.content = root.querySelector('.screen-content')!;
        const markFormatOpened = trackFirstInteraction(this.shell, 'collage-format-unseen', 'docchirank.share-format-opened');
        const handleFormatInteraction = (event: Event): void => {
            if (event.target instanceof Element && event.target.closest('[data-collage-format]')) markFormatOpened();
        };
        this.content.addEventListener('pointerdown', handleFormatInteraction);
        this.content.addEventListener('click', handleFormatInteraction);
        this.content.addEventListener('input', handleFormatInteraction);
        this.content.addEventListener('keydown', event => {
            if (['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(event.key)) handleFormatInteraction(event);
        });
        this.comparisonFocus = new ComparisonFocus(this.shell, this.content);
        bindAnimeCardCoverHover(this.content);
        this.footer = root.querySelector('.page-footer')!;
        this.saveError = root.querySelector('#selection-save-error')!;
        this.exportButton = root.querySelector('#export-unsaved-collection')!;
        this.panel = root.ownerDocument.createElement('aside');
        this.panel.id = 'app-settings-panel';
        this.panelHandleZone = root.querySelector('.sidebar-handle-zone--settings')!;
        this.settingsDialog = new SettingsDialog(
            root.querySelector('#mobile-settings-dialog')!, root.querySelector('[data-action="open-settings"]')!,
            this.panel, this.shell,
            () => {
                if (this.previous?.screen === 'comparison') {
                    this.comparisonFocus.update(true);
                    this.content.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
                }
            },
        );
        this.statisticsDialog = new SettingsDialog(
            root.querySelector('#mobile-statistics-dialog')!, root.querySelector('[data-action="open-statistics"]')!,
        );
        this.statisticsContent = root.querySelector('.statistics-dialog-body')!;
        this.distributionElement = root.querySelector('#mobile-distribution-dialog')!;
        this.distributionContent = this.distributionElement.querySelector('.distribution-dialog-body')!;
        this.distributionDialog = new SettingsDialog(this.distributionElement, root.querySelector('#mobile-distribution-toggle')!);
        this.distributionElement.addEventListener('close', () => {
            if (this.distributionElement.open) return;
            this.distributionContent.replaceChildren();
            this.updateResultWidgets(this.previous);
        });
        bindThemeToggle(root.querySelector('[data-theme-toggle]')!);
        this.bindSidebarHandle(root.querySelector('.sidebar-handle--navigation')!, root.querySelector('.sidebar')!, 'navigation', 'меню');
        this.bindSidebarHandle(root.querySelector('.sidebar-handle--settings')!, this.panel, 'settings', 'боковую панель');
    }

    /** Возвращает панель в сетку до отрисовки широкого экрана. */
    closeMobileDialogs(): void {
        this.settingsDialog.close();
        this.statisticsDialog.close();
        this.distributionDialog.close();
    }

    /** Помещает текущую боковую панель в модальное окно, сохраняя её элементы. */
    showSettings(): void {
        const settings = this.panel.querySelector<HTMLDetailsElement>('details.panel-settings');
        if (settings) settings.open = true;
        this.settingsDialog.show();
        if (this.previous?.screen === 'comparison') this.comparisonFocus.update(true);
    }

    /** Открывает отдельную статистику в мобильной шапке. */
    showStatistics(): void {
        this.statisticsContent.innerHTML = this.previous?.mobileStatistics ?? '';
        this.statisticsDialog.show();
    }

    /** Раскрывает оценку и переводит фокус из статистики на строку рейтинга. */
    showResultRow(workId: string): void {
        const row = this.content.querySelector<HTMLElement>(`[data-ordered-id="${CSS.escape(workId)}"]`);
        if (!row) return;
        this.statisticsDialog.close();
        const group = row.closest<HTMLElement>('[data-result-body]');
        if (group?.hidden) {
            const toggle = this.content.querySelector<HTMLButtonElement>(`[data-result-fold="${group.dataset.resultBody}"]`);
            if (toggle) setResultSectionExpanded(this.content, toggle, true);
        }
        row.tabIndex = -1;
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: 'center', inline: 'nearest' });
    }

    /** Открывает мобильный редактор отдельно от общих настроек. */
    showDistribution(): void {
        const markup = this.previous?.mobileDistribution;
        if (!markup || this.distributionElement.open) return;
        this.markDistributionOpened();
        this.distributionContent.innerHTML = markup;
        this.distributionDialog.show();
        this.updateResultWidgets(this.previous);
    }

    /** Сверяет подготовленные участки, сохраняя фокус и положение прокрутки. */
    render(view: AppView, focusHeading: boolean): void {
        const previous = this.previous;
        if (!view.panel || previous?.screen !== view.screen || focusHeading) this.settingsDialog.close();
        if (!view.mobileStatistics || previous?.screen !== view.screen || focusHeading) this.statisticsDialog.close();
        this.statisticsDialog.setTitle(view.mobileStatistics ? 'Статистика' : null);
        if (this.statisticsContent.closest('dialog')?.open && view.mobileStatistics !== previous?.mobileStatistics) {
            this.statisticsContent.innerHTML = view.mobileStatistics ?? '';
        }
        if (!view.mobileDistribution || previous?.screen !== view.screen || focusHeading) this.distributionDialog.close();
        this.distributionDialog.setTitle(view.mobileDistribution ? 'Распределение оценок' : null);
        const active = this.root.ownerDocument.activeElement;
        const focused = active instanceof HTMLElement && this.root.contains(active) ? active : null;
        const panelScroll = this.panel.scrollTop;
        const sameCollection = previous?.collectionId === view.collectionId;
        const scrolling = this.root.ownerDocument.scrollingElement;
        if (!sameCollection) {
            this.panelOffsets.clear();
            this.resultPosition = undefined;
        } else if (previous && previous.screen !== view.screen) {
            if (previous.screen === 'result' || previous.screen === 'share') this.panelOffsets.set(previous.screen, panelScroll);
            if (previous.screen === 'result') {
                this.resultPosition = { top: scrolling?.scrollTop ?? 0, restore: rememberResultTable(this.content) };
            }
        }

        if (previous?.navigation !== view.navigation || this.navigationChangedInPlace) {
            this.navigation.innerHTML = view.navigation;
        }
        const replaceContent = previous?.content !== view.content || this.contentChangedInPlace;
        const changed = view.details.filter(detail => {
            const old = previous?.details.find(item => item.id === detail.id);
            if (replaceContent || !old) return true;
            if ('markup' in detail) return !('markup' in old) || detail.markup !== old.markup;
            return !('mount' in old) || !detail.matches(old);
        });
        for (const [id, release] of this.unmount) {
            if (changed.some(detail => detail.id === id) || !view.details.some(detail => detail.id === id)) {
                release();
                this.unmount.delete(id);
            }
        }
        if (replaceContent) {
            const scenarios = sameCollection ? this.content.querySelector<HTMLElement>('[data-scenarios]') : null;
            const scenarioScrollLeft = scenarios?.scrollLeft;
            const activeScenario = scenarios?.querySelector<HTMLElement>('[data-active-scenario]')?.dataset.activeScenario;
            this.animeCardTitles?.disconnect();
            this.stopComparisonCarousels?.();
            this.content.innerHTML = view.content;
            this.restoreScenarioScroll(scenarioScrollLeft, activeScenario);
            this.animeCardTitles = observeAnimeCardTitles(this.content);
            this.stopComparisonCarousels = startComparisonCarousels(this.content, view.comparisonWorks);
        }
        this.updatePanel(view.panel);
        for (const detail of changed) this.updateDetail(detail);
        if (previous?.footer !== view.footer) this.footer.innerHTML = view.footer ?? '';
        this.comparisonFocus.update(view.screen === 'comparison');
        if (this.distributionElement.open && view.mobileDistribution !== previous?.mobileDistribution) {
            this.distributionContent.innerHTML = view.mobileDistribution ?? '';
        }
        this.updateResultWidgets(view);
        this.panel.scrollTop = previous?.screen === view.screen ? panelScroll : this.panelOffsets.get(view.screen) ?? 0;
        this.previous = view;
        this.contentChangedInPlace = false;
        this.navigationChangedInPlace = false;
        this.showSaveError(view.saveError);

        if (focusHeading) this.content.querySelector<HTMLElement>('h1')?.focus();
        else if (view.screen !== 'comparison' && focused && !this.root.contains(focused)) this.restoreFocus(focused);
        if (view.screen === 'result' && previous?.screen !== 'result' && this.resultPosition) {
            this.resultPosition.restore(this.content);
            if (scrolling) scrolling.scrollTop = this.resultPosition.top;
        }
    }

    /** Синхронизирует элементы управления в открытом окне или в боковой панели. */
    private updateResultWidgets(view: AppView | null): void {
        const editorContainer = this.distributionElement.open ? this.distributionElement : this.panel;
        this.resultWidgets.update(this.content, editorContainer, view?.ratingEditor ?? null);
    }

    /** Отмечает прямое обновление статуса или выборки перед следующим рендером. */
    contentUpdated(navigationToo = false): void {
        this.contentChangedInPlace = true;
        this.navigationChangedInPlace ||= navigationToo;
    }

    /** Обновляет сообщение об асинхронной записи без пересоздания экрана. */
    showSaveError(error: string | null): void {
        const text = error ?? '';
        if (this.saveError.textContent !== text) this.saveError.textContent = text;
        this.saveError.hidden = !error;
        this.exportButton.hidden = !error || !this.previous?.offerExport;
    }

    /** Сохраняет положение карусели или центрирует выбранный сценарий. */
    private restoreScenarioScroll(previousOffset: number | undefined, previousScenario: string | undefined): void {
        const carousel = this.content.querySelector<HTMLElement>('[data-scenarios]');
        if (!carousel || carousel.scrollWidth <= carousel.clientWidth) return;

        const active = carousel.querySelector<HTMLElement>('[data-active-scenario]');
        const scenario = active?.dataset.activeScenario;
        if (previousOffset !== undefined && scenario === previousScenario) {
            carousel.scrollLeft = previousOffset;
        } else if (active) {
            const card = active.getBoundingClientRect();
            carousel.scrollLeft += card.left - carousel.getBoundingClientRect().left + (card.width - carousel.clientWidth) / 2;
        }
    }

    /** Обновляет подробности отдельно от остальной разметки страницы. */
    private updateDetail(detail: PageDetail): void {
        const slot = this.content.querySelector<HTMLElement>(`#${detail.id}`)!;
        if ('mount' in detail) this.unmount.set(detail.id, detail.mount(slot, this.panel));
        else if (detail.replace) detail.replace(slot, detail.markup, this.panel);
        else slot.innerHTML = detail.markup;
    }

    /** Обновляет секции панели отдельно, сохраняя их порядок и прямых соседей в DOM. */
    private updatePanel(view: SidePanelView | null): void {
        this.shell.classList.toggle('has-filters', view !== null);
        this.settingsDialog.setTitle(view?.label ?? null);
        if (!view) {
            this.panelHandleZone.remove();
            this.panel.remove();
            this.panel.replaceChildren();
            this.sections.clear();
            return;
        }
        if (!this.panel.parentElement) this.shell.append(this.panelHandleZone, this.panel);
        this.panel.className = view.className;
        this.panel.setAttribute('aria-label', view.label);
        for (const [key, section] of this.sections) {
            if (!(key in view.sections)) {
                section.element.remove();
                this.sections.delete(key);
            }
        }

        let nextChild = this.panel.firstElementChild;
        for (const [key, markup] of Object.entries(view.sections)) {
            const previous = this.sections.get(key);
            let element = previous?.element;
            if (!previous || previous.markup !== markup) {
                const template = this.root.ownerDocument.createElement('template');
                template.innerHTML = markup;
                element = template.content.firstElementChild!;
                this.panel.insertBefore(element, previous?.element ?? nextChild);
                if (nextChild === previous?.element) nextChild = element;
                previous?.element.remove();
                this.sections.set(key, { markup, element });
            }
            if (element !== nextChild) this.panel.insertBefore(element!, nextChild);
            nextChild = element!.nextElementSibling;
        }
    }

    /** Сворачивает панель на широком экране, сохраняя её содержимое и позицию прокрутки. */
    private bindSidebarHandle(handle: HTMLButtonElement, panel: HTMLElement, side: 'navigation' | 'settings', name: string): void {
        let scrollTop = 0;
        handle.addEventListener('click', () => {
            const expanded = handle.getAttribute('aria-expanded') === 'true';
            if (expanded) scrollTop = panel.scrollTop;
            this.shell.classList.toggle(`${side}-collapsed`, expanded);
            handle.setAttribute('aria-expanded', String(!expanded));
            const label = `${expanded ? 'Показать' : 'Скрыть'} ${name}`;
            handle.setAttribute('aria-label', label);
            handle.title = label;
            if (!expanded) panel.scrollTop = scrollTop;
        });
    }

    /** Ищет прежний элемент управления по тем же атрибутам, если его участок заменён. */
    private restoreFocus(focused: HTMLElement): void {
        const identity = Array.from(focused.attributes).filter(({ name }) =>
            name === 'id' || name === 'name' || name === 'value' || name.startsWith('data-'));
        if (!identity.length) return;
        const replacement = Array.from(this.root.querySelectorAll<HTMLElement>(focused.localName)).find(element =>
            !element.matches(':disabled') && identity.every(({ name, value }) => element.getAttribute(name) === value));
        replacement?.focus({ preventScroll: true });
    }
}

/** Показывает подсветку до первого взаимодействия и запоминает его в браузере. */
function trackFirstInteraction(shell: HTMLElement, unseenClass: string, storageKey: string): () => void {
    let seen = false;
    try { seen = shell.ownerDocument.defaultView?.localStorage.getItem(storageKey) === '1'; }
    catch { /* Подсветка будет действовать до взаимодействия в текущей вкладке. */ }
    shell.classList.toggle(unseenClass, !seen);

    return () => {
        if (seen) return;
        seen = true;
        shell.classList.remove(unseenClass);
        try { shell.ownerDocument.defaultView?.localStorage.setItem(storageKey, '1'); }
        catch { /* В текущей вкладке подсветка уже снята. */ }
    };
}

/** Создаёт ручку сворачивания с отдельным указанием управляемой панели. */
function sidebarHandle(side: 'navigation' | 'settings', controls: string, name: string): string {
    return `<div class="sidebar-handle-zone sidebar-handle-zone--${side}">
    <button type="button" class="sidebar-handle sidebar-handle--${side}" aria-controls="${controls}"
      aria-expanded="true" aria-label="Скрыть ${name}" title="Скрыть ${name}">
      ${renderIcon('chevronRight')}
    </button>
  </div>`;
}

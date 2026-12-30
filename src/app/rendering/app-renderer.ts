import { i18n, locale } from '../../shared/i18n/i18n';
import type { Preferences } from '../../storage/preferences';
import { bindWorkCardCoverHover, observeWorkCardTitles } from '../../widgets/work-card/layout';
import { rememberResultTable, showResultRow } from '../../widgets/result/result-table';
import { ComparisonCarousels } from '../../widgets/comparison/comparison-carousels';
import { ResultWidgets } from '../../widgets/result/result-widgets';
import type { AppView } from './app-view';
import { ComparisonFocus } from './comparison-focus';
import { rememberScenarioScroll } from '../../widgets/selection/scenario-scroll';
import { appShell, bindHints, bindSidebarHandle } from './app-shell';
import { MobileDialogs } from './mobile-dialogs';
import { PageDetails } from './page-details';
import { SidePanel } from './side-panel';
import { bindThemeToggle } from '../theme';

/** Владеет постоянной оболочкой и обновляет только участки с изменившейся разметкой. */
export class AppRenderer {
    private readonly shell: HTMLElement;
    private readonly navigation: HTMLElement;
    private readonly content: HTMLElement;
    private readonly comparisonFocus: ComparisonFocus;
    private readonly panel: HTMLElement;
    private readonly footer: HTMLElement;
    private readonly saveError: HTMLElement;
    private readonly exportButton: HTMLButtonElement;
    private readonly side: SidePanel;
    private readonly dialogs: MobileDialogs;
    private readonly details = new PageDetails();
    private readonly stopHover: () => void;
    private previous: AppView | null = null;
    private readonly panelOffsets = new Map<AppView['screen'], number>();
    private resultPosition: { top: number; restore: (target: HTMLElement) => void } | undefined;
    private contentChangedInPlace = false;
    private navigationChangedInPlace = false;
    private workCardTitles: ResizeObserver | null = null;
    private readonly carousels = new ComparisonCarousels();
    private readonly resultWidgets = new ResultWidgets();

    /** Снимает подсветку распределения после первого нажатия. */
    readonly markDistributionOpened: () => void;

    constructor(private readonly root: HTMLElement, preferences: Preferences) {
        root.innerHTML = appShell();
        this.shell = root.querySelector('.app-shell')!;
        this.navigation = root.querySelector('nav')!;
        this.content = root.querySelector('.screen-content')!;
        this.markDistributionOpened = bindHints(this.shell, this.content, preferences);
        this.comparisonFocus = new ComparisonFocus(this.shell, this.content);
        this.stopHover = bindWorkCardCoverHover(this.content);
        this.footer = root.querySelector('.page-footer')!;
        this.saveError = root.querySelector('#selection-save-error')!;
        this.exportButton = root.querySelector('#export-unsaved-collection')!;
        this.side = new SidePanel(this.shell);
        this.panel = this.side.panel;
        this.dialogs = new MobileDialogs(root, this.panel, this.shell, () => {
            if (this.previous?.screen !== 'comparison') return;
            this.comparisonFocus.update(true);
            this.content.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
        }, () => {
            if (this.previous) this.updateResultWidgets(this.previous);
        });
        bindThemeToggle(root.querySelector('[data-theme-toggle]')!, preferences);
        bindSidebarHandle(this.shell, root.querySelector('.sidebar-handle--navigation')!, root.querySelector('.sidebar')!, 'navigation');
        bindSidebarHandle(this.shell, root.querySelector('.sidebar-handle--settings')!, this.panel, 'settings');
    }

    placeLanguagePicker(mobile: boolean): void {
        const picker = this.shell.querySelector<HTMLSelectElement>('[data-locale]')!;
        const focused = picker === picker.ownerDocument.activeElement;
        if (mobile) this.shell.querySelector('.sidebar-actions')!.prepend(picker);
        else this.shell.querySelector('.sidebar-footer')!.append(picker);
        if (focused) picker.focus({ preventScroll: true });
    }

    refreshLanguage(): void {
        if (this.previous?.screen === 'comparison') this.carousels.remember(this.content);
        const labels = i18n.navigation;
        this.navigation.setAttribute('aria-label', labels.applicationScreens);
        this.shell.querySelector('.brand')!.setAttribute('aria-label', labels.docchirankHome);
        const picker = this.shell.querySelector<HTMLSelectElement>('[data-locale]')!;
        picker.value = locale;
        picker.setAttribute('aria-label', i18n.common.language);
        this.exportButton.textContent = i18n.backup.downloadHistory;
        const buttons = {
            '[data-theme-toggle]': labels.darkTheme,
            '.mobile-settings-toggle': labels.settings,
            '.mobile-distribution-toggle': labels.scoreDistribution,
            '.mobile-statistics-toggle': labels.statistics,
            '#mobile-settings-dialog [data-close-settings]': labels.closeSettings,
            '#mobile-distribution-dialog [data-close-settings]': labels.closeScoreDistribution,
            '#mobile-statistics-dialog [data-close-settings]': labels.closeStatistics,
        };
        for (const [selector, label] of Object.entries(buttons)) {
            const button = this.shell.querySelector<HTMLButtonElement>(selector)!;
            button.setAttribute('aria-label', label);
            if (button.title) button.title = label;
        }
        this.side.refreshLabels();
    }

    dispose(): void {
        this.previous = null;
        this.details.dispose();
        this.dialogs.closeMobileDialogs();
        this.stopHover();
        this.carousels.stop();
        this.workCardTitles?.disconnect();
        this.resultWidgets.dispose();
        this.shell.remove();
    }

    closeMobileDialogs(): void { this.dialogs.closeMobileDialogs(); }

    showSettings(): void {
        this.dialogs.showSettings();
        if (this.previous?.screen === 'comparison') this.comparisonFocus.update(true);
    }

    showStatistics(): void {
        const markup = this.previous?.mobileStatistics?.();
        if (markup) this.dialogs.showStatistics(markup);
    }

    showResultRow(workId: string): void {
        this.dialogs.closeStatistics();
        showResultRow(this.content, workId);
    }

    showDistribution(): void {
        const markup = this.previous?.mobileDistribution?.();
        if (!markup) return;
        this.markDistributionOpened();
        this.dialogs.showDistribution(markup);
        this.updateResultWidgets(this.previous);
    }

    /** Сверяет подготовленные участки, сохраняя фокус и положение прокрутки. */
    render(view: AppView, focusHeading: boolean): void {
        const previous = this.previous;
        this.dialogs.update(view, previous?.screen !== view.screen || focusHeading);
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
        const changed = this.details.prepare(view.details, previous?.details ?? [], replaceContent);
        if (replaceContent) {
            const restoreScroll = rememberScenarioScroll(this.content, sameCollection);
            this.workCardTitles?.disconnect();
            this.carousels.stop();
            this.content.innerHTML = view.content;
            restoreScroll();
            this.workCardTitles = observeWorkCardTitles(this.content);
            if (view.screen === 'comparison') this.carousels.start(this.content, view.comparisonWorks);
        }
        this.side.update(view.panel);
        for (const detail of changed) this.details.update(detail, this.content, this.panel);
        if (previous?.footer !== view.footer) this.footer.innerHTML = view.footer ?? '';
        this.comparisonFocus.update(view.screen === 'comparison');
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
        const editorContainer = this.dialogs.editorContainer;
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

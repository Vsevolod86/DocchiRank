import { i18n } from '../../shared/i18n/i18n';
import type { AppView } from './app-view';
import { SettingsDialog } from './settings-dialog';

/** Общая панель перемещается в окно, содержимое двух остальных строится по запросу. */
export class MobileDialogs {
    private readonly settingsDialog: SettingsDialog;
    private readonly statisticsDialog: SettingsDialog;
    private readonly statisticsContent: HTMLElement;
    private readonly distributionDialog: SettingsDialog;
    private readonly distributionElement: HTMLDialogElement;
    private readonly distributionContent: HTMLElement;
    private statisticsMarkup = '';
    private distributionMarkup = '';

    constructor(root: HTMLElement, private readonly panel: HTMLElement, shell: HTMLElement,
        restoreComparison: () => void, updateWidgets: () => void) {
        this.settingsDialog = new SettingsDialog(
            root.querySelector('#mobile-settings-dialog')!, root.querySelector('[data-action="open-settings"]')!,
            panel, shell, restoreComparison,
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
            this.distributionMarkup = '';
            updateWidgets();
        });
    }

    update(view: AppView, reset: boolean): void {
        if (!view.panel || reset) this.settingsDialog.close();
        this.settingsDialog.setTitle(view.panel?.label ?? null);
        if (!view.mobileStatistics || reset) this.statisticsDialog.close();
        this.statisticsDialog.setTitle(view.mobileStatistics ? i18n.navigation.statistics : null);
        if (this.statisticsContent.closest('dialog')?.open && view.mobileStatistics) {
            this.setStatistics(view.mobileStatistics());
        }
        if (!view.mobileDistribution || reset) this.distributionDialog.close();
        this.distributionDialog.setTitle(view.mobileDistribution ? i18n.navigation.scoreDistribution : null);
        if (this.distributionElement.open && view.mobileDistribution) this.setDistribution(view.mobileDistribution());
    }

    get editorContainer(): HTMLElement {
        return this.distributionElement.open ? this.distributionElement : this.panel;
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
    }

    showStatistics(markup: string): void {
        this.setStatistics(markup);
        this.statisticsDialog.show();
    }

    closeStatistics(): void { this.statisticsDialog.close(); }

    showDistribution(markup: string): void {
        this.setDistribution(markup);
        this.distributionDialog.show();
    }

    private setStatistics(markup: string): void {
        if (markup !== this.statisticsMarkup) this.statisticsContent.innerHTML = markup;
        this.statisticsMarkup = markup;
    }

    private setDistribution(markup: string): void {
        if (markup !== this.distributionMarkup) this.distributionContent.innerHTML = markup;
        this.distributionMarkup = markup;
    }
}

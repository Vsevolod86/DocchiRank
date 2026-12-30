import { i18n } from '../../shared/i18n/i18n';
import type { SidePanelView } from '../../pages/page-view';

export class SidePanel {
    readonly panel: HTMLElement;
    private readonly panelHandleZone: HTMLElement;
    private readonly sections = new Map<string, { markup: string; element: Element }>();

    constructor(private readonly shell: HTMLElement) {
        this.panel = shell.ownerDocument.createElement('aside');
        this.panel.id = 'app-settings-panel';
        this.panelHandleZone = shell.querySelector('.sidebar-handle-zone--settings')!;
    }

    refreshLabels(): void {
        const { menu, sidePanel, hide, show } = i18n.navigation;
        const navigation = this.shell.querySelector<HTMLButtonElement>('.sidebar-handle--navigation')!;
        const settings = this.panelHandleZone.querySelector('button')!;
        for (const button of [navigation, settings]) {
            const action = button.getAttribute('aria-expanded') === 'true' ? hide : show;
            button.title = action + ' ' + (button === navigation ? menu : sidePanel);
            button.setAttribute('aria-label', button.title);
        }
    }

    /** Обновляет секции панели отдельно, сохраняя их порядок и прямых соседей в DOM. */
    update(view: SidePanelView | null): void {
        this.shell.classList.toggle('has-filters', view !== null);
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
                const template = this.shell.ownerDocument.createElement('template');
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
}

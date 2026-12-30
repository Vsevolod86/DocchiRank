const controlSelector = 'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
const comparisonControl = 'data-comparison-control';

/** Временно убирает фокус с элементов экрана, оставляя сравнение под управлением горячих клавиш. */
export class ComparisonFocus {
    private readonly tabStops = new Map<HTMLElement, string | null>();

    /** Отсекает фокус от мыши и программного вызова, сохраняя клики и открытие нативного списка. */
    constructor(private readonly shell: HTMLElement, private readonly content: HTMLElement) {
        shell.addEventListener('mousedown', event => {
            if (event.button !== 0 || !(event.target instanceof Element)) return;
            const target = event.target.closest<HTMLElement>(`[${comparisonControl}], label`);
            const control = target instanceof HTMLLabelElement ? target.control : target;
            if (!control || !this.tabStops.has(control) || control instanceof HTMLSelectElement) return;
            event.preventDefault();
            this.focusHeading();
        });
        shell.addEventListener('focusin', event => {
            const target = event.target;
            if (target instanceof HTMLElement && this.tabStops.has(target) && !(target instanceof HTMLSelectElement)) {
                this.focusHeading();
            }
        });
    }

    /** Восстанавливает исходные tabIndex на других экранах и в отдельно открытом окне настроек. */
    update(active: boolean): void {
        for (const [control, original] of this.tabStops) {
            if (active && this.shell.contains(control) && !control.closest('dialog')) continue;
            if (original === null) control.removeAttribute('tabindex');
            else control.setAttribute('tabindex', original);
            control.removeAttribute(comparisonControl);
            this.tabStops.delete(control);
        }
        if (!active) return;

        for (const control of this.shell.querySelectorAll<HTMLElement>(controlSelector)) {
            if (control.matches('[data-locale]') || control.closest('dialog') || this.tabStops.has(control)) continue;
            this.tabStops.set(control, control.getAttribute('tabindex'));
            control.tabIndex = -1;
            control.setAttribute(comparisonControl, '');
        }
        const focused = this.shell.ownerDocument.activeElement;
        // После замены пары фокус может выйти из модальной демонстрации вместе с клавиатурными событиями.
        if (focused === this.shell.ownerDocument.body && this.shell.closest('dialog[open]')) {
            this.focusHeading();
            return;
        }
        if (focused instanceof HTMLElement && this.tabStops.has(focused) && !(focused instanceof HTMLSelectElement)) {
            this.focusHeading();
        }
    }

    /** Возвращает управление сравнению без прокрутки к заголовку. */
    private focusHeading(): void {
        this.content.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }
}

/** Сохраняет локальное состояние при переводе того же экрана. */
export function rememberPage(root: HTMLElement): () => void {
    const doc = root.ownerDocument;
    const scrolling = doc.scrollingElement;
    const top = scrolling?.scrollTop ?? 0;
    const left = scrolling?.scrollLeft ?? 0;
    const focused = doc.activeElement;
    const picker = root.querySelector<HTMLDialogElement>('.collage-picker[open]');
    const search = picker?.querySelector<HTMLInputElement>('input[type=search]')?.value;
    const category = root.querySelector<HTMLButtonElement>('.collage-tag-list button[aria-pressed=true]');
    const deferred = root.querySelector<HTMLDialogElement>('#rating-reevaluation')?.open === false;
    const actions: (() => void)[] = [];

    function remember(element: HTMLElement, restore: (replacement: HTMLElement) => void): void {
        const path: number[] = [];
        for (let node = element; node !== root; node = node.parentElement!) {
            path.unshift(Array.prototype.indexOf.call(node.parentElement!.children, node));
        }
        actions.push(() => {
            let node: Element | undefined = root;
            for (const index of path) node = node?.children[index];
            if (element.id) node = doc.getElementById(element.id) ?? node;
            if (node instanceof HTMLElement && node.localName === element.localName) restore(node);
        });
    }

    for (const element of root.querySelectorAll<HTMLElement>('input, textarea, select, details, button, summary, a, [tabindex], [role=region], aside, dialog, .screen-content, .settings-dialog-body, .comparison-history-list, .collage-stage, .collage-picker-options')) {
        if (element === focused) remember(element, node => node.focus({ preventScroll: true }));
        if (element instanceof HTMLDetailsElement) {
            const open = element.open;
            remember(element, node => { (node as HTMLDetailsElement).open = open; });
        }
        if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
            if (element instanceof HTMLInputElement && element.files?.length) {
                const files = element.files;
                remember(element, node => { if (node instanceof HTMLInputElement && node.type === 'file') node.files = files; });
            }
            const { value, selectionStart, selectionEnd, selectionDirection } = element;
            if (selectionStart !== null && selectionEnd !== null) {
                remember(element, node => {
                    const field = node as HTMLInputElement | HTMLTextAreaElement;
                    if (field.name !== element.name) return;
                    if (field.name !== 'collage-heading' || element.dataset.edited) field.value = value;
                    field.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? 'none');
                });
            }
        }
        const { scrollLeft, scrollTop } = element;
        if (scrollLeft || scrollTop) remember(element, node => {
            node.scrollTop = scrollTop;
            node.scrollLeft = scrollLeft;
        });
    }
    return () => {
        if (deferred) root.querySelector<HTMLDialogElement>('#rating-reevaluation[open]')?.close();
        if (category && !category.isConnected) {
            // При переводе кнопки меняют порядок, но идентификаторы категорий остаются прежними.
            Array.from(root.querySelectorAll<HTMLButtonElement>('.collage-tag-list button'))
                .find(button => button.value === category.value)?.click();
        }
        if (picker && !picker.isConnected) {
            root.querySelectorAll<HTMLButtonElement>('.collage-work button')[Number(picker.dataset.cellIndex)]?.click();
            if (search !== undefined) {
                root.querySelector<HTMLButtonElement>('.collage-picker-more')?.click();
                const input = root.querySelector<HTMLInputElement>('.collage-picker input[type=search]');
                if (input) {
                    input.value = search;
                    input.dispatchEvent(new Event('input'));
                }
            }
        }
        for (const restore of actions) restore();
        if (scrolling) {
            scrolling.scrollTop = top;
            scrolling.scrollLeft = left;
        }
    };
}

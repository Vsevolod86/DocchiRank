import type { PageDetail } from '../../pages/page-view';

/** Сначала освобождает изменённые участки, затем подключает их к уже обновлённым контейнерам. */
export class PageDetails {
    private readonly unmount = new Map<string, () => void>();

    prepare(next: PageDetail[], previous: PageDetail[], replaceContent: boolean): PageDetail[] {
        const changed = next.filter(detail => {
            const old = previous.find(item => item.id === detail.id);
            if (replaceContent || !old) return true;
            if (detail.kind === 'html') return old.kind !== 'html' || detail.markup !== old.markup;
            return old.kind !== 'widget' || !detail.matches(old);
        });
        for (const [id, release] of this.unmount) {
            if (changed.some(detail => detail.id === id) || !next.some(detail => detail.id === id)) {
                release();
                this.unmount.delete(id);
            }
        }
        return changed;
    }

    update(detail: PageDetail, content: HTMLElement, panel: HTMLElement): void {
        const slot = content.querySelector<HTMLElement>(`#${detail.id}`)!;
        if (detail.kind === 'widget') this.unmount.set(detail.id, detail.mount(slot, panel));
        else if (detail.replace) detail.replace(slot, detail.markup, panel);
        else slot.innerHTML = detail.markup;
    }

    dispose(): void {
        for (const release of this.unmount.values()) release();
        this.unmount.clear();
    }
}

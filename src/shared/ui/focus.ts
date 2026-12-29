/** Нативные списки могут сохранять :focus-visible после выбора мышью и перерисовки. */
export function bindFocusVisibility(document: Document): void {
    const root = document.documentElement;
    document.addEventListener('pointerdown', () => {
        root.toggleAttribute('data-pointer-focus', true);
    }, true);
    document.addEventListener('keydown', event => {
        if (event.key === 'Tab' || event.key.startsWith('Arrow') || event.key === 'Enter' || event.key === 'Escape') {
            root.removeAttribute('data-pointer-focus');
        }
    }, true);
}

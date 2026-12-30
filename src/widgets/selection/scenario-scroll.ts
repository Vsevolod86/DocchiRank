/** При смене сценария центрирует карточку, при обновлении набора сохраняет прокрутку. */
export function rememberScenarioScroll(content: HTMLElement, sameCollection: boolean): () => void {
    const scenarios = sameCollection ? content.querySelector<HTMLElement>('[data-scenarios]') : null;
    const previousOffset = scenarios?.scrollLeft;
    const previousScenario = scenarios?.querySelector<HTMLElement>('[data-active-scenario]')?.dataset.activeScenario;
    return () => {
        const carousel = content.querySelector<HTMLElement>('[data-scenarios]');
        if (!carousel || carousel.scrollWidth <= carousel.clientWidth) return;

        const active = carousel.querySelector<HTMLElement>('[data-active-scenario]');
        const scenario = active?.dataset.activeScenario;
        if (previousOffset !== undefined && scenario === previousScenario) {
            carousel.scrollLeft = previousOffset;
        } else if (active) {
            const card = active.getBoundingClientRect();
            carousel.scrollLeft += card.left - carousel.getBoundingClientRect().left + (card.width - carousel.clientWidth) / 2;
        }
    };
}

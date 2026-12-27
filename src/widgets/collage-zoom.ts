const MAX_ZOOM = 2;

/** Масштабирует предпросмотр вокруг указателя или центра окна, сохраняя разрешение PNG. */
export function bindZoom(slot: HTMLElement): void {
    const stage = slot.querySelector<HTMLElement>('.collage-stage')!;
    const preview = slot.querySelector<HTMLElement>('.collage-preview')!;
    const smaller = slot.querySelector<HTMLButtonElement>('[data-zoom="out"]')!;
    const larger = slot.querySelector<HTMLButtonElement>('[data-zoom="in"]')!;
    const reset = slot.querySelector<HTMLButtonElement>('.collage-zoom .text-button')!;
    let zoom = Number(slot.style.getPropertyValue('--zoom')) || 1;
    smaller.onclick = () => apply(zoom - .25);
    larger.onclick = () => apply(zoom + .25);
    reset.onclick = () => apply(1);
    stage.addEventListener('wheel', event => {
        if (event.ctrlKey || event.metaKey || !event.deltaY) return;
        event.preventDefault();
        const rect = stage.getBoundingClientRect();
        apply(zoom - Math.sign(event.deltaY) * .25, event.clientX - rect.left, event.clientY - rect.top);
    }, { passive: false });
    bindPan(stage);
    apply(zoom);

    /** Сохраняет положение выбранной точки при изменении размеров коллажа. */
    function apply(next: number, x = stage.clientWidth / 2, y = stage.clientHeight / 2): void {
        const u = (stage.scrollLeft + x - preview.offsetLeft) / preview.offsetWidth;
        const v = (stage.scrollTop + y - preview.offsetTop) / preview.offsetHeight;
        zoom = Math.max(.5, Math.min(MAX_ZOOM, next));
        slot.style.setProperty('--zoom', String(zoom));
        reset.textContent = `${zoom * 100}%`;
        smaller.disabled = zoom <= .5;
        larger.disabled = zoom >= MAX_ZOOM;
        stage.scrollLeft = preview.offsetLeft + preview.offsetWidth * u - x;
        stage.scrollTop = preview.offsetTop + preview.offsetHeight * v - y;
        stage.classList.toggle('can-pan', zoom > 1);
    }
}

/** Перемещает увеличенный коллаж мышью, оставляя сенсорную прокрутку браузеру. */
function bindPan(stage: HTMLElement): void {
    stage.onpointerdown = event => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || !stage.classList.contains('can-pan')) return;
        const left = stage.scrollLeft + event.clientX;
        const top = stage.scrollTop + event.clientY;
        stage.setPointerCapture(event.pointerId);
        stage.classList.add('is-panning');
        stage.onpointermove = move => {
            if (move.pointerId !== event.pointerId) return;
            stage.scrollLeft = left - move.clientX;
            stage.scrollTop = top - move.clientY;
        };
    };
    stage.onlostpointercapture = () => {
        stage.classList.remove('is-panning');
        stage.onpointermove = null;
    };
}

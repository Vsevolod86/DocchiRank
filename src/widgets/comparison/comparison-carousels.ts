import type { Work } from '../../entities/work/model';
import { commonTags } from './comparison-view';
import { COMPARISON_SWIPE, INTERFACE_TIMING } from '../../config/interface';

/** Запоминает начало касания и отличие перетаскивания от нажатия. */
interface GroupTouch {
    id: number;
    x: number;
    y: number;
    canSwipe: boolean;
    dragged: boolean;
}

interface CarouselPosition {
    index: number;
    paused: boolean;
}

/** Владеет подписками и таймерами текущей пары. */
export class ComparisonCarousels {
    private release: (() => void) | null = null;

    private positions: CarouselPosition[] = [];

    /** Перевод той же пары сохраняет ручную прокрутку и паузу с обеих сторон. */
    remember(container: HTMLElement): void {
        this.positions = [...container.querySelectorAll('[data-comparison-carousel]')].map(card => ({
            index: Number(card.querySelector('[data-carousel-position]')!.textContent) - 1,
            paused: !!card.querySelector('[data-carousel-pause][aria-pressed="true"]'),
        }));
    }

    start(container: HTMLElement, works: Work[]): void {
        this.stop();
        this.release = startComparisonCarousels(container, works, this.positions);
        this.positions = [];
    }

    stop(): void {
        this.release?.();
        this.release = null;
    }
}

/** Подключает управление карточками группы до смены текущей пары. */
function startComparisonCarousels(container: HTMLElement, works: Work[], positions: CarouselPosition[]): (() => void) | null {
    const cards = container.querySelectorAll<HTMLElement>('[data-comparison-carousel]');
    if (!cards.length) return null;

    const events = new AbortController();
    const tags = container.querySelector<HTMLElement>('[data-comparison-tags]');
    cards.forEach((card, i) => bindCarousel(card, events.signal, refreshTags, positions[i]));

    /** Учитывает видимый слайд каждой стороны, включая ручной просмотр. */
    function refreshTags(): void {
        if (!tags) return;
        const ids = ['left', 'right'].map(side => {
            const card = container.querySelector<HTMLElement>(`[data-comparison-${side}]`)!;
            const visible = card.querySelector<HTMLElement>('[data-carousel-slide]:not([hidden]) [data-carousel-work]');
            return visible?.dataset.carouselWork ?? card.getAttribute(`data-comparison-${side}`);
        });
        tags.innerHTML = commonTags(works.filter(work => ids.includes(work.id)));
    }

    return () => events.abort();
}

/** Синхронизирует превью мышью, свайпы и автоперелистывание группы. */
function bindCarousel(card: HTMLElement, signal: AbortSignal, refreshTags: () => void, saved?: CarouselPosition): void {
    const slides = card.querySelectorAll<HTMLElement>('[data-carousel-slide]');
    const position = card.querySelector<HTMLElement>('[data-carousel-position]')!;
    const pause = card.querySelector<HTMLButtonElement>('[data-carousel-pause]');
    let index = Array.from(slides).findIndex(slide => !slide.hidden);
    let mouseOver = false;
    let touch: GroupTouch | undefined;
    let suppressClick = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    if (saved?.paused) pause?.setAttribute('aria-pressed', 'true');
    if (saved && saved.index !== index) show(saved.index);
    else prepareCovers();
    restartTimer();

    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
    pause?.addEventListener('click', () => {
        pause.setAttribute('aria-pressed', String(pause.getAttribute('aria-pressed') !== 'true'));
        restartTimer();
    }, { signal });

    card.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'mouse') return;
        mouseOver = true;
        restartTimer();
        preview(event);
    }, { signal });
    card.addEventListener('pointerleave', event => {
        if (event.pointerType !== 'mouse') return;
        mouseOver = false;
        restartTimer();
    }, { signal });
    card.addEventListener('pointermove', movePointer, { signal });
    card.addEventListener('pointerdown', startTouch, { signal });
    card.addEventListener('pointerup', finishTouch, { signal });
    card.addEventListener('pointercancel', finishTouch, { signal });
    card.addEventListener('click', event => {
        if (!suppressClick || event.detail === 0) return;
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
    }, { signal, capture: true });

    /** Запускает таймер только для активной карусели вне ручного просмотра. */
    function restartTimer(): void {
        clearInterval(timer);
        timer = !mouseOver && !touch && pause?.getAttribute('aria-pressed') === 'false'
            ? setInterval(advance, INTERFACE_TIMING.groupCarouselMs) : undefined;
    }

    /** Переключает слайд во вкладке на переднем плане, сохраняя фокус на текущей карточке. */
    function advance(): void {
        if (!card.isConnected) {
            clearInterval(timer);
            return;
        }
        const document = card.ownerDocument;
        if (!document.hidden && !slides[index]!.contains(document.activeElement)) show(index + 1);
    }

    /** Начинает распознавание основного касания и сохраняет, откуда начался жест. */
    function startTouch(event: PointerEvent): void {
        suppressClick = false;
        if (event.pointerType !== 'touch' || !event.isPrimary) return;
        touch = {
            id: event.pointerId, x: event.clientX, y: event.clientY,
            canSwipe: !overFooter(event.clientY), dragged: false,
        };
        restartTimer();
    }

    /** Отслеживает перетаскивание пальцем или передаёт движение мыши в превью. */
    function movePointer(event: PointerEvent): void {
        if (touch?.id === event.pointerId) {
            touch.dragged ||= Math.max(Math.abs(event.clientX - touch.x), Math.abs(event.clientY - touch.y)) >= COMPARISON_SWIPE.tapSlopPx;
            return;
        }
        preview(event);
    }

    /** Листает на один тайтл после горизонтального свайпа и подавляет клик после перетаскивания. */
    function finishTouch(event: PointerEvent): void {
        const start = touch;
        if (start?.id !== event.pointerId) return;
        touch = undefined;
        if (event.type === 'pointerup') {
            const horizontal = event.clientX - start.x;
            const vertical = event.clientY - start.y;
            const movement = Math.max(Math.abs(horizontal), Math.abs(vertical));
            suppressClick = start.dragged || movement >= COMPARISON_SWIPE.tapSlopPx;
            if (start.canSwipe && Math.abs(horizontal) >= COMPARISON_SWIPE.minDistancePx && Math.abs(horizontal) > Math.abs(vertical)) {
                show(index + (horizontal < 0 ? 1 : -1));
            }
        }
        restartTimer();
    }

    /** Выбирает слайд по горизонтальной зоне, сохраняя тайтл в полосе оценок и ссылки. */
    function preview(event: PointerEvent): void {
        if (event.pointerType !== 'mouse' || event.buttons !== 0 || overFooter(event.clientY)) return;
        const { left, width } = card.getBoundingClientRect();
        if (width <= 0) return;
        const zone = Math.floor((event.clientX - left) * slides.length / width);
        show(Math.max(0, Math.min(zone, slides.length - 1)));
    }

    /** Отмеряет нижнюю полосу по верхней границе оценок с учётом переноса строк. */
    function overFooter(y: number): boolean {
        const footer = slides[index]!.querySelector('.card-meta')!;
        return y >= footer.getBoundingClientRect().top;
    }

    /** Циклически меняет видимый слайд и обновляет счётчик. */
    function show(target: number): void {
        const next = (target + slides.length) % slides.length;
        if (next === index) return;
        slides[index]!.hidden = true;
        index = next;
        slides[index]!.hidden = false;
        position.textContent = String(index + 1);
        refreshTags();
        prepareCovers();
    }

    /** Начинает загрузку текущей и следующей обложек, пока остальные ещё скрыты. */
    function prepareCovers(): void {
        for (const slide of [slides[index], slides[(index + 1) % slides.length]]) {
            const image = slide?.querySelector('img');
            if (image?.loading === 'lazy') image.loading = 'eager';
        }
    }
}

import { RESULT_RATING_DRAG } from '../../config/interface';
import { setResultSectionExpanded } from './result-table';

interface DropGap { row: HTMLTableRowElement; position: number; after: boolean }

interface Drag {
  grip: HTMLButtonElement;
  table: HTMLTableElement;
  wrap: HTMLElement;
  pointerId: number;
  score: number;
  touch: boolean;
  origin: { x: number; y: number };
  point: { x: number; y: number };
  hold: number | undefined;
  active?: ActiveDrag;
}

interface ActiveDrag {
  scroll: Element;
  gaps: DropGap[];
  preview: HTMLElement;
  line: HTMLElement;
  destination: DropGap | undefined;
  frame: number;
}

/** Управляет переносом границ мышью, удержанием и клавиатурой, не меняя строки тайтлов. */
export function bindResultRatingControls(root: HTMLElement, onMove: (score: number, position: number) => void, signal: AbortSignal): void {
  const document = root.ownerDocument;
  const window = document.defaultView;
  if (!window) return;
  let drag: Drag | undefined;
  signal.addEventListener('abort', () => finish(), { once: true });

  /** Запускает удержание на сенсорном экране и ждёт движения мыши на ПК. */
  root.addEventListener('pointerdown', event => {
    const grip = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-rating-divider]') : null;
    if (!grip || drag || event.button !== 0 || !event.isPrimary) return;
    if (event.isTrusted) grip.setPointerCapture(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    const next: Drag = {
      grip, table: grip.closest<HTMLTableElement>('table')!, wrap: grip.closest<HTMLElement>('[data-result-scroll]')!,
      pointerId: event.pointerId, score: Number(grip.dataset.ratingDivider), touch: event.pointerType !== 'mouse',
      origin: point, point, hold: undefined,
    };
    drag = next;
    if (next.touch) next.hold = window.setTimeout(() => start(next), RESULT_RATING_DRAG.holdMs);
  }, { signal });

  root.addEventListener('pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.point = { x: event.clientX, y: event.clientY };
    if (drag.active) paint(drag);
    else if (Math.hypot(drag.point.x - drag.origin.x, drag.point.y - drag.origin.y) >= RESULT_RATING_DRAG.moveSlopPx) {
      if (drag.touch) finish();
      else start(drag);
    }
  }, { signal });

  root.addEventListener('pointerup', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.point = { x: event.clientX, y: event.clientY };
    if (drag.active) paint(drag);
    finish(drag.active?.destination);
  }, { signal });

  for (const type of ['pointercancel', 'lostpointercapture'] as const) {
    root.addEventListener(type, event => {
      if (drag?.pointerId === event.pointerId) finish();
    }, { signal });
  }

  root.addEventListener('contextmenu', event => {
    if (event.target instanceof Element && event.target.closest('[data-rating-divider]')) event.preventDefault();
  }, { signal });

  root.addEventListener('click', event => {
    const toggle = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-result-fold]') : null;
    if (!toggle || drag) return;
    setResultSectionExpanded(toggle.closest('table')!, toggle, toggle.getAttribute('aria-expanded') === 'false');
  }, { signal });

  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      finish();
      return;
    }
    const grip = event.target instanceof HTMLElement && event.target.matches('[data-rating-divider]') ? event.target : null;
    if (!grip || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || drag
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    event.preventDefault();
    const position = Number(grip.dataset.ratingPosition);
    const positions = ratingGaps(grip.closest('table')!).map(gap => gap.position);
    const index = positions.indexOf(position);
    if (index < 0) return;
    const destination = positions[index + (event.key === 'ArrowUp' ? -1 : 1)];
    if (destination !== undefined) onMove(Number(grip.dataset.ratingDivider), destination);
  }, { signal });

  /** Показывает скрытые строки на время жеста и удерживает ручку на месте при раскрытии. */
  function start(next: Drag): void {
    if (drag !== next) return;
    if (!next.grip.isConnected) { finish(); return; }
    const oldTop = next.grip.getBoundingClientRect().top;
    next.table.classList.add('is-rating-dragging');
    next.grip.closest('tr')?.classList.add('is-drag-source');
    const scroll = verticalScroller(next.wrap);
    scroll.scrollTop += next.grip.getBoundingClientRect().top - oldTop;

    const preview = document.createElement('span');
    preview.className = 'result-rating-drag-preview';
    preview.textContent = `${next.score} / 10`;
    const line = document.createElement('span');
    line.className = 'result-rating-drop-line';
    for (const element of [line, preview]) element.setAttribute('aria-hidden', 'true');
    next.wrap.after(line, preview);
    next.active = { scroll, gaps: ratingGaps(next.table), preview, line, destination: undefined, frame: 0 };
    paint(next);
    next.active.frame = window!.requestAnimationFrame(() => scrollFrame(next));
  }

  /** Убирает предпросмотр и применяет только выбранную позицию после отпускания. */
  function finish(destination?: DropGap): void {
    if (!drag) return;
    const previous = drag;
    drag = undefined;
    window!.clearTimeout(previous.hold);
    if (previous.grip.hasPointerCapture?.(previous.pointerId)) previous.grip.releasePointerCapture(previous.pointerId);
    const active = previous.active;
    if (!active) return;

    window!.cancelAnimationFrame(active.frame);
    previous.table.classList.remove('is-rating-dragging');
    previous.grip.closest('tr')?.classList.remove('is-drag-source');
    active.preview.remove();
    active.line.remove();
    if (destination && previous.grip.isConnected) onMove(previous.score, destination.position);
  }

  /** Привязывает линию к ближайшему допустимому промежутку между группами. */
  function paint(current: Drag): void {
    const active = current.active!;
    const { x, y } = current.point;
    const wrap = current.wrap.getBoundingClientRect();
    const table = current.table.getBoundingClientRect();
    active.preview.style.left = `${Math.max(0, Math.min(x + 12, window!.innerWidth - active.preview.offsetWidth - 8))}px`;
    active.preview.style.top = `${Math.max(0, y - active.preview.offsetHeight - 8)}px`;
    active.destination = x >= wrap.left && x <= wrap.right && y >= Math.max(0, table.top) && y <= Math.min(window!.innerHeight, table.bottom)
      ? closestGap(active.gaps, y) : undefined;
    active.line.hidden = !active.destination;
    if (!active.destination) return;

    active.line.style.left = `${wrap.left}px`;
    active.line.style.width = `${wrap.width}px`;
    active.line.style.top = `${gapTop(active.destination) - 1}px`;
  }

  /** Продолжает прокрутку у края области, даже когда указатель стоит на месте. */
  function scrollFrame(current: Drag): void {
    if (current !== drag) return;
    if (!current.grip.isConnected) { finish(); return; }
    const { scroll } = current.active!;
    const { x, y } = current.point;
    const wrap = current.wrap.getBoundingClientRect();
    if (x >= wrap.left && x <= wrap.right) {
      const page = scroll === document.scrollingElement || scroll === document.documentElement;
      const bounds = page ? { top: 0, bottom: window!.innerHeight } : scroll.getBoundingClientRect();
      const { scrollEdgePx, maxScrollPxPerFrame } = RESULT_RATING_DRAG;
      const top = Math.max(0, bounds.top + scrollEdgePx - y);
      const bottom = Math.max(0, y - (bounds.bottom - scrollEdgePx));
      const speed = Math.max(-1, Math.min(1, (bottom - top) / scrollEdgePx));
      if (speed) {
        scroll.scrollTop += speed * maxScrollPxPerFrame;
        paint(current);
      }
    }
    current.active!.frame = window!.requestAnimationFrame(() => scrollFrame(current));
  }
}

/** Возвращает допустимые промежутки перед группами и после последнего тайтла. */
function ratingGaps(table: ParentNode): DropGap[] {
  const groups = Array.from(table.querySelectorAll<HTMLTableSectionElement>('.result-rank-group'));
  const gaps = groups.map(group => ({ row: group.firstElementChild as HTMLTableRowElement, position: Number(group.dataset.ratingPosition), after: false }));
  const last = groups.at(-1);
  if (last) gaps.push({
    row: last.lastElementChild as HTMLTableRowElement,
    position: Number(last.dataset.ratingPosition) + last.childElementCount,
    after: true,
  });
  return gaps;
}

/** Находит ближайшую видимую позицию двоичным поиском по координатам строк. */
function closestGap(gaps: DropGap[], y: number): DropGap | undefined {
  let lower = 0, upper = gaps.length;
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    if (gapTop(gaps[middle]!) < y) lower = middle + 1;
    else upper = middle;
  }
  const before = gaps[lower - 1];
  const after = gaps[lower];
  return before && after ? y - gapTop(before) <= gapTop(after) - y ? before : after : before ?? after;
}

/** Измеряет край строки, которому соответствует место вставки. */
function gapTop({ row, after }: DropGap): number {
  const bounds = row.getBoundingClientRect();
  return after ? bounds.bottom : bounds.top;
}

/** Находит вертикальную область прокрутки, пропуская обёртку горизонтальной таблицы. */
function verticalScroller(element: HTMLElement): Element {
  const document = element.ownerDocument;
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    if (parent.scrollHeight > parent.clientHeight && /^(auto|scroll)$/.test(document.defaultView!.getComputedStyle(parent).overflowY)) return parent;
  }
  return document.scrollingElement ?? document.documentElement;
}

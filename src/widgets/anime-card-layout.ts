const hoverCardSelector = '.large .comparison-carousel, .large .anime-choice:not([data-carousel-work])';

/** Отделяет наведение на обложку от наведения на подпись, включая прокрутку под курсором. */
export function bindAnimeCardCoverHover(container: HTMLElement): () => void {
  const document = container.ownerDocument;
  const view = document.defaultView;
  let hover: { card: HTMLElement; x: number; y: number } | undefined;

  container.addEventListener('pointerenter', trackPointer, true);
  container.addEventListener('pointermove', trackPointer);
  container.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && event.target === hover?.card) clearHover();
  }, true);

  return clearHover;

  /** Запоминает положение мыши внутри текущей карточки. */
  function trackPointer(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || !(event.target instanceof Element)) return;
    const card = event.target.closest<HTMLElement>(hoverCardSelector);
    if (!card || (event.type === 'pointerenter' && event.target !== card)) return;
    if (hover?.card !== card) {
      clearHover();
      view?.addEventListener('scroll', refreshHover, true);
    }
    hover = { card, x: event.clientX, y: event.clientY };
    updateCoverHover(card, hover.y);
  }

  /** Пересчитывает границу подписи при прокрутке, пока курсор остаётся над карточкой. */
  function refreshHover(): void {
    if (!hover) return;
    const { card, x, y } = hover;
    if (!card.contains(document.elementFromPoint(x, y))) clearHover();
    else updateCoverHover(card, y);
  }

  /** Снимает текущее наведение и отключает наблюдение за прокруткой. */
  function clearHover(): void {
    hover?.card.classList.remove('is-cover-hovered');
    hover = undefined;
    view?.removeEventListener('scroll', refreshHover, true);
  }
}

/** Сверяет координату мыши с верхней границей подписи видимой карточки. */
function updateCoverHover(card: HTMLElement, y: number): void {
  const slide = card.querySelector('[data-carousel-slide]:not([hidden])') ?? card;
  const description = slide.querySelector('.choice-description');
  if (description) card.classList.toggle('is-cover-hovered', y < description.getBoundingClientRect().top);
}

/** Подстраивает названия под место, оставшееся над оценками и другими данными карточки. */
export function observeAnimeCardTitles(container: ParentNode): ResizeObserver | null {
  const titles = container.querySelectorAll<HTMLElement>('.choice-titles:has(h2)');
  if (!titles.length || typeof ResizeObserver === 'undefined') return null;

  const observer = new ResizeObserver(entries => {
    const measured = entries.map(({ target, contentRect }) => {
      const heading = target.querySelector('h2')!;
      const lineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight);
      return { target, singleLine: contentRect.height + 0.5 < 2 * lineHeight };
    });
    for (const { target, singleLine } of measured) target.classList.toggle('is-single-line', singleLine);

    const originals = measured.flatMap(({ target }) => {
      const original = target.querySelector<HTMLElement>('.original-title');
      if (!original) return [];
      const clipped = original.scrollWidth > original.clientWidth
        || original.scrollHeight > original.clientHeight
        || original.getBoundingClientRect().bottom > target.getBoundingClientRect().bottom + 0.5;
      return [{ original, clipped }];
    });
    for (const { original, clipped } of originals) original.classList.toggle('is-clipped', clipped);
  });
  titles.forEach(title => observer.observe(title));
  return observer;
}

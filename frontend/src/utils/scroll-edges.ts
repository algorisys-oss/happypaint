/**
 * Which edges of a sideways-scrolling row hide content (v0.258.2). The options
 * row scrolls when a tool's controls overflow it, and its scrollbar is hidden,
 * so on a tablet nothing showed that a swipe reached more. The row fades at an
 * edge that hides content (`data-more-start` / `data-more-end`, global.css).
 */
export interface ScrollBox {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}

/** 1 px of slack: a zoomed page leaves sub-pixel scroll remainders. */
const SLACK = 1;

export function scrollEdges(el: ScrollBox): { start: boolean; end: boolean } {
  const left = Math.abs(el.scrollLeft); // RTL reports a negative scrollLeft
  const hidden = el.scrollWidth - el.clientWidth;
  return { start: left > SLACK, end: hidden - left > SLACK };
}

/** Keep `data-more-start` / `data-more-end` on `el` current. Returns a stop function. */
export function watchScrollEdges(el: HTMLElement): () => void {
  const update = () => {
    const e = scrollEdges(el);
    el.toggleAttribute('data-more-start', e.start);
    el.toggleAttribute('data-more-end', e.end);
  };
  update();
  el.addEventListener('scroll', update, { passive: true });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
  ro?.observe(el);
  // A tool change swaps the row's controls without resizing the row itself.
  const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(update) : null;
  mo?.observe(el, { childList: true, subtree: true });
  return () => {
    el.removeEventListener('scroll', update);
    ro?.disconnect();
    mo?.disconnect();
  };
}

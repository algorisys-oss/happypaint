/**
 * Pen drag-to-scroll for panels and lists (artist feedback round 30).
 *
 * On a desktop browser a pen is a mouse: dragging it over a panel selects
 * text or does nothing, so a pen-only artist scrolls by dragging the thin
 * native scrollbar. On Windows that thumb snaps back to where the drag began
 * as soon as the pen strays a few scrollbar-widths sideways, which a hand
 * holding a pen does constantly.
 *
 * So a pen press that travels mostly vertically scrolls the box under it,
 * the way a finger does: the content follows the pen, sideways drift is
 * ignored once it has started, and lifting doesn't count as a tap. It goes
 * exactly where a finger would pan: the walk up to the scroller stops at any
 * element whose `touch-action` forbids vertical panning (sliders, drag
 * handles, the canvas), and form fields keep the pen. Platforms whose stylus
 * already pans natively (iPadOS Pencil, Android) are left alone.
 */

/** Movement (px) before a press decides between scrolling and letting go. */
export const PEN_SCROLL_SLOP = 8;

/** Does this computed `touch-action` let a finger pan vertically? */
export function allowsVerticalPan(touchAction: string): boolean {
  const v = touchAction.trim();
  if (v === '' || v === 'auto' || v === 'manipulation') return true;
  return /\bpan-(y|up|down)\b/.test(v);
}

/** Wait until the pen has moved `slop`, then scroll if the move is mostly vertical. */
export function penScrollIntent(dx: number, dy: number, slop = PEN_SCROLL_SLOP): 'wait' | 'scroll' | 'abandon' {
  if (Math.hypot(dx, dy) < slop) return 'wait';
  return Math.abs(dy) >= Math.abs(dx) ? 'scroll' : 'abandon';
}

/** iPadOS and Android styluses scroll content natively, so ours would double it. */
export function stylusPansNatively(ua: string, platform: string, maxTouchPoints: number): boolean {
  if (/Android|iPhone|iPad|iPod/.test(ua)) return true;
  return platform === 'MacIntel' && maxTouchPoints > 1; // iPadOS reports a Mac
}

const KEEPS_PEN = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], canvas';

/** The box a pen press at `target` should scroll, or null. */
function scrollerFor(target: Element): HTMLElement | null {
  if (target.closest(KEEPS_PEN)) return null;
  for (let el: Element | null = target; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (!allowsVerticalPan(cs.touchAction)) return null;
    if (el instanceof HTMLElement && /auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) {
      return el;
    }
  }
  return null;
}

let installed = false;
let active = false;
let cancel: (() => void) | null = null;

/**
 * True when a pen press over a list scrolls it. Pen-aware handlers then treat
 * the pen like a finger: a move is a scroll, a long-press starts their drag
 * (brush tiles).
 */
export function penScrolls(): boolean {
  return active;
}

/** Another gesture claimed the pen (a long-press drag began): stop tracking it. */
export function cancelPenScroll(): void {
  cancel?.();
}

export function installPenScroll(doc: Document = document): void {
  if (installed) return;
  installed = true;
  if (stylusPansNatively(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)) return;
  active = true;

  let drag: { id: number; sc: HTMLElement; x0: number; y0: number; top0: number; engaged: boolean } | null = null;

  const end = (): void => {
    drag = null;
    doc.documentElement.classList.remove('pen-scrolling');
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', end, true);
  };
  cancel = () => {
    if (drag && !drag.engaged) end();
  };

  const onMove = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (!drag.engaged) {
      const intent = penScrollIntent(dx, dy);
      if (intent === 'wait') return;
      if (intent === 'abandon') return end();
      drag.engaged = true;
      // Keep every move ours however far the pen strays, and stop the press
      // from turning into a text selection.
      try {
        drag.sc.setPointerCapture(e.pointerId);
      } catch {
        // pointer already gone — the scroll still works while it moves over us
      }
      doc.getSelection()?.removeAllRanges();
      doc.documentElement.classList.add('pen-scrolling');
    }
    e.preventDefault();
    drag.sc.scrollTop = drag.top0 - dy; // content follows the pen
  };

  const onUp = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.engaged) {
      // The lift ends a scroll, not a tap on whatever is under the pen.
      const swallow = (c: Event) => {
        c.preventDefault();
        c.stopPropagation();
      };
      doc.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => doc.removeEventListener('click', swallow, true), 0);
    }
    end();
  };

  doc.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'pen' || e.button !== 0 || drag) return;
      if (!(e.target instanceof Element)) return;
      const sc = scrollerFor(e.target);
      if (!sc) return;
      // A press on the scroller's own scrollbar stays the browser's.
      const r = sc.getBoundingClientRect();
      if (e.clientX >= r.left + sc.clientLeft + sc.clientWidth) return;
      drag = { id: e.pointerId, sc, x0: e.clientX, y0: e.clientY, top0: sc.scrollTop, engaged: false };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', end, true);
    },
    true,
  );
}

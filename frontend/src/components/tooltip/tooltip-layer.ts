import { placeTip, type TipAlign, type TipSide } from './tooltip-place';

/**
 * The app's `data-tip` tooltips, drawn in one viewport-fixed element on
 * <body>.
 *
 * They used to be a CSS `::after` on the hovered element, which every
 * `overflow` ancestor clips: the tool rail (86px wide, scrolls), the header
 * brush strip, the layer list and the dialogs all hid most of their tips
 * (artist round 27 asked for brush-icon tooltips that already existed). A
 * fixed layer can't be clipped, and `placeTip` keeps it on-screen.
 *
 * Mouse and pen hover show a tip; touch does not (a tap would leave it stuck,
 * as `:hover` did on iPad). Keyboard focus shows it when `:focus-visible`.
 */

/** Same per-region preferences the old CSS rules expressed. */
function preferenceFor(el: Element): { side: TipSide; align: TipAlign } {
  if (el.closest('.toolbar--vertical')) {
    return { side: el.closest('.toolbar--rail-right') ? 'left' : 'right', align: 'center' };
  }
  const side: TipSide = el.closest('.statusbar, .layer-panel__detail') ? 'above' : 'below';
  const align: TipAlign = el.matches('.statusbar__version, .tip-right') || el.closest('.layer-panel') ? 'end' : 'center';
  return { side, align };
}

let installed = false;

export function installTooltips(doc: Document = document): void {
  if (installed) return;
  installed = true;

  const tipEl = doc.createElement('div');
  tipEl.className = 'tooltip-layer';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.hidden = true;
  doc.body.appendChild(tipEl);

  let anchor: HTMLElement | null = null;
  let raf = 0;
  let lastKey = '';
  const textObserver = new MutationObserver(() => {
    if (anchor) render();
  });

  function render() {
    if (!anchor) return;
    const text = anchor.dataset.tip;
    if (!anchor.isConnected || !text) {
      hide();
      return;
    }
    if (tipEl.textContent !== text) tipEl.textContent = text;
    const a = anchor.getBoundingClientRect();
    // An anchor collapsed to nothing (display:none, a closed panel) has no tip.
    if (a.width === 0 && a.height === 0) {
      hide();
      return;
    }
    const view = { w: doc.documentElement.clientWidth, h: doc.documentElement.clientHeight };
    const key = `${text}|${a.left}|${a.top}|${a.right}|${a.bottom}|${view.w}|${view.h}`;
    if (key === lastKey) return;
    lastKey = key;
    // Measure at the origin so the shrink-to-fit width isn't squeezed by
    // wherever the tip sat last.
    tipEl.style.transform = 'translate(0px, 0px)';
    const { width: w, height: h } = tipEl.getBoundingClientRect();
    const { side, align } = preferenceFor(anchor);
    // A rail tip opens beside the RAIL, not the icon, so a left-column tool's
    // tip doesn't cover its right-column neighbour.
    const rail = side === 'left' || side === 'right' ? anchor.closest('.toolbar--vertical') : null;
    const r = rail?.getBoundingClientRect();
    const box = r ? { left: r.left, right: r.right, top: a.top, bottom: a.bottom } : a;
    const p = placeTip(box, { w, h }, view, side, align);
    tipEl.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
    tipEl.dataset.side = p.side;
  }

  // While a tip is up, follow its anchor every frame: a panel being dragged,
  // a list scrolling under it, or the button being unmounted by its own click
  // (no pointerout fires for a removed node).
  function tick() {
    render();
    if (anchor) raf = requestAnimationFrame(tick);
  }

  function show(el: HTMLElement) {
    if (anchor === el) return;
    anchor = el;
    lastKey = '';
    textObserver.disconnect();
    textObserver.observe(el, { attributes: true, attributeFilter: ['data-tip'] });
    tipEl.hidden = false;
    cancelAnimationFrame(raf);
    tick();
  }

  function hide() {
    anchor = null;
    lastKey = '';
    textObserver.disconnect();
    cancelAnimationFrame(raf);
    tipEl.hidden = true;
  }

  const tipTarget = (t: EventTarget | null): HTMLElement | null =>
    t instanceof Element ? (t.closest('[data-tip]') as HTMLElement | null) : null;

  doc.addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType === 'touch') {
        hide();
        return;
      }
      const el = tipTarget(e.target);
      if (el) show(el);
      else hide();
    },
    true,
  );
  doc.addEventListener(
    'pointerout',
    (e) => {
      if (!anchor) return;
      const to = e.relatedTarget;
      if (to instanceof Node && anchor.contains(to)) return;
      // Moving straight onto another tipped element is handled by its pointerover.
      if (!tipTarget(to)) hide();
    },
    true,
  );
  doc.addEventListener(
    'focusin',
    (e) => {
      const el = tipTarget(e.target);
      if (el && e.target instanceof Element && e.target.matches(':focus-visible')) show(el);
    },
    true,
  );
  doc.addEventListener(
    'focusout',
    (e) => {
      if (anchor && e.target instanceof Node && anchor.contains(e.target)) hide();
    },
    true,
  );
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  doc.documentElement.addEventListener('pointerleave', hide);
  window.addEventListener('blur', hide);
}

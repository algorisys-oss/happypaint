/**
 * Where a tooltip goes, as plain geometry (no DOM) so it can be unit-tested.
 *
 * The tooltip is drawn in a viewport-fixed layer, so it is never clipped by a
 * scrolling panel; what still has to hold is the viewport itself. A preferred
 * side that would run off-screen falls back to the opposite side, then to the
 * two perpendicular ones (a long rail tip in a narrow window goes below rather
 * than over its own icon). The result is always clamped inside the viewport
 * margin; when no side fits it stays on the preferred one.
 */

export type TipSide = 'below' | 'above' | 'right' | 'left';
/** Along the cross axis of a below/above tip: centred on the anchor, or right edges aligned. */
export type TipAlign = 'center' | 'end';

export interface TipRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface TipPlacement {
  x: number;
  y: number;
  side: TipSide;
}

export const TIP_GAP = 6;
export const TIP_MARGIN = 4;

/** Sides to try, in order: the preferred one, its opposite, then across. */
const FALLBACKS: Record<TipSide, TipSide[]> = {
  below: ['below', 'above', 'right', 'left'],
  above: ['above', 'below', 'right', 'left'],
  right: ['right', 'left', 'below', 'above'],
  left: ['left', 'right', 'below', 'above'],
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

function origin(side: TipSide, align: TipAlign, a: TipRect, w: number, h: number): { x: number; y: number } {
  switch (side) {
    case 'below':
    case 'above': {
      const x = align === 'end' ? a.right - w : (a.left + a.right) / 2 - w / 2;
      const y = side === 'below' ? a.bottom + TIP_GAP : a.top - TIP_GAP - h;
      return { x, y };
    }
    case 'right':
    case 'left': {
      const x = side === 'right' ? a.right + TIP_GAP : a.left - TIP_GAP - w;
      return { x, y: (a.top + a.bottom) / 2 - h / 2 };
    }
  }
}

function fits(side: TipSide, p: { x: number; y: number }, w: number, h: number, vw: number, vh: number): boolean {
  switch (side) {
    case 'below':
      return p.y + h <= vh - TIP_MARGIN;
    case 'above':
      return p.y >= TIP_MARGIN;
    case 'right':
      return p.x + w <= vw - TIP_MARGIN;
    case 'left':
      return p.x >= TIP_MARGIN;
  }
}

export function placeTip(
  anchor: TipRect,
  tip: { w: number; h: number },
  view: { w: number; h: number },
  prefer: TipSide = 'below',
  align: TipAlign = 'center',
): TipPlacement {
  const { w, h } = tip;
  let side = prefer;
  let p = origin(side, align, anchor, w, h);
  for (const s of FALLBACKS[prefer]) {
    const q = origin(s, align, anchor, w, h);
    if (fits(s, q, w, h, view.w, view.h)) {
      side = s;
      p = q;
      break;
    }
  }
  return {
    x: clamp(p.x, TIP_MARGIN, view.w - w - TIP_MARGIN),
    y: clamp(p.y, TIP_MARGIN, view.h - h - TIP_MARGIN),
    side,
  };
}

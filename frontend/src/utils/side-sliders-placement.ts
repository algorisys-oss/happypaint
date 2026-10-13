/**
 * Where the Size / Opacity strip lives (artist round 27): pure rules, no DOM,
 * so they can be unit-tested.
 *
 * - `left` / `right`: a vertical strip on that stage edge; the grip slides it
 *   along the edge (`sideSlidersOffset`).
 * - `top` / `bottom`: a horizontal strip on that edge, same sliding.
 * - `float`: anywhere over the stage (`sideSlidersFloat`), either orientation.
 * - `tools`: inside the tool panel, moving with it.
 *
 * Pulling an edge strip away from its edge tears it off into `float`.
 */

export type SideSlidersMode = 'left' | 'right' | 'top' | 'bottom' | 'float' | 'tools';
export type StripOrientation = 'vertical' | 'horizontal';

export interface FloatPlace {
  /** Stage-relative top-left, CSS px. */
  x: number;
  y: number;
  horizontal: boolean;
}

export const SIDE_SLIDER_MODES: Array<{ id: SideSlidersMode; label: string }> = [
  { id: 'left', label: 'Left edge' },
  { id: 'right', label: 'Right edge' },
  { id: 'top', label: 'Top edge' },
  { id: 'bottom', label: 'Bottom edge' },
  { id: 'float', label: 'Floating' },
  { id: 'tools', label: 'With the tools' },
];

export const DEFAULT_FLOAT: FloatPlace = { x: 60, y: 80, horizontal: false };

/** How far (px) a drag must pull away from the edge before the strip floats. */
export const TEAR_OFF_PX = 48;
/** Gap kept between a strip and the stage edges. */
export const EDGE_MARGIN = 6;
/** Rulers take this much along the stage's top and left edges (RULER_PX). */
export const RULER_INSET = 18;

export function coerceMode(v: unknown): SideSlidersMode {
  return SIDE_SLIDER_MODES.some((m) => m.id === v) ? (v as SideSlidersMode) : 'left';
}

export function coerceFloat(v: unknown): FloatPlace {
  const p = (v && typeof v === 'object' ? v : {}) as Partial<FloatPlace>;
  const num = (n: unknown, d: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : d);
  return { x: num(p.x, DEFAULT_FLOAT.x), y: num(p.y, DEFAULT_FLOAT.y), horizontal: p.horizontal === true };
}

/** The strip's orientation in each mode. `toolsVertical`: the tool panel is a narrow column. */
export function orientationOf(mode: SideSlidersMode, float: FloatPlace, toolsVertical: boolean): StripOrientation {
  switch (mode) {
    case 'left':
    case 'right':
      return 'vertical';
    case 'top':
    case 'bottom':
      return 'horizontal';
    case 'float':
      return float.horizontal ? 'horizontal' : 'vertical';
    case 'tools':
      return toolsVertical ? 'vertical' : 'horizontal';
  }
}

/** True for the modes whose grip slides the strip along one edge. */
export const isEdgeMode = (mode: SideSlidersMode): mode is 'left' | 'right' | 'top' | 'bottom' =>
  mode === 'left' || mode === 'right' || mode === 'top' || mode === 'bottom';

/** Has a grip drag of (dx, dy) pulled an edge strip far enough off its edge to float it? */
export function shouldTearOff(mode: SideSlidersMode, dx: number, dy: number): boolean {
  if (mode === 'left' || mode === 'right') return Math.abs(dx) > TEAR_OFF_PX;
  if (mode === 'top' || mode === 'bottom') return Math.abs(dy) > TEAR_OFF_PX;
  return false;
}

/** Keep a floating strip of size (w, h) fully inside a stage of (sw, sh), clear of the rulers. */
export function clampFloat(
  pos: { x: number; y: number },
  strip: { w: number; h: number },
  stage: { w: number; h: number },
  rulers: boolean,
): { x: number; y: number } {
  const lo = EDGE_MARGIN + (rulers ? RULER_INSET : 0);
  const clamp = (v: number, min: number, max: number) => Math.round(Math.max(min, Math.min(v, Math.max(min, max))));
  return {
    x: clamp(pos.x, lo, stage.w - strip.w - EDGE_MARGIN),
    y: clamp(pos.y, lo, stage.h - strip.h - EDGE_MARGIN),
  };
}

/** How far an edge strip centred on a side of length `stageLen` may slide either way. */
export function edgeRoom(stageLen: number, stripLen: number): number {
  return Math.max(0, (stageLen - stripLen) / 2 - 8);
}

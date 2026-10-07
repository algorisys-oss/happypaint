/**
 * gradient-fill — between the Gradient tool's model (shape + editable stops in
 * the Colour panel) and a Gradient fill layer's params (v0.188.0). Pure.
 *
 * A fill layer stores its stops RESOLVED: Photoshop's fill layers keep actual
 * colours, so changing the foreground swatch later never repaints one. The
 * Colour panel edits a fill layer through the same stop editor as the tool, so
 * stops round-trip as Fixed `ColorStop`s.
 */

import type { AdjustmentParams } from '../engine/adjustments/adjustment-renderer';
import { resolveStops, type ColorStop, type GradientPoint, type GradientShape, type ResolvedStop } from './gradient';

type Size = { width: number; height: number };

/** Shapes that radiate from the start point rather than sweep across. */
const CENTRED: readonly GradientShape[] = ['radial', 'angle', 'diamond'];

/**
 * Where a ramp goes when the drag gave it no length (a click): across the
 * whole canvas, top to bottom, or for the centred shapes from the middle out
 * to the edge. Doc fractions.
 */
export function defaultEnds(shape: GradientShape): { gradAX: number; gradAY: number; gradBX: number; gradBY: number } {
  return CENTRED.includes(shape)
    ? { gradAX: 0.5, gradAY: 0.5, gradBX: 0.5, gradBY: 0 }
    : { gradAX: 0.5, gradAY: 0, gradBX: 0.5, gradBY: 1 };
}

/** The params for a new fill layer from the tool's current state, with the
 *  ramp from `a` to `b` (doc px). */
export function fillParamsFromTool(
  tool: { shape: GradientShape; stops: readonly ColorStop[]; reverse: boolean },
  foregroundHex: string,
  backgroundHex: string,
  a: GradientPoint,
  b: GradientPoint,
  doc: Size,
): AdjustmentParams {
  return {
    gradShape: tool.shape,
    fillStops: resolveStops(tool.stops, foregroundHex, backgroundHex),
    gradReverse: tool.reverse,
    gradAX: a.x / doc.width,
    gradAY: a.y / doc.height,
    gradBX: b.x / doc.width,
    gradBY: b.y / doc.height,
  };
}

/** Under this many doc px a drag is a click: use `defaultEnds` instead. */
export const MIN_RAMP_PX = 4;

/** The ramp's length in doc px. */
export function rampLength(p: AdjustmentParams, doc: Size): number {
  return Math.hypot(((p.gradBX ?? 0.5) - (p.gradAX ?? 0.5)) * doc.width, ((p.gradBY ?? 1) - (p.gradAY ?? 0)) * doc.height);
}

/** A fill layer's stops as editable Fixed stops (for the Colour panel). */
export function fillStopsToEditable(stops: readonly ResolvedStop[] | undefined): ColorStop[] {
  return (stops ?? []).map((s) => {
    const c: ColorStop = { pos: s.pos, source: 'fixed', color: [s.color[0], s.color[1], s.color[2]], opacity: s.opacity };
    if (s.mid !== undefined) c.mid = s.mid;
    return c;
  });
}

/** Edited stops back into a fill layer: anything still tagged Fg/Bg is pinned
 *  to the swatch colour right now (a fill layer never follows the swatches). */
export function editableToFillStops(stops: readonly ColorStop[], foregroundHex: string, backgroundHex: string): ResolvedStop[] {
  return resolveStops(stops, foregroundHex, backgroundHex);
}

import { applyDocTransform, type RectLike } from './transform-overlay';
import type { Point, Size } from '../../utils/coords';
import type { DocTransform } from '../../engine/paint-engine';

/**
 * transform-drag — the scale math behind the Move tool's transform handles.
 *
 * A scale drag pins one point and tracks another: by default the pinned pivot
 * is the corner/edge opposite the grabbed handle, and with Alt it is the box
 * centre (Photoshop/Krita's "scale from centre"). Corners always keep the
 * aspect ratio; a side handle stretches its one axis, unless Shift asks for a
 * proportional scale from that side too.
 *
 * Kept out of `paint-canvas` (and free of any DOM/GL) so the math is unit
 * testable — see `transform-drag.test.ts`.
 */

export type ScaleKind = 'corner' | 'edgeX' | 'edgeY';

export interface ScaleDrag {
  kind: ScaleKind;
  /** Pinned point when scaling from the opposite side (bounds space / doc space). */
  oppBounds: Point;
  qOpp: Point;
  /** Pinned point when scaling from the centre (Alt). */
  centerBounds: Point;
  qCenter: Point;
  /** Unit vector pivot → grabbed handle, in doc space. Same for either pivot:
   *  the centre is the midpoint of the pivot and the handle it faces. */
  axis: Point;
  /** Pivot → handle distances at grab time, one per pivot. */
  grabLen: number;
  centerLen: number;
  t0: Required<DocTransform>;
}

export interface ScaleMods {
  /** Shift — keep the aspect ratio when dragging a side handle. */
  proportional: boolean;
  /** Alt — pin the box centre instead of the opposite side. */
  fromCenter: boolean;
}

/**
 * Combine the Move tool's sticky toggles with the modifiers held right now.
 *
 * The keys **invert** the toggle rather than only adding to it (Photoshop's
 * relationship between its Options-bar aspect lock and Shift): with "Uniform"
 * on, Shift is how you get a free stretch back. A tablet with no keyboard sets
 * the toggles; a second finger landing while a pen drags counts as Shift, which
 * is what `secondaryContact` already means for the marquee and shape tools.
 */
export function resolveScaleMods(
  sticky: { uniform: boolean; fromCenter: boolean },
  keys: { shift: boolean; alt: boolean; secondFinger?: boolean },
): ScaleMods {
  return {
    proportional: sticky.uniform !== (keys.shift || !!keys.secondFinger),
    fromCenter: sticky.fromCenter !== keys.alt,
  };
}

/** Normalize a transform so `scaleY` is explicit (it defaults to uniform). */
export function normT(t: DocTransform): Required<DocTransform> {
  return { dx: t.dx, dy: t.dy, scale: t.scale, scaleY: t.scaleY ?? t.scale, rotation: t.rotation };
}

/** Apply M = R(rot)·diag(sx,sy) to a vector. */
export function applyM(sx: number, sy: number, rot: number, vx: number, vy: number): Point {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return { x: cos * sx * vx - sin * sy * vy, y: sin * sx * vx + cos * sy * vy };
}

/** Clamp a scale away from zero **keeping its sign** — a negative axis scale is
 *  a mirror (Flip H/V), and a plain `Math.max(0.02, …)` would silently unflip
 *  the layer the moment a handle is dragged. */
export function clampAxisScale(v: number): number {
  return (v < 0 ? -1 : 1) * Math.max(0.02, Math.abs(v));
}

/**
 * Start a handle drag. `oppBounds` is the opposite corner/edge midpoint in
 * bounds space; `qDragged` is the grabbed handle's current doc position.
 */
export function beginScaleDrag(
  kind: ScaleKind,
  b: RectLike,
  t: DocTransform,
  doc: Size,
  oppBounds: Point,
  qDragged: Point,
): ScaleDrag {
  const centerBounds = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const qOpp = applyDocTransform(oppBounds, t, doc);
  const qCenter = applyDocTransform(centerBounds, t, doc);
  const ax = qDragged.x - qOpp.x;
  const ay = qDragged.y - qOpp.y;
  const grabLen = Math.max(1e-3, Math.hypot(ax, ay));
  return {
    kind,
    oppBounds,
    qOpp,
    centerBounds,
    qCenter,
    axis: { x: ax / grabLen, y: ay / grabLen },
    grabLen,
    centerLen: Math.max(1e-3, Math.hypot(qDragged.x - qCenter.x, qDragged.y - qCenter.y)),
    t0: normT(t),
  };
}

/** The transform for pointer doc position `p` under the held modifiers. */
export function applyScaleDrag(d: ScaleDrag, p: Point, mods: ScaleMods, doc: Size): Required<DocTransform> {
  const C = { x: doc.width / 2, y: doc.height / 2 };
  const pivotBounds = mods.fromCenter ? d.centerBounds : d.oppBounds;
  const qPivot = mods.fromCenter ? d.qCenter : d.qOpp;
  const len = mods.fromCenter ? d.centerLen : d.grabLen;
  const vx = p.x - qPivot.x;
  const vy = p.y - qPivot.y;
  let sx = d.t0.scale;
  let sy = d.t0.scaleY;
  if (d.kind === 'corner') {
    const r = Math.hypot(vx, vy) / len; // uniform: keep aspect
    sx = clampAxisScale(d.t0.scale * r);
    sy = clampAxisScale(d.t0.scaleY * r);
  } else {
    // The edge projection goes negative past the pivot, which mirrors the
    // layer — the standard Photoshop/Krita drag-through-to-flip. Shift drives
    // both axes from that same projection, so drift across the edge (which a
    // corner's radial distance would pick up) leaves the size alone.
    const r = (vx * d.axis.x + vy * d.axis.y) / len;
    if (mods.proportional) {
      sx = clampAxisScale(d.t0.scale * r);
      sy = clampAxisScale(d.t0.scaleY * r);
    } else if (d.kind === 'edgeX') {
      sx = clampAxisScale(d.t0.scale * r);
    } else {
      sy = clampAxisScale(d.t0.scaleY * r);
    }
  }
  const m = applyM(sx, sy, d.t0.rotation, pivotBounds.x - C.x, pivotBounds.y - C.y);
  return { scale: sx, scaleY: sy, rotation: d.t0.rotation, dx: qPivot.x - C.x - m.x, dy: qPivot.y - C.y - m.y };
}

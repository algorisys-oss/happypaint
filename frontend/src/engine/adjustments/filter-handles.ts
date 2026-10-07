import { MAX_BLUR_PINS, type AdjustmentKind, type AdjustmentParams, type BlurPin } from './adjustment-renderer';

/**
 * On-canvas handles for filters that have a PLACE on the picture: a centre,
 * a reach, a focus band, blur pins (Blur Gallery, Light Rays, Lens Flare, and
 * round 18's centred distortions).
 *
 * Pure geometry, so the canvas only draws and routes pointers: everything is
 * in document px (y down), and a drag turns into a params patch that the
 * caller feeds to whichever sink owns the params — an open filter session or
 * a selected adjustment layer.
 *
 * Conventions shared with the shaders (`adjustment-renderer.ts`):
 *  - centres are document fractions (`centerX/Y`);
 *  - `angle` is counter-clockwise in screen terms, so its unit vector in the
 *    y-down document is u = (cos a, −sin a), and the band normal n = (sin a, cos a);
 *  - reaches are fractions of the shorter side (`extent` of HALF of it).
 */

export type HandleId = 'center' | 'reach' | 'focus' | 'falloff' | 'rotate' | 'rx' | 'ry' | 'inner' | 'start' | 'end' | 'origin' | `pin:${number}`;

export interface FilterHandle {
  id: HandleId;
  x: number;
  y: number;
}

export type Guide =
  | { type: 'poly'; pts: Pt[]; closed: boolean; dashed: boolean }
  | { type: 'label'; x: number; y: number; text: string };

type Pt = { x: number; y: number };
type Size = { width: number; height: number };

const CENTRED = new Set<AdjustmentKind>([
  'radial-blur', 'twirl', 'pinch', 'polar-coordinates', 'tilt-shift', 'iris-blur', 'spin-blur', 'light-rays',
  'lens-flare',
]);

/** Kinds shaped by an ellipse: Spin Blur spins inside the same ellipse Iris keeps sharp. */
const ELLIPTIC = new Set<AdjustmentKind>(['iris-blur', 'spin-blur']);

/** Screen px from the centre to tilt-shift's rotate handle. */
const ROTATE_SCREEN_PX = 120;

export function hasHandles(kind: AdjustmentKind): boolean {
  return CENTRED.has(kind) || kind === 'field-blur' || kind === 'gradient-fill' || kind === 'pattern-fill';
}

/** A gradient fill's ramp ends in doc px (params are doc fractions). */
function gradEnds(p: AdjustmentParams, doc: Size): { a: Pt; b: Pt } {
  return {
    a: { x: (p.gradAX ?? 0.5) * doc.width, y: (p.gradAY ?? 0) * doc.height },
    b: { x: (p.gradBX ?? 0.5) * doc.width, y: (p.gradBY ?? 1) * doc.height },
  };
}

/** Ramp ends may sit off the canvas (a gradient that starts outside it), but
 *  not absurdly far: a doc fraction in −1..2. */
const clampEnd = (v: number) => Math.max(-1, Math.min(2, v));

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

function frame(p: AdjustmentParams, doc: Size) {
  const a = rad(p.angle ?? 0);
  const minSide = Math.min(doc.width, doc.height);
  return {
    c: { x: (p.centerX ?? 0.5) * doc.width, y: (p.centerY ?? 0.5) * doc.height },
    u: { x: Math.cos(a), y: -Math.sin(a) },
    n: { x: Math.sin(a), y: Math.cos(a) },
    minSide,
    half: minSide / 2,
  };
}

const add = (a: Pt, b: Pt, k = 1): Pt => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;

/** Iris ellipse radii in doc px. */
function irisRadii(p: AdjustmentParams, half: number) {
  const rx = Math.max(1, (p.extent ?? 0.6) * half);
  return { rx, ry: Math.max(1, rx * (p.aspect ?? 0.7)) };
}

/**
 * Every handle for the filter, in document px. `docPerScreen` keeps handles
 * that sit a fixed SCREEN distance away (tilt-shift's rotate) at that
 * distance whatever the zoom.
 */
export function filterHandles(kind: AdjustmentKind, p: AdjustmentParams, doc: Size, docPerScreen: number): FilterHandle[] {
  if (kind === 'field-blur') {
    return (p.pins ?? []).map((q, i) => ({ id: `pin:${i}` as HandleId, x: q.x * doc.width, y: q.y * doc.height }));
  }
  if (kind === 'gradient-fill') {
    const { a, b } = gradEnds(p, doc);
    return [{ id: 'start', ...a }, { id: 'end', ...b }];
  }
  if (kind === 'pattern-fill') {
    // Where the tiling starts: drag it to slide the pattern.
    return [{ id: 'origin', x: (p.patternOffX ?? 0) * doc.width, y: (p.patternOffY ?? 0) * doc.height }];
  }
  if (!CENTRED.has(kind)) return [];
  const { c, u, n, minSide, half } = frame(p, doc);
  const out: FilterHandle[] = [{ id: 'center', ...c }];
  if (kind === 'twirl' || kind === 'pinch') {
    out.push({ id: 'reach', ...add(c, { x: 1, y: 0 }, (p.extent ?? 0.8) * half) });
  } else if (kind === 'tilt-shift') {
    const f = (p.focusSize ?? 0.1) * minSide;
    const g = (p.falloffSize ?? 0.2) * minSide;
    out.push(
      { id: 'focus', ...add(c, n, f) },
      { id: 'focus', ...add(c, n, -f) },
      { id: 'falloff', ...add(c, n, f + g) },
      { id: 'falloff', ...add(c, n, -(f + g)) },
      { id: 'rotate', ...add(c, u, ROTATE_SCREEN_PX * docPerScreen) },
    );
  } else if (ELLIPTIC.has(kind)) {
    const { rx, ry } = irisRadii(p, half);
    const k = (p.focus ?? 0.5) * Math.SQRT1_2;
    out.push(
      { id: 'rx', ...add(c, u, rx) },
      { id: 'ry', ...add(c, n, ry) },
      // On the sharp core's ellipse, at 45° between the axes, clear of both.
      { id: 'inner', ...add(add(c, u, rx * k), n, ry * k) },
    );
  }
  return out;
}

/** The handle nearest `pt` within `tol` doc px, or null. */
export function hitFilterHandle(
  kind: AdjustmentKind,
  p: AdjustmentParams,
  doc: Size,
  pt: Pt,
  tol: number,
  docPerScreen: number,
): HandleId | null {
  let best: HandleId | null = null;
  let bestD = tol;
  for (const h of filterHandles(kind, p, doc, docPerScreen)) {
    const d = Math.hypot(h.x - pt.x, h.y - pt.y);
    if (d <= bestD) {
      bestD = d;
      best = h.id;
    }
  }
  return best;
}

/** The params patch for dragging handle `id` to `pt` (absolute, not a delta). */
export function dragFilterHandle(
  p: AdjustmentParams,
  doc: Size,
  id: HandleId,
  pt: Pt,
): Partial<AdjustmentParams> {
  if (id.startsWith('pin:')) {
    const i = Number(id.slice(4));
    const pins = (p.pins ?? []).map((q, j): BlurPin => (j === i ? { ...q, x: clamp01(pt.x / doc.width), y: clamp01(pt.y / doc.height) } : q));
    return { pins };
  }
  if (id === 'center') return { centerX: clamp01(pt.x / doc.width), centerY: clamp01(pt.y / doc.height) };
  if (id === 'start') return { gradAX: clampEnd(pt.x / doc.width), gradAY: clampEnd(pt.y / doc.height) };
  if (id === 'end') return { gradBX: clampEnd(pt.x / doc.width), gradBY: clampEnd(pt.y / doc.height) };
  if (id === 'origin') return { patternOffX: clamp01(pt.x / doc.width), patternOffY: clamp01(pt.y / doc.height) };
  const { c, u, n, minSide, half } = frame(p, doc);
  const d = { x: pt.x - c.x, y: pt.y - c.y };
  switch (id) {
    case 'reach':
      return { extent: Math.max(0.05, Math.min(1.5, Math.hypot(d.x, d.y) / half)) };
    case 'focus':
      return { focusSize: Math.abs(dot(d, n)) / minSide };
    case 'falloff': {
      const f = (p.focusSize ?? 0.1) * minSide;
      return { falloffSize: Math.max(0, Math.abs(dot(d, n)) - f) / minSide };
    }
    case 'rotate':
      return { angle: deg(Math.atan2(-d.y, d.x)) };
    case 'rx': {
      // Resize and turn together, holding the y radius where it is in px.
      const { ry } = irisRadii(p, half);
      const rx = Math.max(1, Math.hypot(d.x, d.y));
      return { angle: deg(Math.atan2(-d.y, d.x)), extent: rx / half, aspect: ry / rx };
    }
    case 'ry': {
      const { rx } = irisRadii(p, half);
      return { aspect: Math.max(1, Math.abs(dot(d, n))) / rx };
    }
    case 'inner': {
      const { rx, ry } = irisRadii(p, half);
      const e = Math.hypot(dot(d, u) / rx, dot(d, n) / ry);
      return { focus: Math.min(0.95, e) };
    }
  }
  return {};
}

/**
 * Remove Field Blur pin `i` (Alt-click on it). Null when there is no such pin
 * or it is the last one — a field blur with no pins has nothing to say.
 */
export function removePin(p: AdjustmentParams, i: number): { pins: BlurPin[] } | null {
  const pins = p.pins ?? [];
  if (i < 0 || i >= pins.length || pins.length <= 1) return null;
  return { pins: pins.filter((_, j) => j !== i) };
}

/**
 * A press that hit no handle. Centred filters move their centre there and
 * start dragging it (you point at where the light is); Field Blur drops a new
 * pin, inheriting the last pin's blur. Null when nothing should happen.
 */
export function pressEmpty(
  kind: AdjustmentKind,
  p: AdjustmentParams,
  doc: Size,
  pt: Pt,
): { patch: Partial<AdjustmentParams>; handle: HandleId } | null {
  if (kind === 'field-blur') {
    const pins = p.pins ?? [];
    if (pins.length >= MAX_BLUR_PINS) return null;
    const blur = pins.length ? pins[pins.length - 1].blur : 20;
    const pin = { x: clamp01(pt.x / doc.width), y: clamp01(pt.y / doc.height), blur };
    return { patch: { pins: [...pins, pin] }, handle: `pin:${pins.length}` };
  }
  if (kind === 'gradient-fill') {
    // Re-drag the ramp from here, as the Gradient tool would: both ends start
    // at the press and the end follows the drag.
    return {
      patch: { ...dragFilterHandle(p, doc, 'start', pt), ...dragFilterHandle(p, doc, 'end', pt) },
      handle: 'end',
    };
  }
  if (!CENTRED.has(kind)) return null;
  return { patch: dragFilterHandle(p, doc, 'center', pt), handle: 'center' };
}

/** A closed ellipse (or circle) as a polyline, for the overlay. */
function ellipse(c: Pt, u: Pt, n: Pt, rx: number, ry: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    pts.push(add(add(c, u, Math.cos(t) * rx), n, Math.sin(t) * ry));
  }
  return pts;
}

/** Lines and outlines that show the filter's shape, in document px. */
export function filterGuides(kind: AdjustmentKind, p: AdjustmentParams, doc: Size): Guide[] {
  if (kind === 'gradient-fill') {
    const { a, b } = gradEnds(p, doc);
    const out: Guide[] = [{ type: 'poly', pts: [a, b], closed: false, dashed: false }];
    // Radial, Angle and Diamond are about the start point: show their reach.
    const shape = p.gradShape ?? 'linear';
    if (shape === 'radial' || shape === 'angle' || shape === 'diamond') {
      const r = Math.hypot(b.x - a.x, b.y - a.y);
      out.push({ type: 'poly', pts: ellipse(a, { x: 1, y: 0 }, { x: 0, y: 1 }, r, r), closed: true, dashed: true });
    }
    return out;
  }
  const { c, u, n, minSide, half } = frame(p, doc);
  if (kind === 'twirl' || kind === 'pinch') {
    const r = (p.extent ?? 0.8) * half;
    return [{ type: 'poly', pts: ellipse(c, { x: 1, y: 0 }, { x: 0, y: 1 }, r, r), closed: true, dashed: false }];
  }
  if (kind === 'tilt-shift') {
    // Lines long enough to cross the whole canvas from anywhere on it.
    const L = Math.hypot(doc.width, doc.height);
    const line = (off: number, dashed: boolean): Guide => {
      const m = add(c, n, off);
      return { type: 'poly', pts: [add(m, u, -L), add(m, u, L)], closed: false, dashed };
    };
    const f = (p.focusSize ?? 0.1) * minSide;
    const g = f + (p.falloffSize ?? 0.2) * minSide;
    return [line(f, false), line(-f, false), line(g, true), line(-g, true)];
  }
  if (ELLIPTIC.has(kind)) {
    const { rx, ry } = irisRadii(p, half);
    const k = p.focus ?? 0.5;
    return [
      { type: 'poly', pts: ellipse(c, u, n, rx, ry), closed: true, dashed: false },
      { type: 'poly', pts: ellipse(c, u, n, rx * k, ry * k), closed: true, dashed: true },
    ];
  }
  if (kind === 'field-blur') {
    return (p.pins ?? []).map((q) => ({
      type: 'label' as const,
      x: q.x * doc.width,
      y: q.y * doc.height,
      text: `${Math.round(q.blur)}`,
    }));
  }
  return [];
}

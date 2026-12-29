import type { Affine, GradientStop, PathGradient, PathSpec, Pt } from '../stroke/bezier-path';
import type { PatternDef } from './pattern-fill';
import { geometryBox } from './selection-transform';
import { defaultFreeform, defaultMesh } from './color-field';
import { sampleStops as sampleResolved, type ResolvedStop } from '../../utils/gradient';

type Rgb3 = [number, number, number];

/**
 * gradient — gradient fills for vector objects (docs/pro-vector-roadmap.md).
 * A gradient lives in its own space, placed by an affine `transform` (see
 * `PathGradient`): linear runs (0,0) → (1,0), radial is the unit circle about
 * the origin. A document point maps back through the inverse to a parameter
 * t (linear: u; radial: √(u² + v²)), clamped to 0..1 ("pad"), then the stops
 * interpolate straight (unpremultiplied) sRGB and opacity, as SVG does. Pure.
 */

export type Rgba = [number, number, number, number];

/** The inverse of `m`, or null when it squashes the plane flat. */
export function invertAffine(m: Affine): Affine | null {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

/** Our stops in the shape `utils/gradient.ts` samples (the Gradient tool's). */
const resolved = (stops: readonly GradientStop[]): ResolvedStop[] =>
  stops.map((s) => (s.mid !== undefined ? { pos: s.offset, color: s.color, opacity: s.opacity, mid: s.mid } : { pos: s.offset, color: s.color, opacity: s.opacity }));

/** The colour at `t` (clamped to 0..1) along ascending stops: the Gradient
 *  tool's interpolation (`utils/gradient.ts`), straight RGB and opacity. */
export function sampleStops(stops: readonly GradientStop[], t: number): Rgba {
  return sampleResolved(resolved(stops), Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)));
}

/**
 * A function from a document point to the gradient's colour there. Built once
 * per fill (the inverse is computed here), then called per pixel. A gradient
 * flattened to nothing shows its first stop.
 */
export function gradientSampler(g: PathGradient): (x: number, y: number) => Rgba {
  const inv = invertAffine(g.transform);
  if (!inv) {
    const c = sampleStops(g.stops, 0);
    return () => c;
  }
  const stops = resolved(g.stops); // once, not per pixel
  const param = gradientParam(g);
  return (x, y) => {
    const u = inv.a * x + inv.c * y + inv.e;
    const v = inv.b * x + inv.d * y + inv.f;
    return sampleResolved(stops, spreadT(param(u, v), g.spread));
  };
}

/**
 * t for a point (u, v) in gradient space, before spreading. Linear: u.
 * Radial: the fraction of the way from the focal point f to the unit circle
 * along the ray through the point — t = 1 / s with |f + s(p − f)| = 1 —
 * which is √(u² + v²) when f is the centre.
 */
export function gradientParam(g: Pick<PathGradient, 'kind' | 'focal'>): (u: number, v: number) => number {
  if (g.kind === 'linear') return (u) => u;
  const f = g.focal;
  if (!f || (Math.abs(f.x) < 1e-12 && Math.abs(f.y) < 1e-12)) return (u, v) => Math.hypot(u, v);
  // Keep the focal point just inside the circle (SVG clamps it to the edge).
  const fl = Math.hypot(f.x, f.y);
  const k = fl > 0.999 ? 0.999 / fl : 1;
  const fx = f.x * k;
  const fy = f.y * k;
  const c = fx * fx + fy * fy - 1; // < 0
  return (u, v) => {
    const dx = u - fx;
    const dy = v - fy;
    const a = dx * dx + dy * dy;
    if (a < 1e-18) return 0;
    const b = fx * dx + fy * dy;
    const s = (-b + Math.sqrt(b * b - a * c)) / a;
    return s > 0 ? 1 / s : 0;
  };
}

/** t past 0..1 by the spread method: clamp (pad), mirror, or wrap. */
export function spreadT(t: number, spread: PathGradient['spread']): number {
  if (!Number.isFinite(t)) return 0;
  if (spread === 'repeat') return t - Math.floor(t);
  if (spread === 'reflect') {
    const m = t - 2 * Math.floor(t / 2);
    return m <= 1 ? m : 2 - m;
  }
  return Math.max(0, Math.min(1, t));
}

/**
 * Stops for a renderer that only pads (the 2D canvas), for a gradient that
 * repeats or reflects: `periods` copies laid end to end over 0..1 (the
 * caller stretches the gradient by the same factor). Pad: unchanged.
 */
export function periodicStops(stops: readonly GradientStop[], spread: PathGradient['spread'], periods: number): GradientStop[] {
  if (!spread || spread === 'pad' || periods <= 1) return [...stops];
  const out: GradientStop[] = [];
  for (let k = 0; k < periods; k++) {
    const flip = spread === 'reflect' && k % 2 === 1;
    const list = flip ? [...stops].reverse().map((s) => ({ ...s, offset: 1 - s.offset })) : stops;
    for (const s of list) out.push({ ...s, offset: (k + s.offset) / periods });
  }
  return out;
}

/**
 * The transform for a gradient aimed from `start` to `end`: linear runs
 * between them; radial is centred on `start`, reaching `end`. A similarity
 * (rotate + uniform scale), so a radial gradient made this way is a circle.
 */
export function aimGradient(start: Pt, end: Pt): Affine {
  let dx = end.x - start.x;
  let dy = end.y - start.y;
  if (Math.hypot(dx, dy) < 1e-6) dx = 1e-6; // keep it invertible
  return { a: dx, b: dy, c: -dy, d: dx, e: start.x, f: start.y };
}

/** Where a gradient's two on-canvas handles are: its start and its end. */
export function gradientHandles(g: PathGradient): { start: Pt; end: Pt } {
  const m = g.transform;
  return { start: { x: m.e, y: m.f }, end: { x: m.a + m.e, y: m.b + m.f } };
}

/**
 * A new two-colour gradient over a shape's box: linear left to right through
 * the middle, radial from the centre out to the farther side.
 */
export function defaultGradient(
  kind: PathGradient['kind'],
  box: { x: number; y: number; width: number; height: number },
  from: [number, number, number],
  to: [number, number, number],
): PathGradient {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const transform =
    kind === 'linear'
      ? aimGradient({ x: box.x, y: cy }, { x: box.x + box.width, y: cy })
      : aimGradient({ x: cx, y: cy }, { x: cx + Math.max(box.width, box.height) / 2, y: cy });
  return {
    kind,
    transform,
    stops: [
      { offset: 0, color: [...from] as [number, number, number], opacity: 1 },
      { offset: 1, color: [...to] as [number, number, number], opacity: 1 },
    ],
  };
}

/**
 * Stops as SVG and the canvas expect them: offsets clamped to 0..1 and never
 * decreasing (a smaller one is raised to the one before), at least one stop.
 */
export function normalizeStops(stops: readonly GradientStop[]): GradientStop[] {
  let prev = 0;
  const out = stops.map((s) => {
    const offset = Math.max(prev, Math.max(0, Math.min(1, Number.isFinite(s.offset) ? s.offset : 0)));
    prev = offset;
    const stop: GradientStop = { offset, color: [...s.color] as [number, number, number], opacity: Math.max(0, Math.min(1, s.opacity)) };
    if (s.mid !== undefined && Math.abs(s.mid - 0.5) > 1e-6) stop.mid = s.mid;
    return stop;
  });
  return out.length ? out : [{ offset: 0, color: [0, 0, 0], opacity: 1 }];
}

/**
 * Stops for renderers that only interpolate linearly (the 2D canvas, SVG): a
 * segment with a midpoint is sampled at extra stops along its bent curve, so
 * it looks the same as the engine's exact fill. No midpoints: unchanged.
 */
export function linearStops(stops: readonly GradientStop[]): GradientStop[] {
  const norm = normalizeStops(stops);
  if (!norm.some((s) => s.mid !== undefined)) return norm;
  const res = resolved(norm);
  const out: GradientStop[] = [];
  const SAMPLES = 8;
  for (let i = 0; i < norm.length; i++) {
    const { mid: _m, ...plain } = norm[i];
    void _m;
    out.push(plain);
    const next = norm[i + 1];
    if (!next || norm[i].mid === undefined || next.offset - norm[i].offset < 1e-6) continue;
    for (let k = 1; k < SAMPLES; k++) {
      const t = norm[i].offset + ((next.offset - norm[i].offset) * k) / SAMPLES;
      const c = sampleResolved(res, t);
      out.push({ offset: t, color: [c[0], c[1], c[2]], opacity: c[3] });
    }
  }
  return out;
}

export type FillKind = 'none' | 'solid' | 'linear' | 'radial' | 'pattern' | 'freeform' | 'mesh';

/** What kind of fill a spec has. */
export function fillKindOf(spec: PathSpec): FillKind {
  if (!spec.fill) return 'none';
  if (spec.fill.field) return spec.fill.field.kind;
  if (spec.fill.pattern) return 'pattern';
  return spec.fill.gradient ? spec.fill.gradient.kind : 'solid';
}

/**
 * A spec with its fill switched to `kind` (the Select Shape Fill picker).
 * A new gradient runs `from` → `to` over the shape's box; switching between
 * linear and radial keeps the colours and places the new kind over the box
 * afresh; Solid keeps the first colour (or takes `from`); None
 * removes the fill. Pattern (v0.266.0) keeps a pattern the fill has, or
 * takes `pattern` on the drawing's origin at its own size, in the fill's
 * colour. The fill's opacity is kept (a new fill takes the stroke's). Pure.
 */
export function withFillKind(spec: PathSpec, kind: FillKind, from: Rgb3, to: Rgb3, pattern?: PatternDef): PathSpec {
  const { fill: had, ...rest } = spec;
  if (kind === 'none') return rest;
  // A freeform gradient or mesh (v0.268.0) is placed over the shape's box;
  // one the fill already has of that kind is kept. Any other kind drops it.
  if (kind === 'freeform' || kind === 'mesh') {
    if (had?.field?.kind === kind) return spec;
    const opacity = had?.opacity ?? spec.stroke?.opacity ?? 1;
    const color = [...(had?.color ?? from)] as Rgb3;
    const fbox = geometryBox([spec]) ?? { x: 0, y: 0, width: 1, height: 1 };
    const field = kind === 'mesh' ? defaultMesh(fbox, color) : defaultFreeform(fbox, color, to);
    return { ...rest, fill: { color, opacity, field, ...(had?.swatch ? { swatch: had.swatch } : {}) } };
  }
  let old = had;
  if (old?.field) {
    const { field: _f, ...plain } = old;
    old = plain;
  }
  // The spec to hand back unchanged: without the field it had.
  const base: PathSpec = old && old !== had ? { ...rest, fill: old } : spec;
  const opacity = old?.opacity ?? spec.stroke?.opacity ?? 1;
  if (kind === 'solid') return { ...rest, fill: { color: [...(old?.color ?? from)] as Rgb3, opacity } };
  if (kind === 'pattern') {
    if (old?.pattern || !pattern) return base;
    const copy = JSON.parse(JSON.stringify(pattern)) as PatternDef;
    const color = [...(old?.color ?? from)] as Rgb3;
    return { ...rest, fill: { color, opacity, pattern: { ...copy, transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } } } };
  }
  const box = geometryBox([spec]) ?? { x: 0, y: 0, width: 1, height: 1 };
  if (old?.gradient) {
    if (old.gradient.kind === kind) return base;
    // Another kind: placed afresh over the shape (a linear aim makes a poor
    // radial — its centre would sit on the shape's edge), same colours.
    const placed = defaultGradient(kind, box, from, to);
    return { ...rest, fill: { ...old, gradient: { ...placed, stops: old.gradient.stops.map((s) => ({ ...s, color: [...s.color] as Rgb3 })) } } };
  }
  const gradient = defaultGradient(kind, box, from, to);
  return { ...rest, fill: { color: [...from] as Rgb3, opacity, gradient } };
}

/** A gradient fill recoloured to two stops, `from` → `to`; its aim is kept. */
export function recolorGradient(spec: PathSpec, from: Rgb3, to: Rgb3): PathSpec {
  const g = spec.fill?.gradient;
  if (!spec.fill || !g) return spec;
  return {
    ...spec,
    fill: {
      ...spec.fill,
      color: [...from] as Rgb3,
      gradient: {
        ...g,
        stops: [
          { offset: 0, color: [...from] as Rgb3, opacity: 1 },
          { offset: 1, color: [...to] as Rgb3, opacity: 1 },
        ],
      },
    },
  };
}

/** The spec with its gradient re-aimed from `start` to `end`. */
export function aimSpecGradient(spec: PathSpec, start: Pt, end: Pt): PathSpec {
  const g = spec.fill?.gradient;
  if (!spec.fill || !g) return spec;
  return { ...spec, fill: { ...spec.fill, gradient: { ...g, transform: aimGradient(start, end) } } };
}

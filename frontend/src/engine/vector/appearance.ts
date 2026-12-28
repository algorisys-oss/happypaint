/**
 * appearance — several fills and strokes on one shape (vector parity Phase 8a,
 * v0.250.0; Illustrator's Appearance panel, Inkscape's stacked clones).
 *
 * File format (approved 2026-12-16, additive): `PathSpec.appearance`, a list
 * bottom → top of extra paints — a fill, a plain stroke, or `base`, which
 * marks where the shape's own `fill` then `stroke` are drawn. Without a `base`
 * entry the shape's own paint is drawn on top of the extras. Absent (or
 * empty) = the shape draws exactly as before; an older version of the app
 * ignores the list and shows the shape's own fill and stroke only.
 *
 * `paintsOf(spec)` expands a shape into single-paint parts in drawing order.
 * Every reader that draws, exports, measures or hit-tests a shape goes
 * through it, so none of them needs to know the list exists. A shape without
 * a list is returned as the very same object: drawing is untouched.
 */

import type { PathFillStyle, PathSpec, PathStrokeStyle } from '../stroke/bezier-path';
import { roughenOf, shadowOf, withoutShadow } from './effects';
import { bakeCorners } from './live-corners';
import { hasHeads, headedParts } from './arrowheads';
import { artParts, hasArt } from './art-brush';
import { anyPattern } from './pattern-fill';

export type AppearanceEntry =
  | { kind: 'fill'; fill: PathFillStyle; hidden?: boolean }
  | { kind: 'stroke'; stroke: PathStrokeStyle; hidden?: boolean }
  | { kind: 'base' };

/** Does the shape carry an appearance stack? */
export function hasAppearance(spec: PathSpec): boolean {
  return !!spec.appearance?.length;
}

/** The shape without its stack (its own fill and stroke only). */
function own(spec: PathSpec): PathSpec {
  const { appearance: _a, ...rest } = spec;
  void _a;
  return rest;
}

/**
 * The shape as single-paint parts, bottom first. Hidden entries are left
 * out. The parts share the shape's geometry, id and fill rule; a stroke
 * part has no fill and a fill part no stroke.
 */
export function paintsOf(spec: PathSpec): PathSpec[] {
  const list = spec.appearance;
  // Arrowheads (v0.254.0) split a stroke part into its line and its heads.
  // A brush stroke (v0.265.0) draws its artwork; it has no arrowheads.
  if (!list?.length) return hasArt(spec.stroke) ? artParts(spec) : hasHeads(spec.stroke) ? headedParts(spec) : [spec];
  // The drop shadow belongs to the whole shape, not to each part (v0.251.0).
  const base = own(withoutShadow(spec));
  const { fill: _f, stroke: _s, ...bare } = base;
  void _f;
  void _s;
  const out: PathSpec[] = [];
  let placed = false;
  for (const e of list) {
    if (e.kind === 'base') {
      if (!placed) out.push(base);
      placed = true;
    } else if (e.hidden) continue;
    else if (e.kind === 'fill') out.push({ ...bare, fill: e.fill });
    else out.push({ ...bare, stroke: e.stroke });
  }
  if (!placed) out.push(base);
  return out.some((p) => hasHeads(p.stroke) || hasArt(p.stroke)) ? out.flatMap((p) => (hasArt(p.stroke) ? artParts(p) : headedParts(p))) : out;
}

/** Does any stroke of the shape (its own or the stack's) draw arrowheads? */
export function anyHeads(spec: PathSpec): boolean {
  return allStrokes(spec).some((s) => hasHeads(s));
}

/** Every stroke style the shape draws (its own and the stack's, hidden ones too). */
export function allStrokes(spec: PathSpec): PathStrokeStyle[] {
  const out: PathStrokeStyle[] = spec.stroke ? [spec.stroke] : [];
  for (const e of spec.appearance ?? []) if (e.kind === 'stroke') out.push(e.stroke);
  return out;
}

/** Every fill style the shape draws (its own and the stack's). */
export function allFills(spec: PathSpec): PathFillStyle[] {
  const out: PathFillStyle[] = spec.fill ? [spec.fill] : [];
  for (const e of spec.appearance ?? []) if (e.kind === 'fill') out.push(e.fill);
  return out;
}

/**
 * Rewrite every paint of the shape — its own fill and stroke and each entry
 * of the stack — through `fill` / `stroke`. A callback returning its input
 * changes nothing; the spec itself comes back when nothing changed.
 */
export function mapPaints(
  spec: PathSpec,
  fill: (f: PathFillStyle) => PathFillStyle,
  stroke: (s: PathStrokeStyle) => PathStrokeStyle,
): PathSpec {
  let out = spec;
  if (spec.fill) {
    const f = fill(spec.fill);
    if (f !== spec.fill) out = { ...out, fill: f };
  }
  if (spec.stroke) {
    const s = stroke(spec.stroke);
    if (s !== spec.stroke) out = { ...out, stroke: s };
  }
  if (spec.appearance?.length) {
    let changed = false;
    const list = spec.appearance.map((e): AppearanceEntry => {
      if (e.kind === 'fill') {
        const f = fill(e.fill);
        if (f === e.fill) return e;
        changed = true;
        return { ...e, fill: f };
      }
      if (e.kind === 'stroke') {
        const s = stroke(e.stroke);
        if (s === e.stroke) return e;
        changed = true;
        return { ...e, stroke: s };
      }
      return e;
    });
    if (changed) out = { ...out, appearance: list };
  }
  return out;
}

/** A stack entry made plain and well-formed (strokes are always plain). */
export function normalizeEntry(e: AppearanceEntry): AppearanceEntry {
  // Global swatch links stay on the shape's own fill and stroke: the stack's
  // paints keep a plain colour (Recolour Artwork reaches them).
  if (e.kind === 'stroke') {
    const { brush: _b, swatch: _sw, ...s } = e.stroke;
    void _b;
    void _sw;
    return { ...e, stroke: { ...s, kind: 'plain' } };
  }
  if (e.kind === 'fill' && e.fill.swatch) {
    const { swatch: _sw, ...f } = e.fill;
    void _sw;
    return { ...e, fill: f };
  }
  return e;
}

/** The shape with `list` as its stack; an empty list (or one holding only
 *  `base`) removes the field, so the shape is saved as before. */
export function withAppearance(spec: PathSpec, list: readonly AppearanceEntry[]): PathSpec {
  const extras = list.filter((e) => e.kind !== 'base');
  const { appearance: _a, ...rest } = spec;
  void _a;
  if (!extras.length) return rest;
  return { ...rest, appearance: list.map(normalizeEntry) };
}

/** The stack as the Appearance panel lists it: the stored list, with `base`
 *  added on top when it is not in it. */
export function stackOf(spec: PathSpec): AppearanceEntry[] {
  const list = spec.appearance ?? [];
  return list.some((e) => e.kind === 'base') ? [...list] : [...list, { kind: 'base' }];
}

/**
 * Expand Appearance: the parts as separate shapes, bottom first. The shape's
 * own paint keeps its id (so links to it hold); the others get none.
 */
export function expandAppearance(spec: PathSpec): PathSpec[] {
  // Roughen (v0.251.0) becomes real points (live corners stay live).
  const baked = roughenOf(spec) ? bakeCorners(spec) : spec;
  if (!hasAppearance(baked) && !anyHeads(baked) && !anyArt(baked)) return [baked];
  // A drop shadow belongs to the whole stack and cannot be a vector shape:
  // the parts go out without it (see `expandDropsShadow`).
  const live = withoutShadow(baked);
  return paintsOf(live)
    .filter((p) => p.fill || p.stroke)
    .map((p) => {
      if (p.fill === live.fill && p.stroke === live.stroke) return p;
      const { id: _id, symbol: _sym, ...rest } = p;
      void _id;
      void _sym;
      return rest;
    });
}

/** Whether Expand Appearance changes the shape (a stack or a roughen; a
 *  pattern fill, v0.266.0, expands in `pattern-expand.ts`). */
export function canExpand(spec: PathSpec): boolean {
  return hasAppearance(spec) || !!roughenOf(spec) || anyHeads(spec) || anyArt(spec) || anyPattern(spec);
}

/** Does any stroke of the shape draw a brush's artwork (v0.265.0)? */
export function anyArt(spec: PathSpec): boolean {
  return allStrokes(spec).some((s) => hasArt(s));
}

/** Whether Expand Appearance drops the shape's drop shadow (it has a stack). */
export function expandDropsShadow(spec: PathSpec): boolean {
  return (hasAppearance(spec) || anyHeads(spec) || anyArt(spec) || anyPattern(spec)) && !!shadowOf(spec);
}

import type { PathSpec } from '../stroke/bezier-path';

/**
 * global-swatches — the drawing's global colours (v0.245.0; vector parity
 * phase 5, docs/pro-vector-roadmap.md). Illustrator's global swatches and
 * Inkscape's swatch fills: a shape's fill or stroke can be linked to a named
 * colour, and changing that colour recolours every linked shape.
 *
 * Storage (decided 2026-12-15): the drawing keeps the list; a linked fill or
 * stroke carries the swatch's id in `swatch` and STILL stores its own colour.
 * Rendering never reads the link, so a drawing looks the same in any build,
 * and an older build that drops the unknown field keeps every colour.
 *
 * A link is trusted only while the part's colour still equals the swatch's:
 * `recolorLinked` recolours a part when it does and drops the link when it
 * does not (some edit changed the colour without unlinking). An edit can
 * never be overwritten by a swatch change that happened after it.
 */

export type Rgb = [number, number, number];

export interface GlobalSwatch {
  id: string;
  name: string;
  /** Straight RGB 0..1, as a path's colours. */
  color: Rgb;
}

export type SwatchPart = 'fill' | 'stroke';

/** Colours within this per channel are the same colour (an 8-bit step is 0.0039). */
const SAME = 1e-4;
export const sameColor = (a: readonly number[], b: readonly number[]): boolean =>
  Math.abs(a[0] - b[0]) <= SAME && Math.abs(a[1] - b[1]) <= SAME && Math.abs(a[2] - b[2]) <= SAME;

const clamp01 = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);

/** Stored data, cleaned: well-formed entries only, ids unique, names trimmed. */
export function sanitizeSwatches(raw: unknown): GlobalSwatch[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: GlobalSwatch[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const { id, name, color } = r as Partial<GlobalSwatch>;
    if (typeof id !== 'string' || !id || seen.has(id) || !Array.isArray(color) || color.length < 3) continue;
    const c = color.slice(0, 3).map(clamp01);
    if (c.some((v) => v === null)) continue;
    seen.add(id);
    out.push({ id, name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Swatch', color: c as Rgb });
  }
  return out;
}

export function newSwatchId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `sw-${Math.random().toString(36).slice(2, 10)}`;
}

/** "Swatch N", the first N not taken. */
export function nextSwatchName(lib: readonly GlobalSwatch[]): string {
  const taken = new Set(lib.map((s) => s.name));
  let n = lib.length + 1;
  while (taken.has(`Swatch ${n}`)) n++;
  return `Swatch ${n}`;
}

/** The swatch a part is linked to — only while its colour still matches. */
export function linkedSwatch(spec: PathSpec, part: SwatchPart, lib: readonly GlobalSwatch[]): GlobalSwatch | null {
  const p = part === 'fill' ? spec.fill : spec.stroke;
  if (!p?.swatch || (part === 'fill' && (spec.fill?.gradient || spec.fill?.field))) return null;
  const sw = lib.find((s) => s.id === p.swatch);
  return sw && sameColor(p.color, sw.color) ? sw : null;
}

/**
 * The spec with `part` painted in the swatch and linked to it. A shape with
 * no fill gets one (at the stroke's opacity, as Fill does); a shape with no
 * stroke keeps none. A gradient fill becomes solid. Returns the spec itself
 * when nothing would change.
 */
export function applySwatch(spec: PathSpec, part: SwatchPart, sw: GlobalSwatch): PathSpec {
  if (part === 'stroke') {
    if (!spec.stroke) return spec;
    if (spec.stroke.swatch === sw.id && sameColor(spec.stroke.color, sw.color)) return spec;
    return { ...spec, stroke: { ...spec.stroke, color: [...sw.color] as Rgb, swatch: sw.id } };
  }
  if (spec.fill && !spec.fill.gradient && !spec.fill.field && spec.fill.swatch === sw.id && sameColor(spec.fill.color, sw.color)) return spec;
  return { ...spec, fill: { color: [...sw.color] as Rgb, opacity: spec.fill?.opacity ?? spec.stroke?.opacity ?? 1, swatch: sw.id } };
}

/** The spec with `part`'s link removed (the colour stays). */
export function unlinkPart(spec: PathSpec, part: SwatchPart): PathSpec {
  const p = part === 'fill' ? spec.fill : spec.stroke;
  if (!p || p.swatch === undefined) return spec;
  const { swatch: _drop, ...rest } = p;
  return part === 'fill' ? { ...spec, fill: rest as PathSpec['fill'] } : { ...spec, stroke: rest as PathSpec['stroke'] };
}

/**
 * Swatch `id` changed colour from `from` to `to` (`to` null: it was deleted).
 * Each part linked to it whose colour is still `from` takes `to`, or loses
 * its link on delete; a linked part whose colour has drifted from `from`
 * loses its link and keeps its colour. Returns the new specs, or null when
 * no spec changed (so the caller pushes no undo step for this layer).
 */
export function recolorLinked(specs: readonly PathSpec[], id: string, from: Rgb, to: Rgb | null): PathSpec[] | null {
  let changed = false;
  const out = specs.map((spec) => {
    let s = spec;
    for (const part of ['fill', 'stroke'] as const) {
      const p = part === 'fill' ? s.fill : s.stroke;
      if (!p || p.swatch !== id) continue;
      const follows = !(part === 'fill' && (s.fill?.gradient || s.fill?.field)) && sameColor(p.color, from);
      if (follows && to) {
        if (sameColor(p.color, to)) continue;
        s = part === 'fill' ? { ...s, fill: { ...s.fill!, color: [...to] as Rgb } } : { ...s, stroke: { ...s.stroke!, color: [...to] as Rgb } };
      } else s = unlinkPart(s, part);
      changed = true;
    }
    return s;
  });
  return changed ? out : null;
}

/** How many shape parts (fills + strokes) in `layers` follow each swatch. */
export function swatchUsage(layers: readonly { paths?: readonly PathSpec[] }[], lib: readonly GlobalSwatch[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const l of layers) {
    for (const spec of l.paths ?? []) {
      for (const part of ['fill', 'stroke'] as const) {
        const sw = linkedSwatch(spec, part, lib);
        if (sw) n.set(sw.id, (n.get(sw.id) ?? 0) + 1);
      }
    }
  }
  return n;
}

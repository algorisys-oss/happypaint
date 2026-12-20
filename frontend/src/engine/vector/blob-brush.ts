import type { PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { clipMultiPolys, multiPolyToSubpaths, specArea, type MultiPoly } from './pathfinder';
import { outlineStrokeSpecs } from './offset';
import { locateOnStroke, MAX_WIDTH_POINTS, type WidthPoint } from './stroke-width';
import type { VectorNode } from './vector-tree';

/**
 * blob-brush (v0.252.15) — pen pressure on the vector Pencil, and
 * Illustrator's Blob Brush.
 *
 * Pressure: the Pencil keeps each point's pen pressure. When the pressure
 * varied, the fitted path gets a width profile (`stroke.widths`, as the Width
 * tool makes): pressure 0.5 is the stroke's own weight, so a mouse (always
 * 0.5) draws exactly as before and a pen can taper.
 *
 * Blob Brush: a freehand stroke becomes a FILLED shape, its outline (the
 * stroke at its width, pressure included, round ends). On release it merges
 * with the shapes it overlaps that are painted the same way — same fill
 * colour and opacity, no stroke, no effects, not in a group — into one shape,
 * so painting over your own blob grows it. A shape of another colour on top
 * of the stroke stops the merge below it, and a shape is never merged when
 * that would lift it over something drawn above it.
 *
 * Pure.
 */

/** Pressure that varies less than this over a stroke counts as flat. */
const FLAT = 0.08;

/** Width multiplier for a pen pressure: 0.5 → 1 (the stroke's weight). */
export function pressureMul(p: number): number {
  return Math.max(0.1, Math.min(2, 2 * p));
}

/** A pressure point along a path (t 0..1 of its length, p 0..1). */
export interface PressurePoint {
  t: number;
  p: number;
}

/** A saved pressure list made safe: finite, clamped, sorted, at most 64
 *  points. Undefined when there is nothing usable. */
export function cleanPressure(list: unknown): PressurePoint[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out = list
    .filter((q): q is PressurePoint => !!q && Number.isFinite((q as PressurePoint).t) && Number.isFinite((q as PressurePoint).p))
    .map((q) => ({ t: Math.max(0, Math.min(1, q.t)), p: Math.max(0, Math.min(1, q.p)) }))
    .sort((a, b) => a.t - b.t)
    .slice(0, MAX_WIDTH_POINTS);
  return out.length ? out : undefined;
}

/** The pressure at `t` (linear between points, held past the ends). */
export function pressureAt(ps: readonly PressurePoint[], t: number): number {
  if (!ps.length) return 1;
  if (t <= ps[0].t) return ps[0].p;
  for (let i = 1; i < ps.length; i++) {
    if (t <= ps[i].t) {
      const a = ps[i - 1];
      const b = ps[i];
      const u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      return a.p + (b.p - a.p) * u;
    }
  }
  return ps[ps.length - 1].p;
}

/** Floor for a recorded pressure, so the lightest touch still marks. */
const MIN_PRESSURE = 0.05;

/**
 * The pressures recorded at `raw` (drawing order) as points along the FITTED
 * subpath (its `t` is the fitted path's, found by projecting each sample onto
 * it, so a closed path rotated to start at a corner still lines up).
 * Undefined when the pressure was flat (a mouse, or a finger).
 */
export function pressureProfile(raw: readonly Pt[], pressures: readonly number[], fitted: Subpath): PressurePoint[] | undefined {
  const n = Math.min(raw.length, pressures.length);
  if (n < 2) return undefined;
  const ps = pressures.slice(0, n).map((p) => (Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0.5));
  if (Math.max(...ps) - Math.min(...ps) < FLAT) return undefined;
  // A little smoothing: a pen's pressure jitters from sample to sample.
  const sm = ps.map((_, i) => {
    let s = 0;
    let c = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) {
      s += ps[k];
      c++;
    }
    return s / c;
  });
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
  const L = cum[n - 1];
  if (!(L > 0)) return undefined;
  const k = Math.max(3, Math.min(24, Math.round(L / 24) + 1));
  const probe: PathSpec = { subpaths: [fitted] };
  const out: PressurePoint[] = [];
  let j = 0;
  for (let s = 0; s < k; s++) {
    const at = (L * s) / (k - 1);
    while (j < n - 2 && cum[j + 1] < at) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const u = Math.max(0, Math.min(1, (at - cum[j]) / seg));
    const p = { x: raw[j].x + (raw[j + 1].x - raw[j].x) * u, y: raw[j].y + (raw[j + 1].y - raw[j].y) * u };
    const pr = sm[j] + (sm[j + 1] - sm[j]) * u;
    // The ends of an open path are its ends, whatever the projection says.
    const t = !fitted.closed && s === 0 ? 0 : !fitted.closed && s === k - 1 ? 1 : (locateOnStroke(probe, p)?.t ?? at / L);
    out.push({ t, p: pr });
  }
  out.sort((a, b) => a.t - b.t);
  const dedup: PressurePoint[] = [];
  for (const q of out) {
    const last = dedup[dedup.length - 1];
    if (last && q.t - last.t < 0.01) last.p = Math.max(last.p, q.p);
    else dedup.push({ t: +q.t.toFixed(4), p: +q.p.toFixed(3) });
  }
  return dedup.slice(0, MAX_WIDTH_POINTS);
}

/** For a Brush stroke: the profile with a floor, so the lightest touch still
 *  leaves a mark (a brush whose size follows pressure would vanish at 0). */
export function brushPressure(prof: readonly PressurePoint[]): PressurePoint[] {
  return prof.map((q) => ({ t: q.t, p: +Math.max(MIN_PRESSURE, q.p).toFixed(3) }));
}

/**
 * A width profile from the pressures recorded at `raw` (drawing order), along
 * the FITTED subpath (its `t` is the fitted path's, found by projecting each
 * sample onto it, so a closed path rotated to start at a corner still lines
 * up). Undefined when the pressure was flat (a mouse, or a finger).
 */
export function pressureWidths(raw: readonly Pt[], pressures: readonly number[], fitted: Subpath): WidthPoint[] | undefined {
  const prof = pressureProfile(raw, pressures, fitted);
  return prof?.map((q) => ({ t: q.t, w: +pressureMul(q.p).toFixed(3) }));
}

/** What a blob is painted with. */
export interface BlobPaint {
  /** The brush's diameter, document px. */
  size: number;
  /** Straight RGB 0..1. */
  color: [number, number, number];
  opacity: number;
}

/**
 * The Blob Brush's shape for one stroke along `line` (an open or closed fitted
 * subpath): the outline of a round plain stroke `size` wide (× `widths`),
 * filled with the colour. Null when there is nothing to fill.
 */
export function blobShape(line: Subpath, paint: BlobPaint, widths?: WidthPoint[]): PathSpec | null {
  if (!(paint.size > 0)) return null;
  const stroked: PathSpec = {
    subpaths: [line],
    stroke: {
      kind: 'plain',
      brushId: 'plain',
      size: paint.size,
      opacity: paint.opacity,
      color: [...paint.color] as [number, number, number],
      cap: 'round',
      join: 'round',
      seed: 0,
      ...(widths && widths.length ? { widths } : {}),
    },
  };
  const r = outlineStrokeSpecs(stroked);
  const shape = r.specs[r.specs.length - 1];
  if (r.failed || !shape?.subpaths.length) return null;
  return { subpaths: shape.subpaths, fill: { color: [...paint.color] as [number, number, number], opacity: paint.opacity } };
}

const byte = (c: number) => Math.round(Math.max(0, Math.min(1, c)) * 255);

/** Painted the way a blob is: a flat fill of this colour and opacity, no
 *  stroke, no gradient, effects, appearance stack or symbol link. */
export function blobLike(s: PathSpec, color: readonly number[], opacity: number): boolean {
  const f = s.fill;
  if (!f || s.stroke || s.hidden || s.locked || s.symbol) return false;
  if (f.gradient || s.effects?.length || s.appearance?.length) return false;
  if (Math.abs((f.opacity ?? 1) - opacity) > 0.004) return false;
  return f.color.every((c, i) => byte(c) === byte(color[i]));
}

type Box = { x0: number; y0: number; x1: number; y1: number };
function boxOf(mp: MultiPoly): Box | null {
  let b: Box | null = null;
  for (const poly of mp) {
    for (const ring of poly) {
      for (const [x, y] of ring) {
        if (!b) b = { x0: x, y0: y, x1: x, y1: y };
        else {
          b.x0 = Math.min(b.x0, x);
          b.y0 = Math.min(b.y0, y);
          b.x1 = Math.max(b.x1, x);
          b.y1 = Math.max(b.y1, y);
        }
      }
    }
  }
  return b;
}
const boxesMeet = (a: Box, b: Box) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

/** Do two areas overlap (share some area, or touch within a hair)? */
function overlap(a: MultiPoly, ab: Box, b: MultiPoly, bb: Box): boolean {
  if (!boxesMeet(ab, bb)) return false;
  const r = clipMultiPolys('intersect', [a, b]);
  if (r.failed) return false;
  let area = 0;
  for (const poly of r.result) {
    for (const ring of poly) {
      let s = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
      area += s / 2;
    }
  }
  return Math.abs(area) > 0.25;
}

/** Shapes at the top level of the layer (not inside a group). */
function topLevelIds(tree: readonly VectorNode[] | undefined): Set<string> | null {
  if (!tree) return null;
  return new Set(tree.flatMap((n) => (n.kind === 'shape' ? [n.id] : [])));
}

/**
 * Where a new blob goes on a layer of `paths` (drawn on top): the shapes it
 * merges with (indices, ascending) and the merged shape, or null to add the
 * blob as it is (nothing to merge with, or the union failed).
 */
export function blobMerge(paths: readonly PathSpec[], tree: readonly VectorNode[] | undefined, blob: PathSpec): { indices: number[]; spec: PathSpec } | null {
  const fill = blob.fill;
  if (!fill) return null;
  const area = specArea(blob);
  const box = boxOf(area);
  if (!box) return null;
  const top = topLevelIds(tree);
  const areas = new Map<number, { a: MultiPoly; b: Box } | null>();
  const areaAt = (i: number) => {
    if (!areas.has(i)) {
      const a = specArea(paths[i]);
      const b = boxOf(a);
      areas.set(i, b ? { a, b } : null);
    }
    return areas.get(i)!;
  };
  const merged: number[] = [];
  // Top down: the first shape of another kind the blob covers stops the walk.
  for (let i = paths.length - 1; i >= 0; i--) {
    const s = paths[i];
    const ai = areaAt(i);
    if (!ai || !overlap(area, box, ai.a, ai.b)) continue;
    const eligible = blobLike(s, fill.color, fill.opacity ?? 1) && (!top || (!!s.id && top.has(s.id)));
    if (!eligible) break;
    // Lifting it to the topmost merged spot must not put it over a shape
    // between there and here that it overlaps.
    const ceiling = merged.length ? merged[0] : paths.length;
    let blocked = false;
    for (let j = i + 1; j < ceiling && !blocked; j++) {
      if (merged.includes(j)) continue;
      const aj = areaAt(j);
      if (aj && overlap(ai.a, ai.b, aj.a, aj.b)) blocked = true;
    }
    if (blocked) break;
    merged.push(i);
  }
  if (!merged.length) return null;
  const r = clipMultiPolys('union', [area, ...merged.map((i) => areaAt(i)!.a)]);
  if (r.failed) return null;
  const subpaths = multiPolyToSubpaths(r.result.filter((p) => p[0]?.length >= 3));
  if (!subpaths.length) return null;
  // The merged shape keeps the topmost merged shape's id (and its swatch link).
  const keep = paths[merged[0]];
  return {
    indices: [...merged].sort((a, b) => a - b),
    spec: {
      subpaths,
      fill: { color: [...fill.color] as [number, number, number], opacity: fill.opacity ?? 1, ...(keep.fill?.swatch ? { swatch: keep.fill.swatch } : {}) },
      ...(keep.id ? { id: keep.id } : {}),
    },
  };
}

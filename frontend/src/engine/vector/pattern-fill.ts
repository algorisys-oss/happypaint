import { affinePathSpec, composeAffine, type Affine, type PathFillStyle, type PathPattern, type PathSpec, type Pt } from '../stroke/bezier-path';
import { recolour, shapesBox } from './art-brush';
import { invertAffine } from './gradient';

/**
 * pattern-fill — Illustrator's pattern swatches on vector fills (v0.266.0,
 * vector Phase 3 part 5b).
 *
 * A pattern is artwork: a few plain shapes inside a cell [0, w] × [0, h] in
 * *tile space*. A fill that carries one (`fill.pattern`) draws that cell
 * over and over, at every whole multiple of (w, h), placed by the pattern's
 * `transform` (tile space → document), and clipped to the shape. Each tile
 * is clipped to its cell, as SVG and PDF patterns are, so the three agree.
 *
 * The transform starts as a plain scale about the drawing's origin, so two
 * shapes with the same pattern line up where they meet. Moving, scaling or
 * turning the shape takes the pattern along (`affinePathSpec` composes the
 * map, as it does for gradients); the Pattern options set its scale, angle
 * and offset on their own.
 *
 * The fill keeps its own copy of the artwork, as brush strokes do: a shape
 * draws the same when pasted into another drawing, and an older build that
 * drops the field fills with `fill.color`. The drawing's pattern list
 * (`PaintEngine.fillPatterns`) is only for picking.
 */

/** A pattern in a list (the drawing's, or the built-ins): no placement. */
export type PatternDef = Omit<PathPattern, 'transform'>;

export const MAX_PATTERN_SHAPES = 64;
export const MAX_PATTERN_ANCHORS = 4000;
/** Tiles one fill draws; past this it is drawn in its colour. */
export const MAX_PATTERN_TILES = 4000;
/** Tiles × shapes one fill draws (the canvas cost). */
export const MAX_PATTERN_DRAWS = 40000;
export const PATTERN_SCALE_MIN = 0.05;
export const PATTERN_SCALE_MAX = 20;

const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined;

const finiteAffine = (t: unknown): t is Affine => {
  if (!t || typeof t !== 'object') return false;
  const m = t as Record<string, unknown>;
  return ['a', 'b', 'c', 'd', 'e', 'f'].every((k) => typeof m[k] === 'number' && Number.isFinite(m[k] as number));
};

/** Does this fill draw a pattern? */
export function hasPattern(f: PathFillStyle | undefined): f is PathFillStyle & { pattern: PathPattern } {
  const p = f?.pattern;
  return !!p && Array.isArray(p.shapes) && p.shapes.length > 0 && p.w > 0 && p.h > 0 && finiteAffine(p.transform) && Math.abs(p.transform.a * p.transform.d - p.transform.b * p.transform.c) > 1e-12;
}

/** Does the shape, or any fill in its stack, draw a pattern? */
export function anyPattern(spec: PathSpec): boolean {
  return hasPattern(spec.fill) || !!spec.appearance?.some((e) => e.kind === 'fill' && hasPattern(e.fill));
}

/** A pattern's shapes, cleaned to plain single-paint shapes: no nested
 *  patterns, brushes or marks. Empty when none is usable. */
function cleanShapes(raw: unknown): PathSpec[] {
  if (!Array.isArray(raw)) return [];
  let anchors = 0;
  const out: PathSpec[] = [];
  for (const s of raw.slice(0, MAX_PATTERN_SHAPES)) {
    if (!s || typeof s !== 'object' || !Array.isArray((s as PathSpec).subpaths)) continue;
    const spec = s as PathSpec;
    anchors += spec.subpaths.reduce((n, sp) => n + (Array.isArray(sp?.anchors) ? sp.anchors.length : 0), 0);
    if (anchors > MAX_PATTERN_ANCHORS) break;
    const shape: PathSpec = { subpaths: spec.subpaths };
    if (spec.fill) {
      const { pattern: _p, swatch: _s, ...fill } = spec.fill;
      void _p;
      void _s;
      shape.fill = fill;
    }
    if (spec.stroke) {
      const { art: _a, startHead: _sh, endHead: _eh, widths: _w, brush: _b, swatch: _sw, ...rest } = spec.stroke;
      void _a;
      void _sh;
      void _eh;
      void _w;
      void _b;
      void _sw;
      shape.stroke = { ...rest, kind: 'plain' };
    }
    if (spec.fillRule) shape.fillRule = spec.fillRule;
    if (shape.fill || shape.stroke) out.push(shape);
  }
  return out;
}

/** A stored pattern (a list entry), cleaned: null when it is not one. */
export function sanitizePatternDef(raw: unknown): PatternDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const w = num(r.w, 0, 1e6);
  const h = num(r.h, 0, 1e6);
  if (!w || !h) return null;
  const shapes = cleanShapes(r.shapes);
  if (!shapes.length) return null;
  const out: PatternDef = {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 64) : 'pattern',
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 64) : 'Pattern',
    shapes,
    w,
    h,
  };
  if (r.colorize === 'tint') out.colorize = 'tint';
  return out;
}

/** A fill's pattern, cleaned: null when it is not one. */
export function sanitizePathPattern(raw: unknown): PathPattern | null {
  const def = sanitizePatternDef(raw);
  const t = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).transform : undefined;
  if (!def || !finiteAffine(t)) return null;
  return { ...def, transform: { a: t.a, b: t.b, c: t.c, d: t.d, e: t.e, f: t.f } };
}

/** A clean pattern list (the drawing's), ids unique. */
export function sanitizePatternList(raw: unknown): PatternDef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PatternDef[] = [];
  for (const r of raw) {
    const p = sanitizePatternDef(r);
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

/**
 * A pattern from shapes (New Pattern from the selection): the shapes' own
 * paint parts moved into the cell, which is their box (half of each stroke
 * included) plus `gap` on the right and below. Null when nothing has an area.
 */
export function patternFromShapes(parts: readonly PathSpec[], name: string, id: string, gap = 0): PatternDef | null {
  const plain = parts.filter((p) => (p.fill && p.fill.opacity > 0) || (p.stroke && p.stroke.kind === 'plain' && p.stroke.size > 0 && p.stroke.opacity > 0));
  const box = shapesBox(plain);
  if (!box) return null;
  const m: Affine = { a: 1, b: 0, c: 0, d: 1, e: -box.x, f: -box.y };
  const shapes = plain.map((p) => {
    const moved = affinePathSpec({ subpaths: p.subpaths, ...(p.fill ? { fill: p.fill } : {}), ...(p.stroke ? { stroke: p.stroke } : {}) }, m);
    return p.fillRule ? { ...moved, fillRule: p.fillRule } : moved;
  });
  const g = Math.max(0, gap);
  return sanitizePatternDef({ id, name, shapes, w: box.w + g, h: box.h + g });
}

// ── Placement ──

export interface PatternPlacement {
  /** Tile size multiplier (1 = the artwork's own size). */
  scale: number;
  /** Degrees, clockwise on screen (y down). */
  angle: number;
  /** Where the tile grid's origin sits, in document px. */
  x: number;
  y: number;
}

/** A transform's scale, angle and offset (a skewed map reads as its mean scale). */
export function placementOf(t: Affine): PatternPlacement {
  const scale = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c));
  const angle = (Math.atan2(t.b, t.a) * 180) / Math.PI;
  return { scale, angle: Math.abs(angle) < 1e-9 ? 0 : angle, x: t.e, y: t.f };
}

/** The transform for a placement. A mirrored map stays mirrored. */
export function placementTransform(p: PatternPlacement, mirrored = false): Affine {
  const s = Math.max(PATTERN_SCALE_MIN, Math.min(PATTERN_SCALE_MAX, p.scale));
  const r = (p.angle * Math.PI) / 180;
  const cos = Math.cos(r) * s;
  const sin = Math.sin(r) * s;
  const k = mirrored ? -1 : 1;
  return { a: cos, b: sin, c: -sin * k, d: cos * k, e: p.x, f: p.y };
}

/** A fill with its pattern placed anew (scale / angle / offset patched). */
export function withPlacement(f: PathFillStyle & { pattern: PathPattern }, patch: Partial<PatternPlacement>): PathFillStyle {
  const t = f.pattern.transform;
  const mirrored = t.a * t.d - t.b * t.c < 0;
  const p = { ...placementOf(t), ...patch };
  return { ...f, pattern: { ...f.pattern, transform: placementTransform(p, mirrored) } };
}

/**
 * The fill with `def` as its pattern. A fill that already had a pattern keeps
 * its placement; a new one starts at scale 1 on the drawing's origin. The
 * colour and opacity are kept (a new fill takes `color`).
 */
export function withPatternFill(spec: PathSpec, def: PatternDef, color: [number, number, number]): PathSpec {
  const old = spec.fill;
  const transform: Affine = hasPattern(old) ? { ...old.pattern.transform } : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const { gradient: _g, pattern: _p, ...base } = old ?? { color, opacity: spec.stroke?.opacity ?? 1 };
  void _g;
  void _p;
  const copy = JSON.parse(JSON.stringify(def)) as PatternDef;
  return { ...spec, fill: { ...base, color: [...base.color] as [number, number, number], pattern: { ...copy, transform } } };
}

// ── Tiles ──

export interface TileRange {
  i0: number;
  i1: number;
  j0: number;
  j1: number;
  count: number;
}

/**
 * The tiles whose cells can touch `box` (document px): every (i, j) with
 * cell [i·w, (i+1)·w] × [j·h, (j+1)·h] in tile space. Null when the
 * transform cannot be inverted or there are more than MAX_PATTERN_TILES.
 */
export function tileRange(p: PathPattern, box: { x: number; y: number; width: number; height: number }): TileRange | null {
  const inv = invertAffine(p.transform);
  if (!inv) return null;
  let u0 = Infinity;
  let v0 = Infinity;
  let u1 = -Infinity;
  let v1 = -Infinity;
  for (const [x, y] of [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ]) {
    const u = inv.a * x + inv.c * y + inv.e;
    const v = inv.b * x + inv.d * y + inv.f;
    u0 = Math.min(u0, u);
    v0 = Math.min(v0, v);
    u1 = Math.max(u1, u);
    v1 = Math.max(v1, v);
  }
  const i0 = Math.floor(u0 / p.w);
  const i1 = Math.floor(u1 / p.w);
  const j0 = Math.floor(v0 / p.h);
  const j1 = Math.floor(v1 / p.h);
  const count = (i1 - i0 + 1) * (j1 - j0 + 1);
  if (!Number.isFinite(count) || count > MAX_PATTERN_TILES) return null;
  return { i0, i1, j0, j1, count };
}

/** The pattern's shapes as drawn: in tints of the fill colour when it tints. */
export function patternArt(p: PathPattern, color: readonly number[]): PathSpec[] {
  const shapes = cleanShapes(p.shapes);
  if (p.colorize !== 'tint') return shapes;
  const to: [number, number, number] = [color[0], color[1], color[2]];
  return shapes.map((s) => recolour(s, to));
}

/** Tile (i, j)'s map: tile space → document. */
export function tileTransform(p: PathPattern, i: number, j: number): Affine {
  return composeAffine(p.transform, { a: 1, b: 0, c: 0, d: 1, e: i * p.w, f: j * p.h });
}

/** Tile (i, j)'s cell corners in document px. */
export function tileCell(p: PathPattern, i: number, j: number): Pt[] {
  const m = tileTransform(p, i, j);
  const at = (u: number, v: number): Pt => ({ x: m.a * u + m.c * v + m.e, y: m.b * u + m.d * v + m.f });
  return [at(0, 0), at(p.w, 0), at(p.w, p.h), at(0, p.h)];
}

/**
 * Every tile of a fill that can touch `box`: its cell and its shapes, in
 * document px (for PDF and Expand). Null past the tile limits.
 */
export function patternTiles(f: PathFillStyle & { pattern: PathPattern }, box: { x: number; y: number; width: number; height: number }): { cell: Pt[]; shapes: PathSpec[] }[] | null {
  const p = f.pattern;
  const r = tileRange(p, box);
  const art = patternArt(p, f.color);
  if (!r || !art.length || r.count * art.length > MAX_PATTERN_DRAWS) return null;
  const out: { cell: Pt[]; shapes: PathSpec[] }[] = [];
  for (let j = r.j0; j <= r.j1; j++) {
    for (let i = r.i0; i <= r.i1; i++) {
      const m = tileTransform(p, i, j);
      out.push({ cell: tileCell(p, i, j), shapes: art.map((s) => affinePathSpec(JSON.parse(JSON.stringify(s)) as PathSpec, m)) });
    }
  }
  return out;
}

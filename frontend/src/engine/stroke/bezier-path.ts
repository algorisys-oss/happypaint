import type { SymbolLink } from '../vector/symbols';
import { affineEffects } from '../vector/effects';
// Live corners (v0.247.0): bounds and area contours use the rounded outline.
// A cycle (live-corners → round-corners → here) used only at call time.
import { geometryOf } from '../vector/live-corners';
/**
 * bezier-path — pure cubic-bezier path geometry for the Pen / Path tool
 * (vector "object" layer kind #2, after Text). Phase 1: framework-agnostic
 * geometry only — no GL, no UI, no store. Ported from the sibling app **yappy**'s
 * production-proven path tool (`utils/types.ts`, `curve-fit.ts`,
 * `tool-handlers/pen-path-handler.ts`, `tool-handlers/selection-handler.ts`),
 * adapted to operate on the anchor model directly (we rasterize through the brush
 * engine instead of emitting SVG, so we never build SVG path-command strings).
 *
 * Anchors are in **document space**. Handles are stored as **relative offsets**
 * from their anchor; an absent handle on a side ⇒ that side is straight. A
 * `smooth` anchor keeps the two handles collinear mirrors (`in = -out`); a
 * `corner` anchor lets them move independently.
 */

export interface Pt {
  x: number;
  y: number;
}

/** One editable anchor (cf. yappy `PathAnchor`, types.ts:45-53). */

export interface PathAnchor {
  x: number;
  y: number;
  /** In-handle, relative to the anchor. Absent ⇒ straight segment into here. */
  inX?: number;
  inY?: number;
  /** Out-handle, relative to the anchor. Absent ⇒ straight segment out of here. */
  outX?: number;
  outY?: number;
  kind: 'corner' | 'smooth';
  /** Live corner (v0.247.0, engine/vector/live-corners.ts): this corner is
   *  drawn rounded with this radius (document px). The point itself stays
   *  sharp; absent = a sharp corner. */
  radius?: number;
}

/** One subpath — an ordered anchor list + a closed flag (islands/holes). */
export interface Subpath {
  anchors: PathAnchor[];
  closed: boolean;
}

/** Line ends of a plain stroke (SVG `stroke-linecap`). */
export type StrokeCap = 'butt' | 'round' | 'square';
/** Corners of a plain stroke (SVG `stroke-linejoin`). */
export type StrokeJoin = 'miter' | 'round' | 'bevel';

/**
 * How a path's outline is stroked. Two kinds (docs/pro-vector-roadmap.md):
 * - `brush` (the default, and every path made before v0.218.0): a snapshot of
 *   the brush at commit time, drawn through the brush engine — the textured
 *   nib, the painterly look.
 * - `plain`: an exact vector stroke — width, caps, joins, dashes — drawn by
 *   `engine/vector/vector-paths.ts`, crisp at any zoom, as SVG and Illustrator
 *   draw it. `brushId` is kept but unused.
 */
export interface PathStrokeStyle {
  /** Absent ⇒ 'brush' (older paths). */
  kind?: 'brush' | 'plain';
  /** Brush preset id (the textured nib/grain comes from the preset). Since
   *  v0.241.26 a label: `brush` decides how it draws (path-brush.ts). */
  brushId: string;
  /** Brush strokes: the brush the path was drawn with, copied when it was
   *  made (v0.241.26, path-brush.ts). Absent on paths saved before, which are
   *  frozen when opened to the brush they were drawn with (getPreset). */
  brush?: import('../brush/brush-presets').BrushSettings;
  /** Stroke size in document px (a plain stroke's width). */
  size: number;
  /** Plain only. Absent ⇒ 'round' (what a round brush nib looks like). */
  cap?: StrokeCap;
  /** Plain only. Absent ⇒ 'round'. */
  join?: StrokeJoin;
  /** Plain only: SVG `stroke-miterlimit`. Absent ⇒ 4 (SVG's default). */
  miterLimit?: number;
  /** Plain only: dash and gap lengths in document px (SVG
   *  `stroke-dasharray`). Absent or empty ⇒ solid. */
  dash?: number[];
  /** Plain only: a width profile (v0.248.0, the Width tool;
   *  engine/vector/stroke-width.ts) — points along each subpath (t 0..1)
   *  with a width multiplier. Absent ⇒ an even stroke, as before. */
  widths?: { t: number; w: number }[];
  /** Plain only (v0.265.0; engine/vector/art-brush.ts): an art, scatter or
   *  pattern brush — the stroke draws this artwork along the path instead
   *  of a line, sized by `size`. A copy, so the shape draws the same in any
   *  drawing. Absent ⇒ a line, as before; an older build draws the line. */
  art?: import('../vector/art-brush').StrokeArt;
  /** Plain only (v0.254.0; engine/vector/arrowheads.ts): heads at the start
   *  and end of each open subpath. Absent ⇒ none, as before. */
  startHead?: import('../vector/arrowheads').ArrowHead;
  endHead?: import('../vector/arrowheads').ArrowHead;
  /** Brush only (v0.253.0): the pen pressure the Pencil recorded — points
   *  along each subpath (t 0..1 of its length) with the pressure there
   *  (p 0..1), fed to the brush as it re-strokes the path. Absent ⇒ full
   *  pressure all along, as every Brush path drew before. */
  pressure?: { t: number; p: number }[];
  /** Straight RGB 0..1. */
  color: [number, number, number];
  /** Stroke opacity 0..1. */
  opacity: number;
  /**
   * Brush RNG seed, fixed when the path is made (round 21). Without it every
   * re-rasterize (an anchor drag, a transform) drew a fresh seed, so a
   * jittered brush changed its look each time the path was touched. Absent on
   * older paths, which then use a fixed default: stable from here on.
   */
  seed?: number;
  /** Linked to this global swatch (v0.245.0, engine/vector/global-swatches.ts).
   *  `color` still holds the colour: rendering never reads the link. */
  swatch?: string;
}

/** How a closed path is filled: a solid colour, or a gradient. Absent ⇒ no fill. */
export interface PathFillStyle {
  /** Straight RGB 0..1. With a gradient, its first stop (what an app that
   *  does not read gradients shows, and what Solid goes back to). */
  color: [number, number, number];
  /** The whole fill's opacity (a gradient's stops carry their own too). */
  opacity: number;
  gradient?: PathGradient;
  /** A pattern fill (v0.266.0, engine/vector/pattern-fill.ts): artwork tiled
   *  across the shape. `color` still holds a colour (what an app that does
   *  not read patterns shows, and what tints the pattern). */
  pattern?: PathPattern;
  /** A freeform gradient or a gradient mesh (v0.268.0,
   *  engine/vector/color-field.ts): colours at points, blended smoothly.
   *  `color` still holds a colour (what an app that does not read fields
   *  shows, and what Solid goes back to). */
  field?: PathColorField;
  /** Linked to this global swatch (v0.245.0, engine/vector/global-swatches.ts).
   *  `color` still holds the colour: rendering never reads the link. */
  swatch?: string;
}

/**
 * A pattern fill's tile (v0.266.0): plain shapes in *tile space*, inside the
 * cell [0, w] × [0, h], repeated across the plane by whole multiples of w
 * and h and placed by `transform` (tile space → document), as SVG's
 * patternTransform. Each tile is clipped to its cell, as SVG and PDF
 * patterns are. The shape keeps its own copy (the drawing's pattern list
 * is only for picking).
 */
export interface PathPattern {
  /** The pattern in the drawing's list (or a built-in) it was copied from. */
  id: string;
  name: string;
  shapes: PathSpec[];
  w: number;
  h: number;
  /** 'tint': the artwork in tints of the fill colour (black becomes the
   *  fill colour, white stays white). Absent = its own colours. */
  colorize?: 'tint';
  transform: Affine;
}

/** A colour at a point of a freeform gradient or a gradient mesh. */
export interface FieldPoint {
  /** In field space (see `PathColorField.transform`). */
  x: number;
  y: number;
  /** Straight RGB 0..1. */
  color: [number, number, number];
  /** Absent = 1. */
  opacity?: number;
  /** Freeform only: how far the colour reaches, relative to the others
   *  (0.25 … 4). Absent = 1. */
  spread?: number;
}

/**
 * A colour field fill (v0.268.0, `engine/vector/color-field.ts`), placed like
 * a gradient: its points live in field space and `transform` maps field space
 * to the document, so any affine map of the shape maps the field exactly.
 * - `freeform`: colour points anywhere; every pixel blends them by distance
 *   (Illustrator's freeform gradient, Points mode).
 * - `mesh`: a grid of `(rows + 1) × (cols + 1)` points, row by row, top to
 *   bottom; the grid is a smooth surface through them and colours blend
 *   across each patch (Illustrator's gradient mesh).
 */
export interface PathColorField {
  kind: 'freeform' | 'mesh';
  transform: Affine;
  points: FieldPoint[];
  /** Mesh only: patches down and across (1 … 12). */
  rows?: number;
  cols?: number;
}

/** One colour of a gradient, at `offset` 0..1 along it. */
export interface GradientStop {
  offset: number;
  /** Straight RGB 0..1. */
  color: [number, number, number];
  opacity: number;
  /** Where the colour is halfway to the next stop, as a fraction of the
   *  segment (the Gradient tool's midpoint diamond). Absent = 0.5. */
  mid?: number;
}

/**
 * A gradient fill (`engine/vector/gradient.ts`). It is defined in its own
 * space and placed by `transform` (gradient space → document), the way SVG's
 * gradientTransform works, so any affine map of the shape maps it exactly:
 * linear runs from (0,0) to (1,0) (constant along y); radial is the unit
 * circle about (0,0). Outside 0..1 the end colours continue (SVG "pad").
 */
export interface PathGradient {
  kind: 'linear' | 'radial';
  transform: Affine;
  /** Ascending offsets; at least one. */
  stops: GradientStop[];
  /** Radial only: where t = 0 sits, in gradient space (inside the unit
   *  circle; SVG's fx / fy). Absent = the centre. */
  focal?: Pt;
  /** Beyond 0..1: continue the end colours (pad, the default), mirror
   *  (reflect) or start again (repeat) — SVG's spreadMethod. */
  spread?: 'pad' | 'reflect' | 'repeat';
}

/**
 * A path object: one or more subpaths plus optional stroke/fill style. Plain
 * JSON (serializes like a TextSpec). The layer rasterizes it into its texture
 * for compositing while keeping the spec for re-editing (resolution-independent).
 */
/** Blend modes a shape can take within its layer (v0.260.0): the ones a 2D
 *  canvas, CSS `mix-blend-mode` and PDF `/BM` all have under one meaning. */
export const SHAPE_BLENDS = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
  'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
] as const;
export type ShapeBlend = (typeof SHAPE_BLENDS)[number];

export interface PathSpec {
  subpaths: Subpath[];
  stroke?: PathStrokeStyle;
  fill?: PathFillStyle;
  /**
   * How overlapping contours fill (v0.231.0). Absent = even-odd, which is
   * what every shape did before, so saved drawings render the same. Glyph
   * outlines (Create Outlines) and SVG shapes without a rule are 'nonzero':
   * a contour wound the other way is a hole, one wound the same way adds.
   */
  fillRule?: 'nonzero' | 'evenodd';
  /** More fills and strokes, bottom → top (v0.250.0, the Appearance panel;
   *  `engine/vector/appearance.ts`). Absent = only `fill` and `stroke`, as
   *  before. Everything that draws a shape reads it through `paintsOf`. */
  appearance?: import('../vector/appearance').AppearanceEntry[];
  /** Live effects (v0.251.0; `engine/vector/effects.ts`): Roughen changes
   *  the drawn outline (through `geometryOf`), Drop shadow paints under the
   *  whole shape. Absent = none, as before. */
  effects?: import('../vector/effects').ShapeEffect[];
  /** A connector (v0.254.0; engine/vector/connectors.ts): the shapes its ends
   *  are attached to and how it runs. Absent = an ordinary shape. Its
   *  subpaths always hold the last route. */
  connector?: import('../vector/connectors').ConnectorSpec;
  /** A connector's label (v0.255.0): the id of the connector this shape (the
   *  label text as outlines) rides on. `settleConnectors` keeps it beside the
   *  line at the connector's `label.at`. Absent = an ordinary shape; an older
   *  version of the app shows it as a plain shape where it was. */
  labelFor?: string;
  /** Glue points the user added (v0.255.0): extra places a connector can
   *  attach, each a point on the outline (subpath, segment, its t), so they
   *  follow anything done to the shape. Absent = none. */
  glue?: { sub: number; seg: number; t: number }[];
  /** The whole shape's opacity, 0–1 (v0.260.0, Phase 2b; user approved the
   *  field 2026-12-27). Fill, strokes, arrowheads and shadow are drawn
   *  together, then put down at this opacity, so their overlaps do not show
   *  darker. Absent = 1, as every shape before it. */
  opacity?: number;
  /** How the whole shape blends with the shapes below it on its layer
   *  (v0.260.0). Absent = normal, as before. A layer is drawn on its own, so
   *  a shape blends with its own layer only; the layer's blend mode blends
   *  with the layers below. */
  blend?: ShapeBlend;
  /** A step of a blend (v0.262.0, engine/vector/blend.ts): made from the
   *  ends by `settleBlends`, never edited on its own. Absent = an ordinary
   *  shape; an older version of the app shows it as a plain shape. */
  blendStep?: import('../vector/blend').BlendStepMark;
  /** A copy of a repeat (v0.264.0, engine/vector/repeat.ts): made from the
   *  sources by `settleRepeats`, never edited on its own. Absent = an
   *  ordinary shape; an older version of the app shows it as a plain shape. */
  repeatCopy?: import('../vector/repeat').RepeatCopyMark;
  /** A coloured area of a Live Paint group (v0.269.0, engine/vector/
   *  live-paint.ts): made from the lines by `settleLivePaint`; its paint is
   *  the area's colour. Absent = an ordinary shape; an older version of the
   *  app shows it as a plain filled shape. */
  livePaintFace?: import('../vector/live-paint').LivePaintFaceMark;
  /** A face of a 3D solid (v0.271.0, engine/vector/solid3d.ts): made from
   *  the profile by `settleSolids`, never edited on its own. Absent = an
   *  ordinary shape; an older version of the app shows it as a plain shape. */
  solidFace?: import('../vector/solid3d').SolidFaceMark;
  /** Hidden from the Layers panel (v0.239.7): not drawn, not exported. */
  hidden?: boolean;
  /** Locked from the Layers panel: not selectable on the canvas. */
  locked?: boolean;
  /** A part of a symbol instance (`engine/vector/symbols.ts`). */
  symbol?: SymbolLink;
  /** A stable id, given when something links to the shape (type on a path,
   *  v0.228.6). Copies of the shape do not carry it. */
  id?: string;
  /** Keyframed motion (v0.276.0, engine/anim/shape-pose.ts): how the shape
   *  moves over an animation, inside its group. The shape itself stays where
   *  it was drawn. Absent = it does not move; an older version of the app
   *  shows it there. */
  motion?: import('../anim/motion').AnimMotion;
}

// ── Cubic segment helpers ──

/** The four control points of the cubic between consecutive anchors `a`→`b`
 *  (an absent handle collapses to its endpoint, making the side straight). */
export function segmentControls(a: PathAnchor, b: PathAnchor): [Pt, Pt, Pt, Pt] {
  return [
    { x: a.x, y: a.y },
    { x: a.x + (a.outX ?? 0), y: a.y + (a.outY ?? 0) },
    { x: b.x + (b.inX ?? 0), y: b.y + (b.inY ?? 0) },
    { x: b.x, y: b.y },
  ];
}

/** True when the `a`→`b` segment carries any handle (i.e. it's curved). */
export function segmentIsCurved(a: PathAnchor, b: PathAnchor): boolean {
  return a.outX !== undefined || a.outY !== undefined || b.inX !== undefined || b.inY !== undefined;
}

/** Cubic Bézier point at parameter `t` (0..1). */
export function cubicAt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** Cheap length estimate (chord + control-net, averaged) — for adaptive
 *  flattening + even stamp spacing (cf. yappy path-utils length estimate). */
export function segmentLength(p0: Pt, p1: Pt, p2: Pt, p3: Pt): number {
  const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const net =
    Math.hypot(p1.x - p0.x, p1.y - p0.y) +
    Math.hypot(p2.x - p1.x, p2.y - p1.y) +
    Math.hypot(p3.x - p2.x, p3.y - p2.y);
  return (chord + net) / 2;
}

/**
 * Flatten a subpath into a polyline (document space) for the brush engine to
 * re-stroke. Each curved segment is sampled into ~`length/step` points; straight
 * segments emit just their endpoint. The brush sampler resamples to dab spacing,
 * so `step` only needs to be fine enough to capture the curve shape.
 */
export function flattenSubpath(sub: Subpath, step = 4): Pt[] {
  const A = sub.anchors;
  const n = A.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: A[0].x, y: A[0].y }];
  const out: Pt[] = [{ x: A[0].x, y: A[0].y }];
  const segCount = sub.closed ? n : n - 1;
  for (let s = 0; s < segCount; s++) {
    const a = A[s];
    const b = A[(s + 1) % n];
    const [p0, p1, p2, p3] = segmentControls(a, b);
    if (!segmentIsCurved(a, b)) {
      out.push({ x: b.x, y: b.y });
      continue;
    }
    const steps = Math.max(2, Math.min(96, Math.ceil(segmentLength(p0, p1, p2, p3) / step)));
    for (let k = 1; k <= steps; k++) out.push(cubicAt(p0, p1, p2, p3, k / steps));
  }
  return out;
}

// ── Handle constrain — the "clock method" (yappy pen-path-handler.ts:34-40) ──

/** Quantize a handle vector to the nearest 45° (12/3/6/9 o'clock + diagonals),
 *  preserving its length. Shift-while-dragging / second-finger / on-screen toggle. */
export function constrainHandleVec(dx: number, dy: number): Pt {
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: dx, y: dy };
  const step = Math.PI / 4;
  const ang = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: Math.cos(ang) * len, y: Math.sin(ang) * len };
}

// ── Curvature tool fitter (yappy curve-fit.ts) ──

/** Smooth anchors (with Bézier handles) passing THROUGH `points` — a
 *  Catmull-Rom→Bézier conversion (handle length = neighbour chord / 6).
 *  `closed` wraps the tangents. Verbatim port of yappy `catmullRomAnchors`. */
export function catmullRomAnchors(points: Pt[], closed = false): PathAnchor[] {
  const n = points.length;
  if (n < 2) return points.map((p) => ({ x: p.x, y: p.y, kind: 'corner' as const }));
  const at = (i: number): Pt => {
    if (closed) return points[((i % n) + n) % n];
    return points[Math.max(0, Math.min(n - 1, i))];
  };
  const anchors: PathAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = at(i - 1);
    const next = at(i + 1);
    const tx = (next.x - prev.x) / 6;
    const ty = (next.y - prev.y) / 6;
    const isEnd = !closed && (i === 0 || i === n - 1);
    anchors.push({
      x: p.x,
      y: p.y,
      inX: -tx,
      inY: -ty,
      outX: tx,
      outY: ty,
      kind: isEnd && tx === 0 && ty === 0 ? 'corner' : 'smooth',
    });
  }
  return anchors;
}

// ── Edit ops (pure: take anchors/subpath, return a new copy) ──

/** Move anchor `i` to (x,y); its relative handles travel with it automatically. */
export function moveAnchor(anchors: PathAnchor[], i: number, x: number, y: number): PathAnchor[] {
  const out = anchors.map((p) => ({ ...p }));
  out[i] = { ...out[i], x, y };
  return out;
}

/** Set anchor `i`'s in/out handle (relative offset). A smooth anchor mirrors the
 *  partner handle (collinear, equal length) — yappy's smooth invariant. */
export function setHandle(
  anchors: PathAnchor[],
  i: number,
  side: 'in' | 'out',
  hx: number,
  hy: number,
): PathAnchor[] {
  const out = anchors.map((p) => ({ ...p }));
  const a = out[i];
  if (side === 'out') {
    a.outX = hx;
    a.outY = hy;
    if (a.kind === 'smooth') {
      a.inX = -hx;
      a.inY = -hy;
    }
  } else {
    a.inX = hx;
    a.inY = hy;
    if (a.kind === 'smooth') {
      a.outX = -hx;
      a.outY = -hy;
    }
  }
  return out;
}

/** Drop anchor `i`'s out-handle and make it a corner, keeping the in-handle —
 *  Photoshop's Alt+click on the anchor just drawn, so the next segment leaves
 *  it straight instead of continuing the curve. */
export function cutOutHandle(anchors: PathAnchor[], i: number): PathAnchor[] {
  if (!anchors[i]) return anchors;
  const out = anchors.map((p) => ({ ...p }));
  delete out[i].outX;
  delete out[i].outY;
  out[i].kind = 'corner';
  return out;
}

/** Set anchor `i`'s out-handle alone (a corner: the in-handle is not mirrored)
 *  — Photoshop's Alt+drag, aiming the next segment without bending the last. */
export function setOutHandleOnly(anchors: PathAnchor[], i: number, hx: number, hy: number): PathAnchor[] {
  if (!anchors[i]) return anchors;
  const out = anchors.map((p) => ({ ...p }));
  out[i].outX = hx;
  out[i].outY = hy;
  out[i].kind = 'corner';
  return out;
}

/** Convert anchor `i` corner↔smooth. Smoothing derives collinear handles from
 *  the neighbour tangent (⅓ of each adjacent chord); corner-ing drops handles.
 *  Port of yappy `convertPathAnchor` (neighbours wrap modulo n). */
export function toggleAnchorKind(anchors: PathAnchor[], i: number): PathAnchor[] {
  const out = anchors.map((p) => ({ ...p }));
  const a = out[i];
  const n = out.length;
  if (a.kind === 'smooth') {
    delete a.inX;
    delete a.inY;
    delete a.outX;
    delete a.outY;
    a.kind = 'corner';
  } else {
    const prev = out[(i - 1 + n) % n];
    const next = out[(i + 1) % n];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const dOut = Math.hypot(next.x - a.x, next.y - a.y) / 3 || 20;
    const dIn = Math.hypot(a.x - prev.x, a.y - prev.y) / 3 || 20;
    a.outX = tx * dOut;
    a.outY = ty * dOut;
    a.inX = -tx * dIn;
    a.inY = -ty * dIn;
    a.kind = 'smooth';
  }
  return out;
}

/** Append an anchor to a subpath. */
export function addAnchor(sub: Subpath, anchor: PathAnchor): Subpath {
  return { ...sub, anchors: [...sub.anchors, anchor] };
}

/** Mark a subpath closed. */
export function closeSubpath(sub: Subpath): Subpath {
  return { ...sub, anchors: sub.anchors.map((p) => ({ ...p })), closed: true };
}

/** Delete anchor `i` (no-op if the subpath would drop below 2 anchors). */
export function deleteAnchor(sub: Subpath, i: number): Subpath {
  if (sub.anchors.length <= 2 || i < 0 || i >= sub.anchors.length) return sub;
  const anchors = sub.anchors.slice();
  anchors.splice(i, 1);
  return { ...sub, anchors };
}

/** Nearest segment + parameter `t` to a document point, or null beyond `tol`.
 *  Port of yappy `findClosestPathSegment` (single subpath, doc space). */
export function closestSegment(
  sub: Subpath,
  x: number,
  y: number,
  tol: number,
): { seg: number; t: number; dist: number } | null {
  const A = sub.anchors;
  const n = A.length;
  if (n < 2) return null;
  const segCount = sub.closed ? n : n - 1;
  const N = 24;
  let best: { seg: number; t: number; dist: number } | null = null;
  for (let s = 0; s < segCount; s++) {
    const [p0, p1, p2, p3] = segmentControls(A[s], A[(s + 1) % n]);
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const p = cubicAt(p0, p1, p2, p3, t);
      const d = Math.hypot(p.x - x, p.y - y);
      if (!best || d < best.dist) best = { seg: s, t, dist: d };
    }
  }
  if (!best || best.dist > tol) return null;
  // Refine inside the best sample's cell (golden section): the samples alone
  // put an inserted point up to 1/48 of a segment from the click (v0.243.0).
  const [p0, p1, p2, p3] = segmentControls(A[best.seg], A[(best.seg + 1) % n]);
  const distAt = (t: number) => {
    const p = cubicAt(p0, p1, p2, p3, t);
    return Math.hypot(p.x - x, p.y - y);
  };
  const g = (Math.sqrt(5) - 1) / 2;
  let lo = Math.max(0, best.t - 1 / N);
  let hi = Math.min(1, best.t + 1 / N);
  for (let i = 0; i < 30 && hi - lo > 1e-9; i++) {
    const c = hi - g * (hi - lo);
    const d = lo + g * (hi - lo);
    if (distAt(c) < distAt(d)) hi = d;
    else lo = c;
  }
  const t = (lo + hi) / 2;
  const dist = distAt(t);
  return dist < best.dist ? { seg: best.seg, t, dist } : best;
}

/** Insert an anchor on segment `seg` at parameter `t`, preserving the curve via
 *  a de Casteljau split (straight segments stay straight as a corner anchor).
 *  Port of yappy `insertPathAnchorAt`. */
export function insertAnchorAtSegment(sub: Subpath, seg: number, t: number): Subpath {
  const anchors = sub.anchors.map((p) => ({ ...p }));
  const n = anchors.length;
  const a = anchors[seg];
  const b = anchors[(seg + 1) % n];
  const lerp = (px: number, py: number, qx: number, qy: number): Pt => ({
    x: px + (qx - px) * t,
    y: py + (qy - py) * t,
  });
  let na: PathAnchor;
  if (!segmentIsCurved(a, b)) {
    // `t` is a parameter of the segment's cubic (closestSegment's), and a
    // straight segment's cubic has its handles collapsed onto the ends, so
    // it is at 3t² − 2t³ of the way along, not t (v0.243.0: an Alt+click
    // a third of the way along added the point a quarter further on).
    const u = t * t * (3 - 2 * t);
    const m = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    na = { x: m.x, y: m.y, kind: 'corner' };
  } else {
    const [p0, p1, p2, p3] = segmentControls(a, b);
    const A1 = lerp(p0.x, p0.y, p1.x, p1.y);
    const B1 = lerp(p1.x, p1.y, p2.x, p2.y);
    const C1 = lerp(p2.x, p2.y, p3.x, p3.y);
    const D1 = lerp(A1.x, A1.y, B1.x, B1.y);
    const E1 = lerp(B1.x, B1.y, C1.x, C1.y);
    const F = lerp(D1.x, D1.y, E1.x, E1.y); // split point on the curve
    // Retract the neighbours' handles to the split tangents.
    a.outX = A1.x - a.x;
    a.outY = A1.y - a.y;
    b.inX = C1.x - b.x;
    b.inY = C1.y - b.y;
    na = { x: F.x, y: F.y, inX: D1.x - F.x, inY: D1.y - F.y, outX: E1.x - F.x, outY: E1.y - F.y, kind: 'smooth' };
  }
  anchors.splice(seg + 1, 0, na);
  return { ...sub, anchors };
}

// ── Path operations (round 21: Photoshop's path menu) ──

/** Axis-aligned bounds of every subpath (flattened), padded by half the stroke
 *  width so a stroked path's box encloses its paint; null when empty. */
export function pathSpecsBounds(specs: PathSpec[]): { x: number; y: number; width: number; height: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const spec of specs) {
    // A width profile (v0.248.0) reaches its widest point's half-width; an
    // appearance stack (v0.250.0) its widest stroke.
    let pad = 0;
    for (const s of [spec.stroke, ...(spec.appearance ?? []).map((e) => (e.kind === 'stroke' ? e.stroke : undefined))]) {
      if (!s) continue;
      const ws = s.kind === 'plain' ? s.widths : undefined;
      const mul = ws?.length ? Math.min(20, Math.max(0, ...ws.map((w) => (Number.isFinite(w.w) ? w.w : 0)))) : 1;
      pad = Math.max(pad, (s.size / 2) * mul);
    }
    for (const sub of geometryOf(spec)) {
      for (const p of flattenSubpath(sub, 4)) {
        minX = Math.min(minX, p.x - pad);
        minY = Math.min(minY, p.y - pad);
        maxX = Math.max(maxX, p.x + pad);
        maxY = Math.max(maxY, p.y + pad);
      }
    }
  }
  if (!(maxX >= minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * A 2D affine map: x' = a·x + c·y + e, y' = b·x + d·y + f (canvas `setTransform`
 * order).
 */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/**
 * Map a path through an affine transform — Free Transform Path, and the Move
 * tool on a path layer. Anchors take the whole map; handles are anchor-relative
 * vectors, so they take only the linear part. A path can take ANY affine map
 * exactly (a bezier's control points transform with it), so unlike text a
 * non-uniform scale or a mirror stays editable. The stroke width follows the
 * area scale, √|det|.
 */
export function affinePathSpec(spec: PathSpec, m: Affine): PathSpec {
  const lin = (x: number, y: number): Pt => ({ x: m.a * x + m.c * y, y: m.b * x + m.d * y });
  const subpaths = spec.subpaths.map((sub) => ({
    closed: sub.closed,
    anchors: sub.anchors.map((a) => {
      const p = lin(a.x, a.y);
      const out: PathAnchor = { x: p.x + m.e, y: p.y + m.f, kind: a.kind };
      // A live corner scales with the shape, as the stroke width does.
      if (a.radius !== undefined) out.radius = a.radius * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
      if (a.inX !== undefined || a.inY !== undefined) {
        const h = lin(a.inX ?? 0, a.inY ?? 0);
        out.inX = h.x;
        out.inY = h.y;
      }
      if (a.outX !== undefined || a.outY !== undefined) {
        const h = lin(a.outX ?? 0, a.outY ?? 0);
        out.outX = h.x;
        out.outY = h.y;
      }
      return out;
    }),
  }));
  const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  const mapStroke = (s: PathStrokeStyle): PathStrokeStyle => ({
    ...s,
    color: [...s.color] as [number, number, number],
    size: s.size * k,
    // A head's offset is a length along the line (v0.255.0).
    ...(s.startHead?.offset ? { startHead: { ...s.startHead, offset: s.startHead.offset * k } } : {}),
    ...(s.endHead?.offset ? { endHead: { ...s.endHead, offset: s.endHead.offset * k } } : {}),
    // Dashes are lengths along the line: they scale with it.
    ...(s.dash ? { dash: s.dash.map((d) => d * k) } : {}),
  });
  const mapFill = (f: PathFillStyle): PathFillStyle => ({
    ...f,
    color: [...f.color] as [number, number, number],
    // The gradient rides along: shape space and gradient space take the
    // same map.
    ...(f.gradient
      ? { gradient: { ...f.gradient, transform: composeAffine(m, f.gradient.transform), stops: f.gradient.stops.map((s) => ({ ...s, color: [...s.color] as [number, number, number] })) } }
      : {}),
    // A pattern rides along the same way (v0.266.0).
    ...(f.pattern ? { pattern: { ...f.pattern, transform: composeAffine(m, f.pattern.transform) } } : {}),
    // And a colour field (v0.268.0): its points stay put in field space.
    ...(f.field ? { field: { ...f.field, transform: composeAffine(m, f.field.transform), points: f.field.points.map((p) => ({ ...p, color: [...p.color] as [number, number, number] })) } } : {}),
  });
  return {
    subpaths,
    ...(spec.stroke ? { stroke: mapStroke(spec.stroke) } : {}),
    ...(spec.fill ? { fill: mapFill(spec.fill) } : {}),
    // The appearance stack's paints scale like the shape's own (v0.250.0).
    ...(spec.appearance?.length
      ? { appearance: spec.appearance.map((e) => (e.kind === 'fill' ? { ...e, fill: mapFill(e.fill) } : e.kind === 'stroke' ? { ...e, stroke: mapStroke(e.stroke) } : e)) }
      : {}),
    // Live effects scale with the shape; a shadow's offset turns with it (v0.251.0).
    ...(spec.effects?.length ? { effects: affineEffects(spec.effects, m) } : {}),
    // A symbol instance's placement takes the same map, so the link stays right.
    ...(spec.symbol ? { symbol: { ...spec.symbol, transform: composeAffine(m, spec.symbol.transform) } } : {}),
    // The same shape, moved: text linked to it follows (v0.228.6).
    ...(spec.id ? { id: spec.id } : {}),
    // A connector keeps its links (v0.254.0): its ends are points on its
    // shapes' outlines, which the map carries along.
    // Its label's size scales with it (v0.255.0).
    ...(spec.connector ? { connector: scaledConnector(spec.connector, k) } : {}),
    ...(spec.labelFor ? { labelFor: spec.labelFor } : {}),
    // A blend's step stays a step (v0.263.1: 0.262.0 dropped the mark, so
    // moving a whole blend made every step an end, with new steps between).
    ...(spec.blendStep ? { blendStep: { ...spec.blendStep } } : {}),
    // A repeat's copy stays a copy (v0.264.0).
    ...(spec.repeatCopy ? { repeatCopy: { ...spec.repeatCopy } } : {}),
    // A Live Paint area stays an area (v0.269.0).
    ...(spec.livePaintFace ? { livePaintFace: { ...spec.livePaintFace } } : {}),
    // A solid's face stays a face (v0.271.0).
    ...(spec.solidFace ? { solidFace: { ...spec.solidFace } } : {}),
    ...(spec.glue ? { glue: spec.glue.map((g) => ({ ...g })) } : {}),
    // A map keeps the fill rule (a mirror flips every contour's direction,
    // which non-zero does not care about).
    ...(spec.fillRule ? { fillRule: spec.fillRule } : {}),
    ...(spec.hidden ? { hidden: true } : {}),
    ...(spec.locked ? { locked: true } : {}),
    // The shape's own opacity and blend (v0.260.0) do not change with a map
    // (v0.260.1: 0.260.0 dropped them on every move, size and turn).
    ...(spec.opacity !== undefined ? { opacity: spec.opacity } : {}),
    ...(spec.blend ? { blend: spec.blend } : {}),
    // Its motion goes with it: the point it turns about is a point on the
    // shape. On a route that point stays on the line, and the drawing moves
    // against it (v0.276.0).
    ...(spec.motion ? { motion: pivotedMotion(spec.motion, m) } : {}),
  };
}

function pivotedMotion(motion: NonNullable<PathSpec['motion']>, m: Affine): NonNullable<PathSpec['motion']> {
  if (!motion.pivot || motion.route) return motion;
  const [x, y] = motion.pivot;
  return { ...motion, pivot: [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] };
}

function scaledConnector(c: import('../vector/connectors').ConnectorSpec, k: number): import('../vector/connectors').ConnectorSpec {
  const out = JSON.parse(JSON.stringify(c)) as import('../vector/connectors').ConnectorSpec;
  if (out.label && Math.abs(k - 1) > 1e-12) out.label.size *= k;
  return out;
}

/** `m` after `t`: the map that applies `t`, then `m`. */
export function composeAffine(m: Affine, t: Affine): Affine {
  return {
    a: m.a * t.a + m.c * t.b,
    b: m.b * t.a + m.d * t.b,
    c: m.a * t.c + m.c * t.d,
    d: m.b * t.c + m.d * t.d,
    e: m.a * t.e + m.c * t.f + m.e,
    f: m.b * t.e + m.d * t.f + m.f,
  };
}

/**
 * Every subpath as a closed contour, for the operations that need an area —
 * Make Selection, Fill Path, the vector mask. Photoshop closes an open path
 * with a straight line for these, and so do we; a subpath with fewer than 3
 * distinct points encloses nothing and is skipped.
 */
export function pathAreaContours(specs: PathSpec[]): Pt[][] {
  const out: Pt[][] = [];
  for (const spec of specs) {
    for (const sub of geometryOf(spec)) {
      if (sub.anchors.length < 2) continue;
      const poly = flattenSubpath({ ...sub, closed: true }, 2);
      if (poly.length >= 3) out.push(poly);
    }
  }
  return out;
}

/**
 * Photoshop's "Simulate Pressure" for Stroke Path: a pressure per polyline
 * point that ramps up from the start and back down to the end, so the stroke
 * tapers at both tips like a hand-drawn line. The taper runs over `fraction`
 * of the length at each end (capped at `maxTaper` px so a long path doesn't
 * spend half its length thin), eased with smoothstep, and never quite reaches
 * zero so the tips still mark.
 */
export function simulatedPressure(poly: Pt[], fraction = 0.3, maxTaper = 400, floor = 0.05): number[] {
  const n = poly.length;
  if (n === 0) return [];
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
  const len = cum[n - 1];
  if (len <= 0) return poly.map(() => 1);
  const taper = Math.min(len * fraction, maxTaper);
  const ease = (t: number) => {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  };
  return cum.map((s) => {
    const k = Math.min(ease(s / taper), ease((len - s) / taper));
    return floor + (1 - floor) * k;
  });
}

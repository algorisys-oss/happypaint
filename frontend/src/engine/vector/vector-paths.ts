import { isArtPart } from './art-brush';
import { hasWidths, maxWidthMul, widthRings } from './stroke-width';
import { allStrokes, paintsOf } from './appearance';
import { headReach, isHeadPart, paintGroups } from './arrowheads';
import { jumpedShapes, jumpRadius, jumps } from './connector-jumps';
import { geometryOf } from './live-corners';
import { envelopeOf } from './envelope';
import { puppetOf } from './puppet';
import { roughenPad, shadowOf, withoutShadow, type ShadowEffect } from './effects';
import { linearStops, periodicStops } from './gradient';
import { hasPattern, MAX_PATTERN_DRAWS, patternArt, tileRange, tileTransform } from './pattern-fill';
import { fieldImage, hasField } from './color-field';
import { geometryBox } from './selection-transform';
import {
  segmentControls,
  type PathFillStyle,
  type PathGradient,
  type PathPattern,
  type PathSpec,
  type PathStrokeStyle,
  type StrokeCap,
  type StrokeJoin,
  type Subpath,
} from '../stroke/bezier-path';

/**
 * vector-paths — exact ("plain") vector drawing of path specs, the first step
 * of the vector port (docs/pro-vector-roadmap.md, rendering option C as the
 * stopgap: a 2D canvas draws, the engine uploads).
 *
 * A path's anchors are already cubic Béziers, so a path converts one-to-one to
 * canvas / SVG path commands: no flattening, exact curves, and the browser's
 * own caps, joins, miters and dashes — the same rules as SVG and Illustrator.
 * The same command list becomes the SVG `d` string, so drawing and SVG export
 * share one source.
 *
 * Pure apart from the `PathSink` it draws into (a CanvasRenderingContext2D in
 * the app, a recorder in tests).
 */

export const DEFAULT_CAP: StrokeCap = 'round';
export const DEFAULT_JOIN: StrokeJoin = 'round';
export const DEFAULT_MITER_LIMIT = 4;

/** True for an exact vector stroke (not the textured brush). */
export function isPlainStroke(s: PathStrokeStyle | undefined): boolean {
  return !!s && s.kind === 'plain';
}

/** A spec that draws entirely as vector: its stroke (if any) is plain. A layer
 *  of only these can be re-drawn sharp at any zoom. */
export function isVectorSpec(spec: PathSpec): boolean {
  return !spec.stroke || isPlainStroke(spec.stroke);
}

/** The subset of CanvasRenderingContext2D a path needs. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  closePath(): void;
}

/**
 * Trace subpaths as path commands. A segment with no handles is a straight
 * line; otherwise a cubic. A closed subpath also draws its closing segment
 * (last → first, curved if either end has a handle), then closes, so the join
 * at the first anchor is a real join, not two caps.
 */
export function traceSubpaths(sink: PathSink, subpaths: readonly Subpath[]): void {
  for (const sub of subpaths) {
    const a = sub.anchors;
    if (a.length === 0) continue;
    sink.moveTo(a[0].x, a[0].y);
    const n = sub.closed ? a.length : a.length - 1;
    for (let i = 0; i < n; i++) {
      const from = a[i];
      const to = a[(i + 1) % a.length];
      const straight =
        from.outX === undefined && from.outY === undefined && to.inX === undefined && to.inY === undefined;
      if (straight) sink.lineTo(to.x, to.y);
      else {
        const [, c1, c2, p] = segmentControls(from, to);
        sink.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p.x, p.y);
      }
    }
    if (sub.closed) sink.closePath();
  }
}

/** Round to `digits` decimals and drop trailing zeros (SVG stays small). */
const num = (v: number, digits: number): string => {
  const r = Number(v.toFixed(digits));
  return String(Object.is(r, -0) ? 0 : r);
};

/** Subpaths as an SVG path `d` string (the same commands `traceSubpaths` draws). */
export function subpathsToSvgD(subpaths: readonly Subpath[], digits = 2): string {
  const out: string[] = [];
  const n = (v: number) => num(v, digits);
  traceSubpaths(
    {
      moveTo: (x, y) => out.push(`M${n(x)} ${n(y)}`),
      lineTo: (x, y) => out.push(`L${n(x)} ${n(y)}`),
      bezierCurveTo: (a, b, c, d, x, y) => out.push(`C${n(a)} ${n(b)} ${n(c)} ${n(d)} ${n(x)} ${n(y)}`),
      closePath: () => out.push('Z'),
    },
    subpaths,
  );
  return out.join(' ');
}

/**
 * How far a plain stroke's paint can reach past the path's geometry: half the
 * width, times the miter limit at sharp corners (SVG: a miter extends up to
 * `miterLimit · width/2`), times √2 for square caps (the cap's corner).
 */
export function plainStrokePad(s: PathStrokeStyle): number {
  const half = (Math.max(0, s.size) / 2) * maxWidthMul(s);
  const join = s.join ?? DEFAULT_JOIN;
  const miter = join === 'miter' ? Math.max(1, s.miterLimit ?? DEFAULT_MITER_LIMIT) : 1;
  const cap = (s.cap ?? DEFAULT_CAP) === 'square' ? Math.SQRT2 : 1;
  return half * Math.max(miter, cap);
}

/**
 * A spec's paint bounds in document px, or null when it has no anchors. The
 * box of the anchors and control points contains every cubic (the convex-hull
 * property), so this never clips a curve; it can be a little loose, which only
 * costs a few pixels of canvas. Padded by the stroke reach and 1px of
 * antialiasing.
 */
export function vectorSpecBounds(spec: PathSpec): { x: number; y: number; width: number; height: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  // A distortion (v0.261.0) can take the outline far past its own points:
  // measure the drawn outline, which already has Roughen in it.
  const env = !!envelopeOf(spec) || !!puppetOf(spec);
  for (const sub of env ? geometryOf(spec) : spec.subpaths) {
    for (const a of sub.anchors) {
      add(a.x, a.y);
      if (a.inX !== undefined || a.inY !== undefined) add(a.x + (a.inX ?? 0), a.y + (a.inY ?? 0));
      if (a.outX !== undefined || a.outY !== undefined) add(a.x + (a.outX ?? 0), a.y + (a.outY ?? 0));
    }
  }
  if (!(maxX >= minX)) return null;
  let reach = 0;
  const parts = paintsOf(spec);
  // A brush stroke's artwork (v0.265.0) can reach past the line (a scatter
  // brush, a wide pattern): measure it as drawn.
  for (const part of parts) {
    if (!isArtPart(part)) continue;
    const pad = part.stroke ? plainStrokePad(part.stroke) : 0;
    for (const sub of part.subpaths) {
      for (const an of sub.anchors) {
        add(an.x - pad, an.y - pad);
        add(an.x + pad, an.y + pad);
        if (an.inX !== undefined || an.inY !== undefined) add(an.x + (an.inX ?? 0), an.y + (an.inY ?? 0));
        if (an.outX !== undefined || an.outY !== undefined) add(an.x + (an.outX ?? 0), an.y + (an.outY ?? 0));
      }
    }
  }
  for (const part of parts) if (part.stroke && !isArtPart(part)) reach = Math.max(reach, plainStrokePad(part.stroke));
  // Arrowheads (v0.254.0) reach past the line's end.
  for (const st of allStrokes(spec)) reach = Math.max(reach, headReach(st));
  // A line jump (v0.255.0) bulges out of the line.
  if (jumps(spec)) reach = Math.max(reach, jumpRadius(spec.stroke?.size ?? 1) + (spec.stroke?.size ?? 1));
  // Roughen (v0.251.0) moves the drawn points by up to its size.
  const pad = reach + (env ? 0 : roughenPad(spec)) + 1;
  const own = { x: minX - pad, y: minY - pad, width: maxX - minX + 2 * pad, height: maxY - minY + 2 * pad };
  const sh = shadowOf(spec);
  if (!sh) return own;
  // The drop shadow: the shape moved by its offset, spread by its blur (3σ).
  const g = 1.5 * Math.max(0, sh.blur) + 1;
  const x0 = Math.min(own.x, own.x + sh.dx - g);
  const y0 = Math.min(own.y, own.y + sh.dy - g);
  const x1 = Math.max(own.x + own.width, own.x + own.width + sh.dx + g);
  const y1 = Math.max(own.y + own.height, own.y + own.height + sh.dy + g);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** CSS colour from straight RGB 0..1 (sRGB) and an alpha. */
export function cssRgba(c: readonly [number, number, number], alpha = 1): string {
  const b = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgba(${b(c[0])}, ${b(c[1])}, ${b(c[2])}, ${Math.min(1, Math.max(0, alpha))})`;
}

/** What `drawVectorSpecs` needs from a 2D context. */
export interface VectorContext extends PathSink {
  beginPath(): void;
  fill(rule?: 'nonzero' | 'evenodd'): void;
  clip?(rule?: 'nonzero' | 'evenodd'): void;
  stroke(): void;
  setLineDash(segments: number[]): void;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  // Gradient fills need these; a context without them (a test fake) fills
  // with the gradient's first colour instead.
  save?(): void;
  restore?(): void;
  transform?(a: number, b: number, c: number, d: number, e: number, f: number): void;
  createLinearGradient?(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
  createRadialGradient?(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient;
  globalAlpha?: number;
  globalCompositeOperation?: string;
  // A drop shadow (v0.251.0) needs these; without them the shape is drawn
  // without its shadow.
  canvas?: { width: number; height: number };
  getTransform?(): DOMMatrix;
  setTransform?(a: number, b: number, c: number, d: number, e: number, f: number): void;
  drawImage?(image: CanvasImageSource, dx: number, dy: number, dw?: number, dh?: number): void;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
}

/**
 * Fill the current path with a gradient. The path was traced in document
 * space; the gradient is made in its own space under its transform, which the
 * canvas applies at fill time (the path is already fixed), so the gradient
 * lands exactly as `PathGradient` defines it. False when the context cannot
 * (no gradient support, or a flattened transform).
 */
function fillGradient(ctx: VectorContext, fill: PathFillStyle & { gradient: PathGradient }, rule: 'nonzero' | 'evenodd' = 'evenodd'): boolean {
  const g = fill.gradient;
  const m = g.transform;
  if (!ctx.save || !ctx.restore || !ctx.transform || !ctx.createLinearGradient || !ctx.createRadialGradient) return false;
  if (Math.abs(m.a * m.d - m.b * m.c) < 1e-12) return false;
  ctx.save();
  ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  // The canvas only pads: a repeating / reflecting gradient is drawn as
  // PERIODS copies of its stops over a gradient stretched to match (linear:
  // periods −half … half−1, so period 0 is the gradient itself; radial: out to
  // the circle at t = PERIODS).
  const periodic = g.spread === 'reflect' || g.spread === 'repeat';
  const PERIODS = 32;
  const half = PERIODS / 2;
  const fx = g.kind === 'radial' ? (g.focal?.x ?? 0) : 0;
  const fy = g.kind === 'radial' ? (g.focal?.y ?? 0) : 0;
  const cg =
    g.kind === 'linear'
      ? periodic
        ? ctx.createLinearGradient(-half, 0, half, 0)
        : ctx.createLinearGradient(0, 0, 1, 0)
      : // SVG's radial family: the circle at t is the unit circle scaled by t
        // about the focal point f — centre f + t(c − f), radius t (c = 0).
        // Stretched to t = PERIODS, the end circle is centre f(1 − P), radius P.
        periodic
        ? ctx.createRadialGradient(fx, fy, 0, fx * (1 - PERIODS), fy * (1 - PERIODS), PERIODS)
        : ctx.createRadialGradient(fx, fy, 0, 0, 0, 1);
  // For reflect, period 0 must be unflipped: an even count (half) before it
  // keeps it so on the linear one.
  let stops = linearStops(g.stops);
  if (periodic) stops = periodicStops(stops, g.spread, PERIODS);
  for (const s of stops) cg.addColorStop(Math.max(0, Math.min(1, s.offset)), cssRgba(s.color, s.opacity));
  ctx.fillStyle = cg;
  if (ctx.globalAlpha !== undefined) ctx.globalAlpha = ctx.globalAlpha * fill.opacity;
  ctx.fill(rule);
  ctx.restore();
  return true;
}

/** Most pixels a field image is drawn with on a 2D canvas (it is scaled up
 *  past that: a colour field is smooth). */
const FIELD_MAX_PX = 2_000_000;
const fieldCache = new WeakMap<object, { key: string; canvas: HTMLCanvasElement | OffscreenCanvas }>();

/** The field over doc rect `r` as an image `w × h`, cached per field. */
function fieldCanvas(f: PathFillStyle & { field: NonNullable<PathFillStyle['field']> }, r: { x: number; y: number; width: number; height: number }, w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  const key = `${r.x},${r.y},${r.width},${r.height},${w},${h},${f.color.join()}`;
  const hit = fieldCache.get(f.field);
  if (hit && hit.key === key) return hit.canvas;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : null;
  const c2 = canvas?.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;
  if (!canvas || !c2) return null;
  const img = fieldImage(f.field, r, w, h, [f.color[0], f.color[1], f.color[2], 1]);
  const data = c2.createImageData(w, h);
  for (let k = 0; k < img.length; k++) data.data[k] = Math.round(Math.max(0, Math.min(1, img[k])) * 255);
  c2.putImageData(data, 0, 0);
  fieldCache.set(f.field, { key, canvas });
  return canvas;
}

/**
 * Fill the current path with a freeform gradient or mesh (v0.268.0): its
 * image over the shape's box (cut to what the canvas shows), at the
 * canvas's own resolution, clipped to the path. False when the context
 * cannot (no clip, transform or images); the caller then fills with the
 * colour.
 */
function fillField(ctx: VectorContext, spec: PathSpec, fill: PathFillStyle & { field: NonNullable<PathFillStyle['field']> }, rule: 'nonzero' | 'evenodd'): boolean {
  if (!ctx.save || !ctx.restore || !ctx.clip || !ctx.drawImage || !ctx.getTransform) return false;
  const box = geometryBox([spec]);
  if (!box || box.width <= 0 || box.height <= 0) return false;
  const m = ctx.getTransform();
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return false;
  // What of the box the canvas shows: its corners mapped back to the document.
  let r = { x: box.x, y: box.y, width: box.width, height: box.height };
  if (ctx.canvas) {
    const inv = m.inverse();
    const cs = [[0, 0], [ctx.canvas.width, 0], [0, ctx.canvas.height], [ctx.canvas.width, ctx.canvas.height]].map(([x, y]) => ({ x: inv.a * x + inv.c * y + inv.e, y: inv.b * x + inv.d * y + inv.f }));
    const x0 = Math.max(box.x, Math.min(...cs.map((p) => p.x)));
    const y0 = Math.max(box.y, Math.min(...cs.map((p) => p.y)));
    const x1 = Math.min(box.x + box.width, Math.max(...cs.map((p) => p.x)));
    const y1 = Math.min(box.y + box.height, Math.max(...cs.map((p) => p.y)));
    if (x1 <= x0 || y1 <= y0) return true; // off the canvas: nothing to draw
    // Whole pixels of margin, so the edge of the image is never seen.
    r = { x: x0 - 1, y: y0 - 1, width: x1 - x0 + 2, height: y1 - y0 + 2 };
  }
  const scale = Math.sqrt(Math.abs(det));
  let w = Math.max(1, Math.ceil(r.width * scale));
  let h = Math.max(1, Math.ceil(r.height * scale));
  if (w * h > FIELD_MAX_PX) {
    const k = Math.sqrt(FIELD_MAX_PX / (w * h));
    w = Math.max(1, Math.floor(w * k));
    h = Math.max(1, Math.floor(h * k));
  }
  const image = fieldCanvas(fill, r, w, h);
  if (!image) return false;
  ctx.save();
  ctx.clip(rule);
  if (ctx.globalAlpha !== undefined) ctx.globalAlpha = ctx.globalAlpha * fill.opacity;
  ctx.drawImage(image, r.x, r.y, r.width, r.height);
  ctx.restore();
  return true;
}

/**
 * Fill the current path with a pattern (v0.266.0): clipped to the path, each
 * tile that can touch the shape drawn under its own map and clipped to its
 * cell. False when the context cannot (no clip / transform) or the pattern
 * is too fine to draw tile by tile; the caller then fills with its colour.
 */
function fillPattern(ctx: VectorContext, spec: PathSpec, fill: PathFillStyle & { pattern: PathPattern }, rule: 'nonzero' | 'evenodd'): boolean {
  if (!ctx.save || !ctx.restore || !ctx.transform || !ctx.clip) return false;
  const p = fill.pattern;
  const box = geometryBox([spec]);
  const art = patternArt(p, fill.color);
  const r = box && art.length ? tileRange(p, box) : null;
  if (!r || r.count * art.length > MAX_PATTERN_DRAWS) return false;
  ctx.save();
  ctx.clip(rule);
  if (ctx.globalAlpha !== undefined) ctx.globalAlpha = ctx.globalAlpha * fill.opacity;
  for (let j = r.j0; j <= r.j1; j++) {
    for (let i = r.i0; i <= r.i1; i++) {
      const m = tileTransform(p, i, j);
      ctx.save();
      ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(p.w, 0);
      ctx.lineTo(p.w, p.h);
      ctx.lineTo(0, p.h);
      ctx.closePath();
      ctx.clip('nonzero');
      // The art is plain single-paint shapes (no nested pattern): drawPaint
      // draws each as a fill and a line.
      for (const shape of art) drawPaint(ctx, shape, 'all');
      ctx.restore();
    }
  }
  ctx.restore();
  return true;
}

/**
 * Apply a plain stroke's style to a context. Dashes are validated the way SVG
 * does: a negative or non-finite entry, or an all-zero pattern, means solid.
 */
export function applyStrokeStyle(ctx: VectorContext, s: PathStrokeStyle, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0, s.size);
  ctx.lineCap = s.cap ?? DEFAULT_CAP;
  ctx.lineJoin = s.join ?? DEFAULT_JOIN;
  ctx.miterLimit = Math.max(1, s.miterLimit ?? DEFAULT_MITER_LIMIT);
  const dash = s.dash ?? [];
  const valid = dash.length > 0 && dash.every((d) => Number.isFinite(d) && d >= 0) && dash.some((d) => d > 0);
  ctx.setLineDash(valid ? dash : []);
}

/**
 * Draw specs in order, each fill under its own stroke, in document px (the
 * caller sets any scale / offset on the context first). Brush strokes are
 * skipped: only the brush engine draws those. Fills use the shape's
 * `fillRule` (absent = even-odd, so a nested subpath is a hole).
 *
 * `parts` limits what is drawn: 'stroke' is how the engine gets a plain
 * stroke's coverage for a layer that also holds brush strokes.
 */
export function drawVectorSpecs(
  ctx: VectorContext,
  specs: readonly PathSpec[],
  parts: 'all' | 'stroke' = 'all',
  clips?: ClipLookup | null,
  /** Jumps worked out on the whole layer, when `specs` is only part of it. */
  jumpsOf?: ReadonlyMap<PathSpec, PathSpec>,
): void {
  // Line jumps (v0.255.0) depend on the connectors below: a shape that jumps
  // draws as its jumped copy; clips still look it up as itself.
  const jumped = jumpsOf ?? jumpedShapes(specs);
  for (const own of specs) {
    if (clips?.skips(own)) continue; // a clipping path, or a hidden group's shape
    const chain = clips?.clipsOf(own);
    const spec = jumped.get(own) ?? own;
    if (chain?.length && ctx.save && ctx.restore && ctx.clip) {
      ctx.save();
      for (const c of chain) {
        ctx.beginPath();
        traceSubpaths(ctx, geometryOf(c).filter((sp) => sp.closed && sp.anchors.length >= 3));
        ctx.clip(c.fillRule ?? 'evenodd');
      }
      drawVectorSpecs(ctx, [spec], parts);
      ctx.restore();
      continue;
    }
    // The shape's own opacity and blend mode (v0.260.0): drawn as one image.
    if (parts === 'all' && isolatesShape(spec)) {
      drawIsolated(ctx, spec);
      continue;
    }
    const sh = parts === 'all' ? shadowOf(spec) : null;
    if (sh && drawWithShadow(ctx, spec, sh)) continue;
    // An appearance stack (v0.250.0) draws as its parts, bottom first; a
    // shape without one is its own single part.
    drawParts(ctx, paintsOf(spec), parts);
  }
}

/** Shapes in runs: neighbours inside the same fading group at `depth`, or in
 *  none. Groups are whole in the drawing order, so a group is one run. */
export function fadeRuns(specs: readonly PathSpec[], fades: FadeLookup, depth: number): { fade: { id: string; opacity: number } | null; specs: PathSpec[] }[] {
  const out: { fade: { id: string; opacity: number } | null; specs: PathSpec[] }[] = [];
  for (const spec of specs) {
    const fade = (spec.id && fades.get(spec.id)?.[depth]) || null;
    const last = out[out.length - 1];
    if (last && last.fade?.id === fade?.id) last.specs.push(spec);
    else out.push({ fade, specs: [spec] });
  }
  return out;
}

/** By shape id, the fading groups around it, outermost first. */
export type FadeLookup = ReadonlyMap<string, readonly { id: string; opacity: number }[]>;

/** One scratch canvas per depth: a group can fade inside a fading group. */
const fadeScratch: (HTMLCanvasElement | OffscreenCanvas)[] = [];

/**
 * `drawVectorSpecs` where whole groups fade (motion, v0.276.1): each such group
 * is drawn into a scratch canvas, then put down at its opacity, so its shapes
 * do not show through each other.
 */
export function drawFadedSpecs(
  ctx: VectorContext,
  specs: readonly PathSpec[],
  clips: ClipLookup | null | undefined,
  jumps: ReadonlyMap<PathSpec, PathSpec>,
  fades: FadeLookup,
  depth = 0,
): void {
  for (const run of fadeRuns(specs, fades, depth)) {
    if (!run.fade) {
      drawVectorSpecs(ctx, run.specs, 'all', clips, jumps);
      continue;
    }
    const opacity = Math.max(0, Math.min(1, run.fade.opacity));
    if (opacity <= 0) continue;
    const r = deviceRect(ctx, run.specs);
    if (r === 'nothing') continue;
    const sc = r && scratch2d(depth, r.w, r.h);
    if (!r || !sc) {
      // A context that cannot (a test fake, a huge canvas): shape by shape.
      if (ctx.save && ctx.restore) ctx.save();
      if (ctx.globalAlpha !== undefined) ctx.globalAlpha *= opacity;
      drawFadedSpecs(ctx, run.specs, clips, jumps, fades, depth + 1);
      if (ctx.save && ctx.restore) ctx.restore();
      continue;
    }
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.clearRect(0, 0, r.w, r.h);
    sc.setTransform(r.m.a, r.m.b, r.m.c, r.m.d, r.m.e - r.x, r.m.f - r.y);
    drawFadedSpecs(sc as unknown as VectorContext, run.specs, clips, jumps, fades, depth + 1);
    ctx.save!();
    ctx.setTransform!(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * opacity;
    (ctx.drawImage as (i: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void)(
      fadeScratch[depth] as CanvasImageSource, 0, 0, r.w, r.h, r.x, r.y, r.w, r.h,
    );
    ctx.restore!();
  }
}

/** Where `specs` land on the canvas's own pixels; null when it cannot tell. */
function deviceRect(ctx: VectorContext, specs: readonly PathSpec[]): { m: DOMMatrix; x: number; y: number; w: number; h: number } | 'nothing' | null {
  if (!ctx.getTransform || !ctx.setTransform || !ctx.drawImage || !ctx.save || !ctx.restore || !ctx.canvas) return null;
  const m = ctx.getTransform() as DOMMatrix;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of specs) {
    const b = vectorSpecBounds(p);
    if (!b) continue;
    for (const px of [b.x - 2, b.x + b.width + 2])
      for (const py of [b.y - 2, b.y + b.height + 2]) {
        const dx = m.a * px + m.c * py + m.e;
        const dy = m.b * px + m.d * py + m.f;
        x0 = Math.min(x0, dx); y0 = Math.min(y0, dy); x1 = Math.max(x1, dx); y1 = Math.max(y1, dy);
      }
  }
  const x = Math.floor(Math.max(0, x0));
  const y = Math.floor(Math.max(0, y0));
  const w = Math.ceil(Math.min(ctx.canvas.width, x1)) - x;
  const h = Math.ceil(Math.min(ctx.canvas.height, y1)) - y;
  if (!(w > 0 && h > 0)) return 'nothing';
  return w * h > 64e6 ? null : { m, x, y, w, h };
}

function scratch2d(depth: number, w: number, h: number): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  let c = fadeScratch[depth];
  if (!c) {
    if (typeof OffscreenCanvas !== 'undefined') c = new OffscreenCanvas(w, h);
    else if (typeof document !== 'undefined') c = document.createElement('canvas');
    else return null;
    fadeScratch[depth] = c;
  }
  if (c.width < w || c.height < h) {
    c.width = Math.max(c.width, w);
    c.height = Math.max(c.height, h);
  }
  return c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
}

/** Parts in order; a translucent line with its arrowheads as one group
 *  (v0.254.0, `paintGroups`), so their overlap does not show darker. */
function drawParts(ctx: VectorContext, list: readonly PathSpec[], parts: 'all' | 'stroke'): void {
  if (parts === 'stroke') {
    for (const part of list) drawPaint(ctx, part, parts);
    return;
  }
  for (const g of paintGroups(list)) {
    if ('part' in g) drawPaint(ctx, g.part, parts);
    else if (!drawGroup(ctx, g.group, g.opacity)) {
      // A context that cannot (a test fake): each at the group's opacity.
      for (const p of g.group) drawPaint(ctx, withOpacity(p, g.opacity), parts);
    }
  }
}

function withOpacity(p: PathSpec, o: number): PathSpec {
  return { ...p, ...(p.stroke ? { stroke: { ...p.stroke, opacity: o } } : {}), ...(p.fill ? { fill: { ...p.fill, opacity: o } } : {}) };
}

let groupScratch: HTMLCanvasElement | OffscreenCanvas | null = null;

/** Opaque parts into a scratch canvas the size of their bounds on the device,
 *  then that image at `opacity`. False when the context cannot. */
function drawGroup(ctx: VectorContext, group: readonly PathSpec[], opacity: number): boolean {
  if (!ctx.getTransform || !ctx.setTransform || !ctx.drawImage || !ctx.save || !ctx.restore || !ctx.canvas) return false;
  let b: { x: number; y: number; width: number; height: number } | null = null;
  for (const p of group) {
    const r = vectorSpecBounds(p);
    if (!r) continue;
    b = b ? { x: Math.min(b.x, r.x), y: Math.min(b.y, r.y), width: Math.max(b.x + b.width, r.x + r.width) - Math.min(b.x, r.x), height: Math.max(b.y + b.height, r.y + r.height) - Math.min(b.y, r.y) } : r;
  }
  if (!b) return true;
  const m = ctx.getTransform();
  const xs = [b.x, b.x + b.width].flatMap((x) => [b.y, b.y + b.height].map((y) => m.a * x + m.c * y + m.e));
  const ys = [b.x, b.x + b.width].flatMap((x) => [b.y, b.y + b.height].map((y) => m.b * x + m.d * y + m.f));
  const x0 = Math.floor(Math.max(0, Math.min(...xs)));
  const y0 = Math.floor(Math.max(0, Math.min(...ys)));
  const x1 = Math.ceil(Math.min(ctx.canvas.width, Math.max(...xs)));
  const y1 = Math.ceil(Math.min(ctx.canvas.height, Math.max(...ys)));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return true;
  if (w * h > 64e6) return false;
  if (!groupScratch) {
    if (typeof OffscreenCanvas !== 'undefined') groupScratch = new OffscreenCanvas(w, h);
    else if (typeof document !== 'undefined') groupScratch = document.createElement('canvas');
    else return false;
  }
  if (groupScratch.width < w || groupScratch.height < h) {
    groupScratch.width = Math.max(groupScratch.width, w);
    groupScratch.height = Math.max(groupScratch.height, h);
  }
  const sc = groupScratch.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!sc) return false;
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.clearRect(0, 0, w, h);
  sc.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
  for (const p of group) drawPaint(sc as unknown as VectorContext, p, 'all');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = (ctx.globalAlpha ?? 1) * opacity;
  (ctx.drawImage as (i: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void)(
    groupScratch as CanvasImageSource, 0, 0, w, h, x0, y0, w, h,
  );
  ctx.restore();
  return true;
}

/** Does the shape need drawing as one image: its own opacity below 1, or a
 *  blend mode (v0.260.0)? */
export function isolatesShape(spec: PathSpec): boolean {
  return (spec.opacity !== undefined && spec.opacity < 1) || (!!spec.blend && spec.blend !== 'normal');
}

/** The shape without its own opacity and blend. */
export function withoutShapeLook(spec: PathSpec): PathSpec {
  const { opacity: _o, blend: _b, ...rest } = spec;
  return rest;
}

let isoScratch: HTMLCanvasElement | OffscreenCanvas | null = null;

/**
 * A shape with its own opacity or blend mode (v0.260.0): everything it
 * paints (fills, strokes, arrowheads, shadow) goes into a scratch canvas the
 * size of its bounds on the device, then that image is drawn at the shape's
 * opacity with its blend mode. A context that cannot (a test fake) draws the
 * shape at its opacity, part by part.
 */
function drawIsolated(ctx: VectorContext, spec: PathSpec): void {
  const plain = withoutShapeLook(spec);
  const opacity = Math.max(0, Math.min(1, spec.opacity ?? 1));
  if (opacity <= 0) return;
  const op = spec.blend && spec.blend !== 'normal' ? spec.blend : 'source-over';
  const fallback = () => {
    if (ctx.save && ctx.restore) ctx.save();
    if (ctx.globalAlpha !== undefined) ctx.globalAlpha *= opacity;
    if (ctx.globalCompositeOperation !== undefined) ctx.globalCompositeOperation = op;
    drawVectorSpecs(ctx, [plain]);
    if (ctx.save && ctx.restore) ctx.restore();
  };
  if (!ctx.getTransform || !ctx.setTransform || !ctx.drawImage || !ctx.save || !ctx.restore || !ctx.canvas) return fallback();
  const b0 = vectorSpecBounds(withoutShadow(plain));
  if (!b0) return;
  // A drop shadow reaches past the shape: by its offset and blur.
  const sh = shadowOf(plain);
  const pad = sh ? 1.5 * Math.max(0, sh.blur) + 2 : 2;
  const b = sh
    ? {
        x: Math.min(b0.x, b0.x + sh.dx) - pad,
        y: Math.min(b0.y, b0.y + sh.dy) - pad,
        width: b0.width + Math.abs(sh.dx) + 2 * pad,
        height: b0.height + Math.abs(sh.dy) + 2 * pad,
      }
    : { x: b0.x - pad, y: b0.y - pad, width: b0.width + 2 * pad, height: b0.height + 2 * pad };
  const m = ctx.getTransform();
  const xs = [b.x, b.x + b.width].flatMap((x) => [b.y, b.y + b.height].map((y) => m.a * x + m.c * y + m.e));
  const ys = [b.x, b.x + b.width].flatMap((x) => [b.y, b.y + b.height].map((y) => m.b * x + m.d * y + m.f));
  const x0 = Math.floor(Math.max(0, Math.min(...xs)));
  const y0 = Math.floor(Math.max(0, Math.min(...ys)));
  const x1 = Math.ceil(Math.min(ctx.canvas.width, Math.max(...xs)));
  const y1 = Math.ceil(Math.min(ctx.canvas.height, Math.max(...ys)));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  if (w * h > 64e6) return fallback();
  if (!isoScratch) {
    if (typeof OffscreenCanvas !== 'undefined') isoScratch = new OffscreenCanvas(w, h);
    else if (typeof document !== 'undefined') isoScratch = document.createElement('canvas');
    else return fallback();
  }
  if (isoScratch.width < w || isoScratch.height < h) {
    isoScratch.width = Math.max(isoScratch.width, w);
    isoScratch.height = Math.max(isoScratch.height, h);
  }
  const sc = isoScratch.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!sc) return fallback();
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.clearRect(0, 0, w, h);
  sc.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
  drawVectorSpecs(sc as unknown as VectorContext, [plain]);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = (ctx.globalAlpha ?? 1) * opacity;
  ctx.globalCompositeOperation = op;
  (ctx.drawImage as (i: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void)(
    isoScratch as CanvasImageSource, 0, 0, w, h, x0, y0, w, h,
  );
  ctx.restore();
}

/** Reused scratch canvas for drop shadows (one shape at a time). */
let shadowScratch: HTMLCanvasElement | OffscreenCanvas | null = null;

function scratchCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (!shadowScratch) {
    if (typeof OffscreenCanvas !== 'undefined') shadowScratch = new OffscreenCanvas(w, h);
    else if (typeof document !== 'undefined') shadowScratch = document.createElement('canvas');
    else return null;
  }
  if (shadowScratch.width < w || shadowScratch.height < h) {
    shadowScratch.width = Math.max(shadowScratch.width, w);
    shadowScratch.height = Math.max(shadowScratch.height, h);
  }
  return shadowScratch;
}

/**
 * A shape with a drop shadow (v0.251.0): every paint is drawn into a scratch
 * canvas the size of the shape on screen, then that image is drawn with the
 * canvas shadow, so the shadow is one silhouette of the whole shape (no darker
 * band where a fill and its stroke overlap). Shadow offset and blur are in
 * device px, so they take the context's scale. False when the context
 * cannot (a test fake), and the caller draws the shape plain.
 */
function drawWithShadow(ctx: VectorContext, spec: PathSpec, sh: ShadowEffect): boolean {
  if (!ctx.getTransform || !ctx.setTransform || !ctx.drawImage || !ctx.save || !ctx.restore || !ctx.canvas) return false;
  const b = vectorSpecBounds(withoutShadow(spec));
  if (!b) return true;
  const m = ctx.getTransform();
  // The shape's bounds on the device, cut to the canvas.
  const xs = [b.x, b.x + b.width].flatMap((x) => [b.y, b.y + b.height].map((y) => m.a * x + m.c * y + m.e));
  const ys = [b.x, b.x + b.width].flatMap((x) => [b.y, b.y + b.height].map((y) => m.b * x + m.d * y + m.f));
  // Shadowed paint off the canvas can still cast onto it: reach back by the offset and blur.
  const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  const odx = m.a * sh.dx + m.c * sh.dy;
  const ody = m.b * sh.dx + m.d * sh.dy;
  const g = 1.5 * Math.max(0, sh.blur) * k + 2;
  // Paint matters where it, or its shadow, lands on the canvas.
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const x0 = Math.floor(Math.max(Math.min(...xs), Math.min(0, -odx - g)));
  const y0 = Math.floor(Math.max(Math.min(...ys), Math.min(0, -ody - g)));
  const x1 = Math.ceil(Math.min(Math.max(...xs), Math.max(W, W - odx + g)));
  const y1 = Math.ceil(Math.min(Math.max(...ys), Math.max(H, H - ody + g)));
  const w = Math.ceil(x1 - x0);
  const h = Math.ceil(y1 - y0);
  if (w <= 0 || h <= 0) return true;
  if (w * h > 64e6) return false; // too large for a scratch canvas: draw it plain
  const c = scratchCanvas(w, h);
  const sc = c?.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!c || !sc) return false;
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.clearRect(0, 0, w, h);
  sc.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
  drawParts(sc as unknown as VectorContext, paintsOf(withoutShadow(spec)), 'all');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.shadowColor = cssRgba(sh.color, sh.opacity);
  ctx.shadowBlur = Math.max(0, sh.blur) * k;
  ctx.shadowOffsetX = odx;
  ctx.shadowOffsetY = ody;
  (ctx.drawImage as (i: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void)(
    c as CanvasImageSource, 0, 0, w, h, x0, y0, w, h,
  );
  ctx.restore();
  return true;
}

/** One shape's own fill, then its stroke. */
function drawPaint(ctx: VectorContext, spec: PathSpec, parts: 'all' | 'stroke'): void {
  // Arrowheads are a fill in the stroke's colour: part of the stroke pass.
  const head = isHeadPart(spec);
  if ((parts === 'all' || head) && spec.fill && spec.fill.opacity > 0) {
    const closed = geometryOf(spec).filter((s) => s.closed && s.anchors.length >= 3);
    if (closed.length) {
      ctx.beginPath();
      traceSubpaths(ctx, closed);
      const f = spec.fill;
      const rule = spec.fillRule ?? 'evenodd';
      const drawn =
        hasField(f) && parts === 'all'
          ? fillField(ctx, spec, f, rule)
          : hasPattern(f) && parts === 'all'
            ? fillPattern(ctx, spec, f, rule)
            : !!f.gradient && fillGradient(ctx, { ...f, gradient: f.gradient }, rule);
      if (!drawn) {
        ctx.fillStyle = parts === 'stroke' ? 'rgba(255, 255, 255, 1)' : cssRgba(f.color, f.opacity);
        ctx.fill(rule);
      }
    }
  }
  const s = spec.stroke;
  if (s && isPlainStroke(s) && s.size > 0 && s.opacity > 0 && hasWidths(s)) {
    // A width profile (v0.248.0): drawn as a fill of its pieces, all wound
    // one way, so nonzero fills their union.
    ctx.beginPath();
    for (const ring of widthRings(spec)) {
      ctx.moveTo(ring[0][0], ring[0][1]);
      for (let k = 1; k < ring.length; k++) ctx.lineTo(ring[k][0], ring[k][1]);
      ctx.closePath();
    }
    ctx.fillStyle = parts === 'stroke' ? 'rgba(255, 255, 255, 1)' : cssRgba(s.color, s.opacity);
    ctx.fill('nonzero');
  } else if (s && isPlainStroke(s) && s.size > 0 && s.opacity > 0) {
    ctx.beginPath();
    traceSubpaths(ctx, geometryOf(spec));
    applyStrokeStyle(ctx, s, parts === 'stroke' ? 'rgba(255, 255, 255, 1)' : cssRgba(s.color, s.opacity));
    ctx.stroke();
  }
}

/**
 * Which shapes clip which (a layer's clipping masks, vector/vector-tree.ts
 * `clipInfo`), resolved against the specs as they are now — a drag preview
 * included — so a part redraw of a few shapes still clips them right.
 */
export interface ClipLookup {
  /** Not drawn: a clip path, or a shape in a hidden group. */
  skips(spec: PathSpec): boolean;
  /** The clip paths a shape is drawn inside, outermost first. */
  clipsOf(spec: PathSpec): readonly PathSpec[] | undefined;
}

export function clipLookup(info: { clipIds: Set<string>; chainOf: Map<string, string[]>; hiddenIds?: Set<string>; profileIds?: Set<string> } | null, specs: readonly PathSpec[]): ClipLookup | null {
  // Hidden shapes (v0.239.7) need a lookup even without clips or hidden groups.
  if (!info && !specs.some((s) => s.hidden)) return null;
  const byId = new Map<string, PathSpec>();
  for (const p of specs) if (p.id) byId.set(p.id, p);
  return {
    skips: (spec) => !!spec.hidden || (!!spec.id && !!info && (info.clipIds.has(spec.id) || !!info.hiddenIds?.has(spec.id) || !!info.profileIds?.has(spec.id))),
    clipsOf: (spec) => {
      const chain = spec.id && info ? info.chainOf.get(spec.id) : undefined;
      return chain?.map((id) => byId.get(id)).filter((c): c is PathSpec => !!c);
    },
  };
}

/** Dash presets for the UI, as multiples of the stroke width (so a dash stays
 *  in proportion when the width changes). */
export type DashPreset = 'solid' | 'dash' | 'dot';
export function dashFor(preset: DashPreset, width: number): number[] | undefined {
  const w = Math.max(0.5, width);
  if (preset === 'dash') return [w * 3, w * 2];
  if (preset === 'dot') return [w, w * 1.5];
  return undefined;
}

type DRect = { x: number; y: number; width: number; height: number };

/**
 * Damage rects for an object edit (v0.228.9): one per changed object, with
 * overlapping (or touching) ones merged until none overlap. Redrawing a few
 * separate boxes beats one bounding box when the edited objects are far
 * apart (twenty shapes moved across a 4K canvas would otherwise redraw most
 * of it). Falls back to the single union when the pieces are many or cover
 * nearly as much as the union anyway.
 */
export function mergeDamage(rects: readonly (DRect | null)[], maxPieces = 48): DRect[] {
  let out = rects.filter((r): r is DRect => !!r && r.width > 0 && r.height > 0).map((r) => ({ ...r }));
  const meets = (a: DRect, b: DRect) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
  const join = (a: DRect, b: DRect): DRect => {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
  };
  for (let changed = true; changed; ) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        if (meets(out[i], out[j])) {
          out[i] = join(out[i], out[j]);
          out.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  if (out.length <= 1) return out;
  const all = out.reduce(join);
  const area = out.reduce((n, r) => n + r.width * r.height, 0);
  if (out.length > maxPieces || area > 0.7 * all.width * all.height) return [all];
  return out;
}

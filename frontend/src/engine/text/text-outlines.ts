import { affinePathSpec, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { drawVectorSpecs } from '../vector/vector-paths';
import { traceAlpha } from './glyph-trace';
import { commandsToSubpaths, tracedToSubpaths, type PathCommand } from './outline-paths';
import { drawTextSpecs, textOutlineLayout, textSpecBounds, type OutlineLayout, type OutlinePiece, type OutlineRect, type TextSpec } from './text-renderer';

/**
 * text-outlines — Create Outlines: a text object as vector shapes that look
 * like the rendered text (docs/graphics/07).
 *
 * Exact when every run's font file can be read: the renderer's own layout
 * (`textOutlineLayout`: lines, runs, baselines, path placement) and the
 * font's glyphs and advances (fontkit `layout`), scaled `size / unitsPerEm`,
 * tracking added per character. If the font's advances do not add up to the
 * width the canvas measured (a fallback font drew some glyphs, a synthesized
 * bold), the object is traced instead: fidelity first.
 *
 * Traced: the text drawn by the real renderer at ≥ 200 px per em, one colour
 * at a time, and fitted with cubics (glyph-trace.ts).
 *
 * Shapes, bottom to top: the background block, the outline (a plain stroke of
 * twice `outlineWidth` under the fill, as the renderer draws it), then one
 * filled shape per glyph (v0.241.8; one per colour before) — traced text has
 * no glyphs, so one per connected piece there, a letter and its holes —
 * then the underlines / strikethroughs. The action groups them per object.
 */

/** The part of a fontkit font Create Outlines uses. */
export interface GlyphFont {
  unitsPerEm: number;
  layout(text: string): {
    /** Glyph 0 is .notdef: the font has no glyph for that character. */
    glyphs: { id: number; path: { commands: PathCommand[] } }[];
    positions: { xAdvance: number; yAdvance: number; xOffset: number; yOffset: number }[];
  };
}

/** The font for a piece, or null when its file cannot be had (→ trace). */
export type ResolveFont = (piece: OutlinePiece) => Promise<GlyphFont | null>;

type Rgba = { rgb: [number, number, number]; a: number };

let colourCtx: CanvasRenderingContext2D | null | undefined;
/** A CSS colour as RGB 0..1 + alpha (the browser normalises it). */
export function cssToRgba(css: string): Rgba {
  colourCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = colourCtx;
  if (!ctx) return { rgb: [0, 0, 0], a: 1 };
  ctx.fillStyle = '#000000';
  ctx.fillStyle = css;
  const v = String(ctx.fillStyle);
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { rgb: [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], a: 1 };
  }
  const m = /rgba?\(([^)]+)\)/i.exec(v);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return { rgb: [p[0] / 255, p[1] / 255, p[2] / 255], a: Number.isFinite(p[3]) ? p[3] : 1 };
  }
  return { rgb: [0, 0, 0], a: 1 };
}

/** The object's local → document map (translate + rotate). */
function objectMap(spec: TextSpec): (x: number, y: number) => Pt {
  const c = Math.cos(spec.rotation);
  const s = Math.sin(spec.rotation);
  return (x, y) => ({ x: spec.x + x * c - y * s, y: spec.y + x * s + y * c });
}

function rectSubpath(r: OutlineRect, map: (x: number, y: number) => Pt): Subpath {
  const pts = [map(r.x, r.y), map(r.x + r.w, r.y), map(r.x + r.w, r.y + r.h), map(r.x, r.y + r.h)];
  return { closed: true, anchors: pts.map((p) => ({ x: p.x, y: p.y, kind: 'corner' as const })) };
}

const filled = (subpaths: Subpath[], css: string, fillRule?: 'nonzero'): PathSpec => {
  const c = cssToRgba(css);
  return { subpaths, fill: { color: c.rgb, opacity: c.a }, ...(fillRule ? { fillRule } : {}) };
};

/** The bottom shapes both methods share: the background block. */
function backgroundShape(L: OutlineLayout, map: (x: number, y: number) => Pt): PathSpec[] {
  return L.bg ? [filled([rectSubpath(L.bg, map)], L.bg.color)] : [];
}

/** Underlines / strikethroughs, one shape per colour (exact rectangles). */
function rectShapes(L: OutlineLayout, map: (x: number, y: number) => Pt): PathSpec[] {
  const by = new Map<string, Subpath[]>();
  for (const r of L.rects) {
    const list = by.get(r.color) ?? [];
    list.push(rectSubpath(r, map));
    by.set(r.color, list);
  }
  return [...by].map(([c, subs]) => filled(subs, c));
}

/** One glyph of a piece, placed: px in the piece's frame (baseline y = 0, y down). */
export interface PlacedPieceGlyph<G> {
  glyph: G;
  x: number;
  y: number;
}

/**
 * A piece's glyphs from its font, placed as the canvas drew them: advances
 * scaled `size / unitsPerEm`, the renderer's tracking added per character
 * (a ligature carries its characters' share). Null when the font cannot have
 * drawn it — a character it lacks (a fallback font drew it), or advances that
 * do not add up to the width the canvas measured (a synthesized bold).
 */
export function pieceGlyphs<G extends { id: number }>(
  piece: OutlinePiece,
  font: { unitsPerEm: number; layout(text: string): { glyphs: G[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] } },
): { scale: number; glyphs: PlacedPieceGlyph<G>[] } | null {
  if (!(font.unitsPerEm > 0)) return null;
  const run = font.layout(piece.text);
  const s = piece.size / font.unitsPerEm;
  const chars = Array.from(piece.text).length;
  const count = run.glyphs.length;
  if (!count) return { scale: s, glyphs: [] };
  if (run.glyphs.some((g) => g.id === 0)) return null;
  const perGlyph = (piece.letterSpacing * chars) / count;
  let total = 0;
  for (const p of run.positions) total += p.xAdvance * s + perGlyph;
  if (Math.abs(total - piece.width) > Math.max(0.5, piece.width * 0.01)) return null;
  const glyphs: PlacedPieceGlyph<G>[] = [];
  let pen = 0;
  run.glyphs.forEach((g, i) => {
    const pos = run.positions[i];
    glyphs.push({ glyph: g, x: pen + pos.xOffset * s, y: -pos.yOffset * s });
    pen += pos.xAdvance * s + perGlyph;
  });
  return { scale: s, glyphs };
}

/**
 * A piece's frame → document px: along its baseline (x) and down from it
 * (y), turned by the piece's angle, then by the object's own place.
 */
export function pieceToDoc(spec: TextSpec, piece: OutlinePiece): (x: number, y: number) => Pt {
  const toDoc = objectMap(spec);
  const ca = Math.cos(piece.angle);
  const sa = Math.sin(piece.angle);
  // Chrome draws axis-aligned text with its baseline rounded to a whole
  // pixel (measured: the drawn glyphs move a full pixel as the baseline
  // crosses .5). Shapes and PDF text sit on that same baseline, so they
  // cover what was drawn; rotated and path text are not snapped.
  const snap = !spec.rotation && !piece.angle ? Math.round(spec.y + piece.originY) - (spec.y + piece.originY) : 0;
  const originY = piece.originY + snap;
  return (x, y) => {
    const lx = piece.dx + x;
    return toDoc(piece.originX + lx * ca - y * sa, originY + lx * sa + y * ca);
  };
}

/**
 * Exact outlines from the fonts, or null when any piece's font is missing or
 * its advances disagree with what the canvas drew (then trace).
 */
export async function exactOutlines(spec: TextSpec, L: OutlineLayout, resolve: ResolveFont): Promise<PathSpec[] | null> {
  const toDoc = objectMap(spec);
  const glyphShapes: PathSpec[] = [];
  const all: Subpath[] = [];
  for (const piece of L.pieces) {
    const font = await resolve(piece);
    if (!font) return null;
    const placed = pieceGlyphs(piece, font);
    if (!placed) return null;
    const s = placed.scale;
    const frame = pieceToDoc(spec, piece);
    for (const { glyph, x, y } of placed.glyphs) {
      // Font units, y up → the piece's frame (baseline at 0, y down).
      const map = (fx: number, fy: number): Pt => frame(x + fx * s, y - fy * s);
      // One shape per glyph (a space has no contours, so no shape).
      const subs = commandsToSubpaths(glyph.path.commands, map);
      if (subs.length) {
        glyphShapes.push(filled(subs, piece.color, 'nonzero'));
        all.push(...subs);
      }
    }
  }
  const out = backgroundShape(L, toDoc);
  const stroke = outlineStroke(L, all);
  if (stroke) out.push(stroke);
  out.push(...glyphShapes);
  out.push(...rectShapes(L, toDoc));
  return out;
}

/** The text's outline: every glyph contour, stroked at twice `outlineWidth`
 *  (the renderer strokes under the fill, so half of it shows). */
export function outlineStroke(L: OutlineLayout, glyphs: Subpath[]): PathSpec | null {
  if (!L.outline || !glyphs.length) return null;
  const c = cssToRgba(L.outline.color);
  return {
    subpaths: glyphs.map((sp) => ({ ...sp, anchors: sp.anchors.map((a) => ({ ...a })) })),
    stroke: { kind: 'plain', brushId: 'plain', size: L.outline.width * 2, join: 'round', cap: 'round', miterLimit: 2, color: c.rgb, opacity: c.a },
  };
}

/** The background block and the underline / strikethrough rectangles of a
 *  layout, as filled shapes in document px (for PDF text, which draws the
 *  glyphs as text and these as paths). */
export function textDecorShapes(spec: TextSpec, L: OutlineLayout): { below: PathSpec[]; above: PathSpec[] } {
  const toDoc = objectMap(spec);
  return { below: backgroundShape(L, toDoc), above: rectShapes(L, toDoc) };
}

/** Pixels per em the tracer renders at, and the largest canvas it uses. */
const TRACE_EM = 200;
const TRACE_MAX_PX = 16e6;

/** Draw `spec` (a variant of the object) and trace it into subpaths, doc space. */
function traceSpec(spec: TextSpec, maxSize: number): Subpath[] {
  const b = textSpecBounds(spec);
  if (!b || b.width <= 0 || b.height <= 0) return [];
  const pad = 2;
  let k = Math.max(1, TRACE_EM / Math.max(1, maxSize));
  k = Math.min(k, Math.sqrt(TRACE_MAX_PX / ((b.width + 2 * pad) * (b.height + 2 * pad))));
  const w = Math.ceil((b.width + 2 * pad) * k);
  const h = Math.ceil((b.height + 2 * pad) * k);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  const ox = b.x - pad;
  const oy = b.y - pad;
  ctx.setTransform(k, 0, 0, k, -ox * k, -oy * k);
  drawTextSpecs(ctx, [spec]);
  const data = ctx.getImageData(0, 0, w, h).data;
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  // Tolerance a quarter of a rendered pixel. The tracer's coordinates are
  // pixel edges (pixel i spans [i, i + 1]), as the canvas transform's are.
  return tracedToSubpaths(traceAlpha(alpha, w, h, 0.25), (x, y) => ({ x: ox + x / k, y: oy + y / k }));
}

const CLEAR = 'rgba(0,0,0,0)';

/** Traced outlines: per colour, plus the outline's silhouette below. */
export function tracedOutlines(spec: TextSpec, L: OutlineLayout): PathSpec[] {
  const toDoc = objectMap(spec);
  const maxSize = Math.max(spec.fontSizePx, ...(spec.runs ?? []).map((r) => r.fontSizePx ?? 0));
  const plain: TextSpec = { ...spec, bgColor: undefined, balloon: undefined, outlineWidth: 0 };
  const out = backgroundShape(L, toDoc);
  if (L.outline) {
    // The stroke under the fill shows as a band around the glyphs: its
    // silhouette (stroke + fill) in the outline colour, under the fills.
    const oc = L.outline.color;
    const sil: TextSpec = {
      ...spec,
      bgColor: undefined,
      balloon: undefined,
      color: oc,
      outlineColor: oc,
      runs: spec.runs?.map((r) => ({ ...r, color: oc })),
    };
    const subs = traceSpec(sil, maxSize);
    if (subs.length) out.push(filled(subs, oc));
  }
  const colours = [...new Set([spec.color, ...(spec.runs ?? []).map((r) => r.color ?? spec.color)])];
  for (const c of colours) {
    const only: TextSpec = {
      ...plain,
      color: spec.color === c ? c : CLEAR,
      runs: spec.runs?.map((r) => ({ ...r, color: (r.color ?? spec.color) === c ? c : CLEAR })),
    };
    const subs = traceSpec(only, maxSize);
    for (const part of connectedPieces(subs)) out.push(filled(part, c));
  }
  return out;
}

/**
 * Traced contours as connected pieces, left to right: each outer contour
 * with the holes directly inside it (an "o" is one piece, an "i" two). A
 * contour inside an odd number of others is a hole; it joins the smallest
 * outer one around it. An island inside a hole is an outer contour again.
 */
export function connectedPieces(subs: Subpath[]): Subpath[][] {
  const rings = subs.map((s) => s.anchors.map((a) => ({ x: a.x, y: a.y })));
  const area = (r: Pt[]) => {
    let t = 0;
    for (let i = 0; i < r.length; i++) t += r[i].x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * r[i].y;
    return Math.abs(t) / 2;
  };
  const inside = (p: Pt, r: Pt[]) => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if (r[i].y > p.y !== r[j].y > p.y && p.x < ((r[j].x - r[i].x) * (p.y - r[i].y)) / (r[j].y - r[i].y || 1e-12) + r[i].x) c = !c;
    }
    return c;
  };
  // Containers of each contour, tested at its first anchor (contours from
  // the tracer never cross, so one point decides).
  const parents = rings.map((r, i) => rings.map((_, j) => j).filter((j) => j !== i && rings[j].length >= 3 && r.length && inside(r[0], rings[j])));
  const pieces = new Map<number, Subpath[]>();
  rings.forEach((_, i) => {
    if (parents[i].length % 2 === 0) pieces.set(i, [subs[i]]);
  });
  rings.forEach((_, i) => {
    if (parents[i].length % 2 === 0) return;
    // The innermost container: the outer contour it is a hole of.
    const host = parents[i].filter((j) => pieces.has(j)).sort((a, b) => area(rings[a]) - area(rings[b]))[0];
    if (host !== undefined) pieces.get(host)!.push(subs[i]);
    else pieces.set(i, [subs[i]]);
  });
  const left = (i: number) => Math.min(...rings[i].map((p) => p.x));
  return [...pieces.entries()].sort((a, b) => left(a[0]) - left(b[0])).map(([, s]) => s);
}

/** Alpha-weighted centre of what `draw` puts on a canvas over `b` at `k`×. */
function inkCentre(b: { x: number; y: number; width: number; height: number }, k: number, draw: (ctx: CanvasRenderingContext2D) => void): Pt | null {
  const w = Math.ceil(b.width * k);
  const h = Math.ceil(b.height * k);
  if (w <= 0 || h <= 0 || w * h > 16e6) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.setTransform(k, 0, 0, k, -b.x * k, -b.y * k);
  draw(ctx);
  const d = ctx.getImageData(0, 0, w, h).data;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = d[(y * w + x) * 4 + 3];
      if (!a) continue;
      sx += a * (x + 0.5);
      sy += a * (y + 0.5);
      n += a;
    }
  }
  return n ? { x: b.x + sx / n / k, y: b.y + sy / n / k } : null;
}

/** Most a registration may move the outlines (doc px): renderer snapping is
 *  sub-pixel to about a pixel; anything larger is not that, so leave it. */
const MAX_REGISTER = 2;

/**
 * Shift exact outlines onto the text as Chrome drew it. The canvas snaps and
 * positions glyphs in ways it does not expose (an unrotated baseline is
 * rounded; rotated runs sit up to a pixel along the line); the font's own
 * outlines do not. Compare the ink centres of the glyph fills and move the
 * shapes by the difference, at most `MAX_REGISTER` px.
 */
function registerToRender(spec: TextSpec, shapes: PathSpec[]): PathSpec[] {
  const b = textSpecBounds({ ...spec, bgColor: undefined, outlineWidth: 0, balloon: undefined });
  if (!b) return shapes;
  const glyphs = shapes.filter((s) => s.fillRule === 'nonzero');
  // 1×, on whole-pixel bounds: the text must snap exactly as the layer's does.
  const k = 1;
  const ink = (colour: string) => ({ ...spec, bgColor: undefined, outlineWidth: 0, balloon: undefined, underline: false, color: colour, runs: spec.runs?.map((r) => ({ ...r, color: colour, underline: false, strikethrough: false })) });
  const drawn = inkCentre(b, k, (ctx) => drawTextSpecs(ctx, [ink('#000')]));
  const ours = inkCentre(b, k, (ctx) => drawVectorSpecs(ctx as never, glyphs.map((g) => ({ ...g, fill: { color: [0, 0, 0], opacity: 1 } }))));
  if (!drawn || !ours) return shapes;
  const dx = drawn.x - ours.x;
  const dy = drawn.y - ours.y;
  if (Math.hypot(dx, dy) > MAX_REGISTER || Math.hypot(dx, dy) < 1e-3) return shapes;
  const m = { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy };
  return shapes.map((s) => affinePathSpec(s, m));
}

/** Create Outlines for one text object. `traced` says which method it took. */
export async function outlineText(spec: TextSpec, resolve: ResolveFont): Promise<{ specs: PathSpec[]; traced: boolean }> {
  const L = textOutlineLayout(spec);
  if (!L) return { specs: [], traced: false };
  const exact = await exactOutlines(spec, L, resolve).catch(() => null);
  if (exact) return { specs: registerToRender(spec, exact), traced: false };
  return { specs: tracedOutlines(spec, L), traced: true };
}

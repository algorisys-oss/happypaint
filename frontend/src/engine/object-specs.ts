/**
 * object-specs — the non-raster **object specs** that ride on a layer node, in
 * ONE place (CLAUDE.md architecture decision #9; docs/text-layer-spec.md,
 * docs/pen-tool-spec.md).
 *
 * A text layer's source of truth is `texts`, a path layer's is `paths`; the
 * texture is only their rasterization. That makes them the same standing trap
 * `animation-meta.ts` was written for, one level worse: every operation that
 * copies, merges or reframes a layer has to carry them by hand, and a field
 * carried in one place and not another is lost with no error anywhere.
 *
 * It had already happened three kinds in — `paths` shipped in v0.123.0 and was
 * never added to `duplicateLayer`, `mergeDown`, `resizeCanvas`, `scaleImage` or
 * the recording file, all of which handled `texts`. So duplicating a path layer
 * returned a paint layer wearing its pixels; merging into one left `paths` set
 * over overwritten pixels, and the next re-rasterize wiped the merge.
 *
 * So the field list lives here and the callers spread it. Adding a kind means
 * adding it once, and the tests beside this pin that the list and the functions
 * agree. The only runtime import is `scaleRunSizes`, a pure function — this
 * module stays testable without a GL context or a DOM.
 */

import { scaleRunSizes, type TextSpec } from './text/text-renderer';
import { composeAffine, type PathSpec } from './stroke/bezier-path';
import { cloneTextPath } from './text/text-on-path';
import { cloneTree, type VectorNode } from './vector/vector-tree';

/** The object-spec fields of a layer node — the shape every carrier sees. */
export interface ObjectSpecs {
  /** Present & non-empty ⇒ a text (object) layer. See `Layer.texts`. */
  texts?: TextSpec[];
  /** Present & non-empty ⇒ a vector path (object) layer. See `Layer.paths`. */
  paths?: PathSpec[];
  /** A vector layer's groups over its shapes (v0.233.0; vector/vector-tree.ts).
   *  Absent = every shape top-level. `paths` stays in its depth-first order. */
  vectorTree?: VectorNode[];
}

/** Every object-spec field, in serialization order — the list to extend. */
export const OBJECT_SPEC_FIELDS = ['texts', 'paths', 'vectorTree'] as const;

/**
 * Pick the object specs off a node **by reference**, for a serializer to spread
 * into its output. Absent fields stay absent, so this adds nothing to a
 * document that has no object layers.
 *
 * The arrays are shared, not copied — correct for a writer that immediately
 * JSON-encodes them, and wrong for anything that keeps the result. Use
 * `cloneObjectSpecs` whenever the copy outlives the call.
 */
export function objectSpecsOf(node: Partial<ObjectSpecs>): ObjectSpecs {
  const out: ObjectSpecs = {};
  if (node.texts !== undefined) out.texts = node.texts;
  if (node.paths !== undefined) out.paths = node.paths;
  if (node.vectorTree !== undefined) out.vectorTree = node.vectorTree;
  return out;
}

/**
 * Deep-copy the object specs off a node — for a duplicate, or an undo snapshot
 * that must not alias the live document.
 *
 * Unlike `animMetaOf`, a shallow pick is NOT a copy here: these are arrays of
 * objects, and `paths` nests two levels further (`subpaths[].anchors[]`). A
 * spread that looks like a copy but shares its nested arrays is a bug this
 * repo has already paid for (docs/learnings.md, "spreading copies the object
 * but keeps the nested array"), so every level is rebuilt.
 */
export function cloneObjectSpecs(node: Partial<ObjectSpecs>): ObjectSpecs {
  const out: ObjectSpecs = {};
  if (node.texts !== undefined) out.texts = node.texts.map(cloneTextSpec);
  if (node.paths !== undefined) out.paths = node.paths.map(clonePathSpec);
  if (node.vectorTree !== undefined) out.vectorTree = cloneTree(node.vectorTree);
  return out;
}

/** Deep copy of one text object (`runs` and a type-on-path path are nested). */
export function cloneTextSpec(spec: TextSpec): TextSpec {
  return {
    ...spec,
    ...(spec.runs ? { runs: spec.runs.map((r) => ({ ...r })) } : {}),
    ...(spec.onPath ? { onPath: cloneTextPath(spec.onPath) } : {}),
  };
}

/** Deep copy of one path object (subpaths → anchors, plus the colour tuples). */
export function clonePathSpec(spec: PathSpec): PathSpec {
  const out: PathSpec = {
    subpaths: spec.subpaths.map((s) => ({ closed: s.closed, anchors: s.anchors.map((a) => ({ ...a })) })),
  };
  if (spec.stroke) out.stroke = { ...spec.stroke, color: [...spec.stroke.color] };
  if (spec.fill) {
    out.fill = { ...spec.fill, color: [...spec.fill.color] };
    const g = spec.fill.gradient;
    if (g) {
      out.fill.gradient = { ...g, transform: { ...g.transform }, stops: g.stops.map((s) => ({ ...s, color: [...s.color] })) };
      if (g.focal) out.fill.gradient.focal = { ...g.focal };
    }
    // A pattern's artwork and placement are copied too (v0.266.0).
    if (spec.fill.pattern) out.fill.pattern = JSON.parse(JSON.stringify(spec.fill.pattern)) as NonNullable<PathSpec['fill']>['pattern'];
    // And a colour field's points (v0.268.0).
    if (spec.fill.field) out.fill.field = JSON.parse(JSON.stringify(spec.fill.field)) as NonNullable<PathSpec['fill']>['field'];
  }
  if (spec.symbol) out.symbol = { ...spec.symbol, transform: { ...spec.symbol.transform } };
  // A clone is the same shape (an undo snapshot, a transform): it keeps its
  // id. Copies that are new shapes drop it (symbols.ts `reinstance`).
  if (spec.id) out.id = spec.id;
  // Glyph outlines fill non-zero: a copy that dropped this re-filled their
  // overlaps even-odd (duplicate layer, canvas resize — v0.231.0 to v0.232.0).
  if (spec.fillRule) out.fillRule = spec.fillRule;
  if (spec.hidden) out.hidden = true;
  if (spec.locked) out.locked = true;
  return out;
}

/** True when the node is an object layer of any kind: text with specs, or a
 *  vector layer (a paths list, even an empty one). */
export function hasObjectSpecs(node: Partial<ObjectSpecs>): boolean {
  return !!node.texts?.length || Array.isArray(node.paths);
}

/**
 * Drop every object spec from a node — the "this layer is pixels now" step,
 * shared by merge-down and the pixel-only ops that auto-rasterize.
 */
export function clearObjectSpecs(node: Partial<ObjectSpecs>): void {
  node.texts = undefined;
  node.paths = undefined;
  node.vectorTree = undefined;
}

/**
 * Make a node's object specs exactly `specs` — an undo restoring what
 * `clearObjectSpecs` dropped, or a duplicate adopting its source's kind.
 * Fields absent from `specs` are cleared, so the node ends up exactly as the
 * snapshot describes rather than keeping leftovers of the kind it used to be.
 */
export function setObjectSpecs(node: Partial<ObjectSpecs>, specs: ObjectSpecs): void {
  node.texts = specs.texts;
  node.paths = specs.paths;
  node.vectorTree = specs.vectorTree;
}

/**
 * Translate every object spec by (dx, dy) document px — the reframe a canvas
 * resize/crop applies to pixels.
 *
 * Path handles (`inX/outX/inY/outY`) are stored **relative to their anchor**,
 * so a translation must not touch them; only the anchors move.
 */
export function translateObjectSpecs(specs: ObjectSpecs, dx: number, dy: number): ObjectSpecs {
  const out: ObjectSpecs = {};
  if (specs.vectorTree) out.vectorTree = cloneTree(specs.vectorTree);
  if (specs.texts) out.texts = specs.texts.map((t) => ({ ...cloneTextSpec(t), x: t.x + dx, y: t.y + dy }));
  if (specs.paths) {
    out.paths = specs.paths.map((p) => {
      const copy = clonePathSpec(p);
      for (const sub of copy.subpaths) {
        for (const a of sub.anchors) {
          a.x += dx;
          a.y += dy;
        }
      }
      // Gradient and symbol placements are document-space maps: they move too.
      const g = copy.fill?.gradient;
      if (g) g.transform = composeAffine({ a: 1, b: 0, c: 0, d: 1, e: dx, f: dy }, g.transform);
      const pat = copy.fill?.pattern;
      if (pat) pat.transform = composeAffine({ a: 1, b: 0, c: 0, d: 1, e: dx, f: dy }, pat.transform);
      const fld = copy.fill?.field;
      if (fld) fld.transform = composeAffine({ a: 1, b: 0, c: 0, d: 1, e: dx, f: dy }, fld.transform);
      if (copy.symbol) copy.symbol.transform = composeAffine({ a: 1, b: 0, c: 0, d: 1, e: dx, f: dy }, copy.symbol.transform);
      return copy;
    });
  }
  return out;
}

/**
 * Scale every object spec by (sx, sy) — the reframe an image resize applies to
 * pixels. Mirrors what `scaleImage` has always done to text, so a text box and
 * a path on the same document scale alike.
 *
 * Path handles are anchor-relative *offsets*, so they scale (unlike a
 * translation, which must leave them alone).
 *
 * A stroke width has no exact answer under a non-uniform scale — it is one
 * number for both axes. It follows `fontSizePx` and takes `sy`, for consistency
 * with the text precedent rather than because the geometry demands it; document
 * resizes are near-uniform in practice.
 */
export function scaleObjectSpecs(specs: ObjectSpecs, sx: number, sy: number): ObjectSpecs {
  const out: ObjectSpecs = {};
  if (specs.vectorTree) out.vectorTree = cloneTree(specs.vectorTree);
  if (specs.texts) {
    out.texts = specs.texts.map((t) => {
      const c = cloneTextSpec(t);
      return {
        ...c,
        x: c.x * sx,
        y: c.y * sy,
        fontSizePx: c.fontSizePx * sy,
        runs: scaleRunSizes(c.runs, sy),
        letterSpacing: c.letterSpacing * sx,
        outlineWidth: c.outlineWidth != null ? c.outlineWidth * sy : c.outlineWidth,
        boxWidth: c.boxWidth != null ? c.boxWidth * sx : c.boxWidth,
      };
    });
  }
  if (specs.paths) {
    out.paths = specs.paths.map((p) => {
      const copy = clonePathSpec(p);
      for (const sub of copy.subpaths) {
        for (const a of sub.anchors) {
          a.x *= sx;
          a.y *= sy;
          if (a.inX !== undefined) a.inX *= sx;
          if (a.inY !== undefined) a.inY *= sy;
          if (a.outX !== undefined) a.outX *= sx;
          if (a.outY !== undefined) a.outY *= sy;
        }
      }
      if (copy.stroke) copy.stroke.size *= sy;
      const m = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
      const g = copy.fill?.gradient;
      if (g) g.transform = composeAffine(m, g.transform);
      const pat = copy.fill?.pattern;
      if (pat) pat.transform = composeAffine(m, pat.transform);
      const fld = copy.fill?.field;
      if (fld) fld.transform = composeAffine(m, fld.transform);
      if (copy.symbol) copy.symbol.transform = composeAffine(m, copy.symbol.transform);
      return copy;
    });
  }
  return out;
}

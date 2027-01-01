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
 * agree. The runtime imports are pure functions — this
 * module stays testable without a GL context or a DOM.
 */

import { scaleRunSizes, type TextSpec } from './text/text-renderer';
import { reframeMotion } from './anim/motion';
import { affinePathSpec, type PathSpec } from './stroke/bezier-path';
import { cloneTextPath } from './text/text-on-path';
import { cloneTree, type VectorNode } from './vector/vector-tree';

interface Size {
  width: number;
  height: number;
}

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

/** Deep copy of one path object: everything it holds, plain data by
 *  construction. This listed the fields to copy until v0.276.0, and fell
 *  behind: a duplicated layer or a resized canvas lost its shapes' extra fills
 *  and strokes, effects, opacity, blend and connector links. */
export function clonePathSpec(spec: PathSpec): PathSpec {
  return JSON.parse(JSON.stringify(spec)) as PathSpec;
}

/** A path object where (x, y) has gone to (x·sx + dx, y·sy + dy). */
function reframePath(p: PathSpec, sx: number, sy: number, dx: number, dy: number, doc: Size): PathSpec {
  const out = affinePathSpec(clonePathSpec(p), { a: sx, b: 0, c: 0, d: sy, e: dx, f: dy });
  if (p.stroke) out.stroke!.size = p.stroke.size * sy; // as text takes it
  const motion = reframeMotion(p.motion, sx, sy, dx, dy, doc);
  if (motion) out.motion = motion;
  return out;
}

/** The groups' own measures and motion, reframed the same way. */
function reframeTree(tree: readonly VectorNode[], sx: number, sy: number, dx: number, dy: number, doc: Size): VectorNode[] {
  const k = Math.sqrt(Math.abs(sx * sy));
  const out = cloneTree(tree);
  const walk = (ns: VectorNode[]) => {
    for (const n of ns) {
      if (n.kind !== 'group') continue;
      const g = n.group;
      if (g.solid3d) g.solid3d = { ...g.solid3d, depth: g.solid3d.depth * k, offset: g.solid3d.offset * k };
      if (g.livePaint) g.livePaint = { ...g.livePaint, gap: g.livePaint.gap * k };
      if (g.motion) g.motion = reframeMotion(g.motion, sx, sy, dx, dy, doc);
      walk(n.children);
    }
  };
  walk(out);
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
export function translateObjectSpecs(specs: ObjectSpecs, dx: number, dy: number, doc: Size): ObjectSpecs {
  const out: ObjectSpecs = {};
  if (specs.vectorTree) out.vectorTree = reframeTree(specs.vectorTree, 1, 1, dx, dy, doc);
  if (specs.texts) out.texts = specs.texts.map((t) => ({ ...cloneTextSpec(t), x: t.x + dx, y: t.y + dy }));
  if (specs.paths) out.paths = specs.paths.map((p) => reframePath(p, 1, 1, dx, dy, doc));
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
export function scaleObjectSpecs(specs: ObjectSpecs, sx: number, sy: number, doc: Size): ObjectSpecs {
  const out: ObjectSpecs = {};
  if (specs.vectorTree) out.vectorTree = reframeTree(specs.vectorTree, sx, sy, 0, 0, doc);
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
  if (specs.paths) out.paths = specs.paths.map((p) => reframePath(p, sx, sy, 0, 0, doc));
  return out;
}

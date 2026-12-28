import type { PathSpec } from '../stroke/bezier-path';
import { withoutShadow } from './effects';
import { outlineStrokeSpecs } from './offset';
import { clipMultiPolys, multiPolyToSubpaths, specArea, styled, type MultiPoly } from './pathfinder';
import { hasPattern, patternTiles } from './pattern-fill';
import { geometryBox } from './selection-transform';

/** Most shapes one pattern fill expands into. */
export const MAX_EXPANDED_PIECES = 5000;

/**
 * Expand a pattern fill (v0.266.0; Expand Appearance): every tile's shapes
 * cut to the shape and to the tile's cell, as plain filled shapes (a tile's
 * lines are outlined first), in drawing order, each at its own opacity times
 * the fill's. The shape's own stroke stays on top as a shape of its own. A
 * drop shadow is dropped: it cannot be a vector shape.
 *
 * Null when the shape has no pattern fill. `tooMany` when the pattern is too
 * fine (more tiles or pieces than the limits): nothing is expanded then.
 */
export function expandPatternFill(input: PathSpec): { specs: PathSpec[]; failed: boolean; tooMany?: boolean } | null {
  const spec = withoutShadow(input);
  const f = spec.fill;
  if (!hasPattern(f)) return null;
  const box = geometryBox([spec]);
  const tiles = box ? patternTiles(f, box) : null;
  if (!tiles) return { specs: [], failed: false, tooMany: true };
  const region = specArea(spec);
  const pieces: PathSpec[] = [];
  let failed = false;
  for (const t of tiles) {
    const cell: MultiPoly = [[t.cell.map((p) => [p.x, p.y] as [number, number])]];
    const clip = clipMultiPolys('intersect', [region, cell]);
    failed ||= clip.failed;
    if (!clip.result.length) continue;
    for (const s of t.shapes) {
      // The tile shape's paints as filled areas: its fill, then its line.
      const parts: PathSpec[] = [];
      if (s.fill && s.fill.opacity > 0) parts.push({ ...s, stroke: undefined });
      if (s.stroke && s.stroke.size > 0 && s.stroke.opacity > 0) {
        const o = outlineStrokeSpecs({ ...s, fill: undefined });
        failed ||= o.failed;
        parts.push(...o.specs);
      }
      for (const p of parts) {
        if (!p.fill) continue;
        const cut = clipMultiPolys('intersect', [specArea(p), clip.result]);
        failed ||= cut.failed;
        if (!cut.result.length) continue;
        const subpaths = multiPolyToSubpaths(cut.result);
        if (!subpaths.length) continue;
        pieces.push(styled({ ...p, fill: { ...p.fill, opacity: p.fill.opacity * f.opacity } }, subpaths));
        if (pieces.length > MAX_EXPANDED_PIECES) return { specs: [], failed, tooMany: true };
      }
    }
  }
  // The shape's own line, on top (it keeps the shape's id, so links stay).
  if (spec.stroke) {
    const { fill: _f, ...line } = spec;
    void _f;
    pieces.push(line);
  }
  return { specs: pieces, failed };
}

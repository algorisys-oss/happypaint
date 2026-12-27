import { flattenSubpath, type PathSpec, type Pt } from '../stroke/bezier-path';
import { pointInPolygon } from '../panel/panel-geometry';

/**
 * lasso-select — the vector toolbox's Lasso (Phase 1b, v0.259.1): draw round
 * shapes to select them. A shape is picked when any part of its outline lies
 * inside the drawn loop (the loop closes itself), as a marquee picks any
 * shape it touches; a loop drawn wholly inside a big shape picks it too.
 * Pure: document-space points in, indexes out.
 */

/** The indexes of `specs` the loop `poly` takes. Fewer than 3 points: none. */
export function objectsInLasso(specs: readonly PathSpec[], poly: readonly Pt[]): number[] {
  if (poly.length < 3) return [];
  const out: number[] = [];
  specs.forEach((spec, i) => {
    for (const sub of spec.subpaths) {
      const pts = flattenSubpath(sub, 4);
      if (pts.some((p) => pointInPolygon(p, poly as Pt[]))) {
        out.push(i);
        return;
      }
      // A loop inside a closed shape touches no outline point.
      if (sub.closed && pts.length >= 3 && pointInPolygon(poly[0], pts)) {
        out.push(i);
        return;
      }
    }
  });
  return out;
}

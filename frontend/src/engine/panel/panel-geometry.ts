/**
 * panel-geometry — the polygon maths behind manga panels (docs/manga-spec.md
 * P6), as pure functions.
 *
 * A panel is a closed polygon in document space. Everything an artist does to
 * one is a polygon operation: draw a frame (`rectOutline`), slice it in two
 * (`splitPolygonByLine`), and pull the edges in to leave a gutter between
 * neighbours (`insetPolygon`). None of it needs GL, a document or a layer, so
 * it lives here and is exhaustively testable — the same split that made the
 * speed-line generator provable.
 *
 * **Convexity is an assumption, and a fair one.** Panels start as rectangles
 * and are made by cutting existing panels with straight lines, and a straight
 * cut through a convex polygon yields two convex polygons. `insetPolygon` and
 * `splitPolygonByLine` both rely on that; irregular concave frames would need
 * a real offsetting library, and the model deliberately does not have them yet.
 */

export interface Pt {
  x: number;
  y: number;
}

/** A rectangle from two opposite corners, clockwise from the top-left. */
export function rectOutline(a: Pt, b: Pt): Pt[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/**
 * Signed area (shoelace). Positive for a counter-clockwise ring in maths
 * convention — which is **clockwise on screen**, because document y grows
 * downward. Callers mostly want `Math.abs`; the sign is here because winding
 * decides which way "inward" is for the inset.
 */
export function polygonArea(pts: Pt[]): number {
  if (pts.length < 3) return 0;
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  }
  return a / 2;
}

/**
 * Even-odd ray cast. Points exactly on an edge are not guaranteed either way —
 * a panel hit-test does not need that decided, and pretending otherwise invites
 * a caller to rely on it.
 */
export function pointInPolygon(p: Pt, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j];
    const b = pts[i];
    if (a.y > p.y === b.y > p.y) continue;
    const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
    if (p.x < x) inside = !inside;
  }
  return inside;
}

/** Intersection of the infinite lines p+t·r and q+u·s, or null when parallel. */
function lineIntersect(p: Pt, r: Pt, q: Pt, s: Pt): Pt | null {
  const denom = r.x * s.y - r.y * s.x;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / denom;
  return { x: p.x + t * r.x, y: p.y + t * r.y };
}

/**
 * Pull every edge inward by `d` — this is where gutter width lives, since the
 * gutter between two panels is each of them inset by half of it.
 *
 * Each edge is moved along its inward normal and consecutive offset lines are
 * re-intersected, so corners stay sharp instead of being rounded or clipped.
 * Returns the polygon unchanged for `d <= 0`, and `[]` when the inset consumes
 * it — a panel thinner than its own gutter has no interior, and returning a
 * self-intersecting husk would be worse than returning nothing.
 */
export function insetPolygon(pts: Pt[], d: number): Pt[] {
  if (pts.length < 3 || d <= 0) return pts.slice();
  // Winding decides which side "inward" is; normalise so the maths below is
  // written once rather than twice with a flipped sign.
  const ring = polygonArea(pts) > 0 ? pts.slice() : pts.slice().reverse();
  const n = ring.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n];
    const cur = ring[i];
    const next = ring[(i + 1) % n];
    const off = (a: Pt, b: Pt): [Pt, Pt] => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (dy / len) * d;
      const ny = (-dx / len) * d;
      return [
        { x: a.x + nx, y: a.y + ny },
        { x: b.x + nx, y: b.y + ny },
      ];
    };
    const [a1, a2] = off(prev, cur);
    const [b1, b2] = off(cur, next);
    const hit = lineIntersect(a1, { x: a2.x - a1.x, y: a2.y - a1.y }, b1, { x: b2.x - b1.x, y: b2.y - b1.y });
    out.push(hit ?? a2); // parallel edges (a straight join) keep the offset point
  }
  // Collapsed: the inset ate the polygon and the offset lines crossed over,
  // leaving a folded husk. Neither area sign nor "is it inside the original"
  // detects this reliably — over-shooting on BOTH axes flips the winding twice,
  // so the sign is unchanged, and the husk still sits geometrically inside.
  //
  // The exact tell is that a folded edge runs BACKWARDS relative to the edge it
  // came from: offsetting can move an edge, never reverse it. So compare each
  // offset edge's direction against its original.
  if (out.length < 3 || Math.abs(polygonArea(out)) < 1e-9) return [];
  for (let i = 0; i < n; i++) {
    const oa = ring[i];
    const ob = ring[(i + 1) % n];
    const na = out[i];
    const nb = out[(i + 1) % n];
    if ((ob.x - oa.x) * (nb.x - na.x) + (ob.y - oa.y) * (nb.y - na.y) < 0) return [];
  }
  return polygonArea(pts) > 0 ? out : out.reverse();
}

/**
 * Cut a convex polygon with the infinite line through `a`→`b`.
 *
 * Returns the two halves, `left` being the side the line's normal points away
 * from. A cut that misses the polygon returns the whole thing on one side and
 * `[]` on the other, rather than throwing — a stray drag across empty canvas is
 * a normal thing for a user to do.
 */
export function splitPolygonByLine(pts: Pt[], a: Pt, b: Pt): { left: Pt[]; right: Pt[] } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (pts.length < 3 || (dx === 0 && dy === 0)) return { left: pts.map((q) => ({ x: q.x, y: q.y })), right: [] };
  const side = (p: Pt) => (p.x - a.x) * dy - (p.y - a.y) * dx;

  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    const sc = side(cur);
    const sn = side(next);
    // Copies, never the input's own points, and never one object in both
    // halves: before v0.256.4 the halves shared points with each other and
    // with the old outline, so whatever wrote into one (the UI store's
    // reconcile did) collapsed the other — every split's new half.
    if (sc <= 0) left.push({ x: cur.x, y: cur.y });
    if (sc >= 0) right.push({ x: cur.x, y: cur.y });
    // Strictly crossing: add the intersection to both halves so the cut edge is
    // shared exactly, leaving no sliver of gap between the two panels.
    if ((sc < 0 && sn > 0) || (sc > 0 && sn < 0)) {
      const t = sc / (sc - sn);
      const p = { x: cur.x + (next.x - cur.x) * t, y: cur.y + (next.y - cur.y) * t };
      left.push(p);
      right.push({ x: p.x, y: p.y });
    }
  }
  return {
    left: left.length >= 3 ? left : [],
    right: right.length >= 3 ? right : [],
  };
}

/**
 * Coverage map for a panel's interior: the outline pulled in by half the
 * gutter, rasterised with anti-aliased edges.
 *
 * Half the gutter, because a gutter is the gap *between* two panels — each of
 * the pair gives up half of it. Getting that wrong doubles every gap on the
 * page.
 *
 * Pure: numbers in, a coverage buffer out. The GPU side only has to upload it,
 * which keeps the part that decides what a panel looks like testable without a
 * context. Returns null when the panel has no interior left — a frame thinner
 * than its own gutter.
 */
export function panelMaskCoverage(
  outline: Pt[],
  gutter: number,
  width: number,
  height: number,
  rasterize: (cov: Uint8Array, w: number, h: number, contours: Pt[][]) => void,
): Uint8Array | null {
  if (outline.length < 3 || width <= 0 || height <= 0) return null;
  const inner = gutter > 0 ? insetPolygon(outline, gutter / 2) : outline;
  if (inner.length < 3) return null;
  const cov = new Uint8Array(width * height);
  rasterize(cov, width, height, [inner]);
  return cov;
}

/**
 * The closed outline a panel's border ink is stroked along: the frame pulled in
 * by half its gutter, i.e. exactly the edge the clip mask cuts at.
 *
 * The border therefore straddles the clip boundary — half the stroke over the
 * art, half over the gutter. That is what a drawn frame does on paper, and it
 * is why the border cannot live *inside* the panel group: the group is clipped,
 * so the outer half of its own frame would be cut away.
 *
 * Null when the panel has no interior to frame.
 */
export function panelBorderOutline(outline: Pt[], gutter: number): Pt[] | null {
  if (outline.length < 3) return null;
  const ring = gutter > 0 ? insetPolygon(outline, gutter / 2) : outline;
  return ring.length >= 3 ? ring : null;
}

/**
 * The outline vertex nearest `p`, within `maxDist` — the panel tool's corner
 * grab. Index rather than the point itself, because the caller has to write
 * back into the same slot.
 *
 * Vertices win over edges in the tool's hit-test, so the threshold here is
 * checked first and can afford to be the more generous of the two: a corner is
 * also on two edges, and grabbing one to reshape is the commoner intent.
 */
export function nearestVertex(pts: Pt[], p: Pt, maxDist: number): number {
  let best = -1;
  let bestD = maxDist;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - p.x, pts[i].y - p.y);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Perpendicular distance from `p` to the segment a→b (not the infinite line). */
export function distanceToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  // Clamp the projection to the segment so the ends measure to the endpoint,
  // not to a point out along the infinite line.
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Distance from `p` to the nearest edge of the closed polygon — the tool's
 * "grabbed the frame line" test, which is what moves a whole panel.
 *
 * Unsigned: inside and outside the frame read alike, so the band is symmetric
 * about the line, the way the drawn border is.
 */
export function distanceToPolygonEdge(pts: Pt[], p: Pt): number {
  if (pts.length < 2) return Infinity;
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = distanceToSegment(p, pts[i], pts[(i + 1) % pts.length]);
    if (d < best) best = d;
  }
  return best;
}

/** Slide a whole outline by a delta — moving a frame without touching the art. */
export function translateOutline(pts: Pt[], dx: number, dy: number): Pt[] {
  return pts.map((q) => ({ x: q.x + dx, y: q.y + dy }));
}

/** Shortest distance between segments ab and cd (0 when they cross). */
function segmentDistance(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const cross = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(distanceToSegment(a, c, d), distanceToSegment(b, c, d), distanceToSegment(c, a, b), distanceToSegment(d, a, b));
}

/**
 * True when a closed `ring`, stroked `halfWidth` either side of its line,
 * stays wholly outside `area` (a closed polygon). Used when a page made
 * before v0.256.4 is converted to a border per panel: a panel's art may then
 * come out on the other side of another panel's frame, which only shows where
 * that frame's ink reaches into the other panel. Pure.
 */
export function ringClearsPolygon(ring: Pt[], area: Pt[], halfWidth: number): boolean {
  if (ring.length < 2 || area.length < 3) return true;
  if (ring.some((p) => pointInPolygon(p, area)) || area.some((p) => pointInPolygon(p, ring))) return false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    for (let j = 0; j < area.length; j++) {
      if (segmentDistance(a, b, area[j], area[(j + 1) % area.length]) <= halfWidth) return false;
    }
  }
  return true;
}

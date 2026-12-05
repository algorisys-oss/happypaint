/**
 * smart-snap — Illustrator's smart guides for vector work: a dragged shape,
 * a resized side, a moved point or a new anchor lines up with the other
 * shapes (their edges, centres and anchor points), the artboards, the
 * document and axis-aligned guide lines, and the overlay shows what it lined
 * up with.
 *
 * Pure maths. The canvas builds `SnapTargets` once when a drag starts (from
 * everything the drag is *not* moving), then queries it per pointer move:
 * sorted lists for the x and y values (binary search) and a grid hash for
 * the anchor points, so a drawing with thousands of shapes costs a few
 * comparisons a frame.
 *
 * Lines are segments, not full-canvas rules: each spans the target it came
 * from and the thing being snapped, as in Illustrator.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A value to snap to on one axis, with the extent of its source along the
 *  other axis (for drawing). `lo`/`hi` of ±Infinity: a full-length guide. */
interface AxisTarget {
  v: number;
  lo: number;
  hi: number;
}

/** What a drag can snap to. Build with `buildSnapTargets`. */
export interface SnapTargets {
  /** x values (vertical lines), sorted by `v`. */
  xs: AxisTarget[];
  /** y values (horizontal lines), sorted by `v`. */
  ys: AxisTarget[];
  /** Anchor points, hashed by cell. */
  anchors: Map<string, Pt[]>;
  cell: number;
  /** Grid step in doc px (0 = no grid snapping). */
  grid: number;
  /** The boxes themselves, for equal spacing (v0.239.0). */
  boxes: Box[];
}

/** A guide segment to draw: `axis: 'x'` is the vertical line x = `at` from
 *  y = `from` to y = `to`; `'y'` the horizontal one. */
export interface SnapLine {
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}

/** An equal gap to draw: along `axis`, from `from` to `to`, at `at` on the
 *  other axis (a short bar with end ticks). */
export interface SnapGap {
  axis: 'x' | 'y';
  from: number;
  to: number;
  at: number;
}

export interface SnapHint {
  lines: SnapLine[];
  /** Equal spacing: the gaps that came out equal. */
  gaps?: SnapGap[];
  /** Matched points (× marks); an anchor hit is the first, with `ring`. */
  points: Pt[];
  ring?: Pt;
  /** Rotation (v0.241.10): the edge the turned shape came parallel to. */
  segs?: { a: Pt; b: Pt }[];
}

export const NO_HINT: SnapHint = { lines: [], points: [] };

const CELL = 64;
const key = (cx: number, cy: number) => `${cx},${cy}`;

/**
 * The targets for a drag.
 * - `boxes`: the other shapes' geometry boxes, text boxes, artboards, the
 *   document — each gives its left / centre / right and top / middle / bottom.
 * - `anchors`: the other shapes' anchor points (point snapping, and alignment
 *   with them).
 * - `guides`: axis-aligned guide lines (`{ x }` vertical, `{ y }` horizontal).
 * - `grid`: the grid step when grid snapping is on, else 0.
 */
export function buildSnapTargets(opts: {
  boxes: readonly Box[];
  anchors?: readonly Pt[];
  guides?: readonly ({ x: number } | { y: number })[];
  grid?: number;
}): SnapTargets {
  const xs: AxisTarget[] = [];
  const ys: AxisTarget[] = [];
  for (const b of opts.boxes) {
    if (!(b.width >= 0 && b.height >= 0) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    const x1 = b.x + b.width;
    const y1 = b.y + b.height;
    for (const v of [b.x, b.x + b.width / 2, x1]) xs.push({ v, lo: b.y, hi: y1 });
    for (const v of [b.y, b.y + b.height / 2, y1]) ys.push({ v, lo: b.x, hi: x1 });
  }
  const anchors = new Map<string, Pt[]>();
  for (const p of opts.anchors ?? []) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    xs.push({ v: p.x, lo: p.y, hi: p.y });
    ys.push({ v: p.y, lo: p.x, hi: p.x });
    const k = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL));
    const list = anchors.get(k);
    if (list) list.push({ x: p.x, y: p.y });
    else anchors.set(k, [{ x: p.x, y: p.y }]);
  }
  for (const g of opts.guides ?? []) {
    if ('x' in g) xs.push({ v: g.x, lo: -Infinity, hi: Infinity });
    else ys.push({ v: g.y, lo: -Infinity, hi: Infinity });
  }
  xs.sort((a, b) => a.v - b.v);
  ys.sort((a, b) => a.v - b.v);
  const boxes = opts.boxes.filter((b) => b.width >= 0 && b.height >= 0 && Number.isFinite(b.x) && Number.isFinite(b.y)).map((b) => ({ ...b }));
  return { xs, ys, anchors, cell: CELL, grid: Math.max(0, opts.grid ?? 0), boxes };
}

/** First index with `list[i].v >= v`. */
function lowerBound(list: readonly AxisTarget[], v: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].v < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The nearest target value to `v` within `tol` (grid included), or null. */
function nearest(list: readonly AxisTarget[], grid: number, v: number, tol: number): number | null {
  let best: number | null = null;
  let bestD = tol;
  const i = lowerBound(list, v);
  for (const j of [i - 1, i]) {
    const t = list[j];
    if (!t) continue;
    const d = Math.abs(t.v - v);
    if (d <= bestD) {
      bestD = d;
      best = t.v;
    }
  }
  if (grid > 0) {
    const g = Math.round(v / grid) * grid;
    // A shape beats the grid at the same distance: it is what the eye sees.
    if (Math.abs(g - v) < bestD || (best === null && Math.abs(g - v) <= tol)) best = g;
  }
  return best;
}

const EPS = 1e-6;

/** The extent along the other axis of every target exactly at `v`. */
function extentAt(list: readonly AxisTarget[], v: number): { lo: number; hi: number } | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = lowerBound(list, v - EPS); i < list.length && list[i].v <= v + EPS; i++) {
    lo = Math.min(lo, list[i].lo);
    hi = Math.max(hi, list[i].hi);
  }
  return lo <= hi ? { lo, hi } : null;
}

/** A line at `v` on `axis` joining what is there with [lo, hi] of the thing
 *  being snapped; null when nothing but the grid is there. */
function lineAt(t: SnapTargets, axis: 'x' | 'y', v: number, lo: number, hi: number): SnapLine | null {
  const e = extentAt(axis === 'x' ? t.xs : t.ys, v);
  if (!e) return null;
  return { axis, at: v, from: Math.min(e.lo, lo), to: Math.max(e.hi, hi) };
}

/** Snap one value on one axis (a resized side, a point's x or y). */
export function snapValue(t: SnapTargets, axis: 'x' | 'y', v: number, tol: number): number | null {
  return nearest(axis === 'x' ? t.xs : t.ys, t.grid, v, tol);
}

/**
 * Equal spacing on one axis (Illustrator's smart guides): among the boxes in
 * the moving box's row (overlapping it on the other axis, not containing
 * it), its nearest neighbours before and after. Candidates: the place that
 * makes both gaps equal, and the places that repeat a gap already found
 * between two neighbouring boxes of the row. Returns the nearest shift within
 * `tol` and the gaps to draw, or null.
 */
export function snapSpacing(t: SnapTargets, box: Box, tol: number, axis: 'x' | 'y'): { d: number; gaps: SnapGap[] } | null {
  const lo = (b: Box) => (axis === 'x' ? b.x : b.y);
  const size = (b: Box) => (axis === 'x' ? b.width : b.height);
  const hi = (b: Box) => lo(b) + size(b);
  const olo = (b: Box) => (axis === 'x' ? b.y : b.x);
  const ohi = (b: Box) => olo(b) + (axis === 'x' ? b.height : b.width);
  const row = t.boxes.filter((b) => olo(b) < ohi(box) && ohi(b) > olo(box) && !(lo(b) <= lo(box) && hi(b) >= hi(box)) && size(b) > 0);
  if (!row.length) return null;
  const mid = lo(box) + size(box) / 2;
  const before = row.filter((b) => hi(b) <= mid).sort((a, b) => hi(b) - hi(a))[0];
  const after = row.filter((b) => lo(b) >= mid).sort((a, b) => lo(a) - lo(b))[0];
  // Gaps already in the row: between neighbours, sorted by position.
  const sorted = [...row].sort((a, b) => lo(a) - lo(b));
  const existing: { g: number; a: Box; b: Box }[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const g = lo(sorted[i + 1]) - hi(sorted[i]);
    if (g > 0.5) existing.push({ g, a: sorted[i], b: sorted[i + 1] });
  }
  const at = (olo(box) + ohi(box)) / 2;
  const bar = (from: number, to: number, a: Box, b?: Box): SnapGap => ({ axis, from, to, at: b ? (Math.max(olo(a), olo(b)) + Math.min(ohi(a), ohi(b))) / 2 : at });
  const cands: { d: number; gaps: SnapGap[] }[] = [];
  if (before && after) {
    const g = (lo(after) - hi(before) - size(box)) / 2;
    if (g > 0.5) {
      const p = hi(before) + g;
      cands.push({ d: p - lo(box), gaps: [bar(hi(before), p, before), bar(p + size(box), lo(after), after)] });
    }
  }
  for (const e of existing) {
    if (before && e.b !== after) {
      const p = hi(before) + e.g;
      cands.push({ d: p - lo(box), gaps: [bar(hi(before), p, before), bar(hi(e.a), lo(e.b), e.a, e.b)] });
    }
    if (after && e.a !== before) {
      const p = lo(after) - e.g - size(box);
      cands.push({ d: p - lo(box), gaps: [bar(p + size(box), lo(after), after), bar(hi(e.a), lo(e.b), e.a, e.b)] });
    }
  }
  let best: { d: number; gaps: SnapGap[] } | null = null;
  for (const c of cands) if (Math.abs(c.d) <= tol && (!best || Math.abs(c.d) < Math.abs(best.d))) best = c;
  return best;
}

/**
 * Snap a moved box: its left / centre / right to the nearest x target, its
 * top / middle / bottom to the nearest y target, each axis on its own.
 * Returns the shift to add and the lines (every edge of the result that sits
 * on a target, so two edges matching at once both show).
 */
export function snapMove(t: SnapTargets, box: Box, tol: number): { dx: number; dy: number; hint: SnapHint } {
  const pick = (axis: 'x' | 'y', vals: number[]): number => {
    let best = 0;
    let bestD = Infinity;
    for (const v of vals) {
      const s = snapValue(t, axis, v, tol);
      if (s !== null && Math.abs(s - v) < bestD) {
        bestD = Math.abs(s - v);
        best = s - v;
      }
    }
    return best;
  };
  let dx = pick('x', [box.x, box.x + box.width / 2, box.x + box.width]);
  let dy = pick('y', [box.y, box.y + box.height / 2, box.y + box.height]);
  const edgeX = dx !== 0 || snappedExact(t, 'x', box);
  const edgeY = dy !== 0 || snappedExact(t, 'y', box);
  // Equal spacing wins an axis when it is nearer than any edge (or there is none).
  const gaps: SnapGap[] = [];
  const sx = snapSpacing(t, box, tol, 'x');
  let spacedX = false;
  if (sx && (!edgeX || Math.abs(sx.d) < Math.abs(dx))) {
    dx = sx.d;
    spacedX = true;
  }
  const sy = snapSpacing(t, { ...box, x: box.x + dx }, tol, 'y');
  let spacedY = false;
  if (sy && (!edgeY || Math.abs(sy.d) < Math.abs(dy))) {
    dy = sy.d;
    spacedY = true;
  }
  const r = { x: box.x + dx, y: box.y + dy, width: box.width, height: box.height };
  const hint = boxHint(t, r, !spacedX && (dx !== 0 || snappedExact(t, 'x', r)), !spacedY && (dy !== 0 || snappedExact(t, 'y', r)));
  if (spacedX) gaps.push(...sx!.gaps);
  if (spacedY) gaps.push(...sy!.gaps.map((g) => g));
  return { dx, dy, hint: gaps.length ? { ...hint, gaps } : hint };
}

/** Does an edge of `r` already sit exactly on a target (a zero shift)? */
function snappedExact(t: SnapTargets, axis: 'x' | 'y', r: Box): boolean {
  const list = axis === 'x' ? t.xs : t.ys;
  const vals = axis === 'x' ? [r.x, r.x + r.width / 2, r.x + r.width] : [r.y, r.y + r.height / 2, r.y + r.height];
  return vals.some((v) => extentAt(list, v) !== null);
}

/** The lines for a box at its final place. */
function boxHint(t: SnapTargets, r: Box, onX: boolean, onY: boolean): SnapHint {
  const lines: SnapLine[] = [];
  const points: Pt[] = [];
  if (onX) {
    for (const v of [r.x, r.x + r.width / 2, r.x + r.width]) {
      const l = lineAt(t, 'x', v, r.y, r.y + r.height);
      if (l) lines.push(l);
    }
  }
  if (onY) {
    for (const v of [r.y, r.y + r.height / 2, r.y + r.height]) {
      const l = lineAt(t, 'y', v, r.x, r.x + r.width);
      if (l) lines.push(l);
    }
  }
  for (const l of lines) {
    if (Number.isFinite(l.from)) points.push(l.axis === 'x' ? { x: l.at, y: l.from } : { x: l.from, y: l.at });
    if (Number.isFinite(l.to)) points.push(l.axis === 'x' ? { x: l.at, y: l.to } : { x: l.to, y: l.at });
  }
  return { lines, points };
}

/**
 * Snap a point (a moved anchor, a Pen anchor, a Shape corner, a resize
 * handle). An anchor within `tol` wins outright (the ring); otherwise x and
 * y each align with the nearest target on their own. `sides` limits which
 * axes may move (a side handle moves one).
 */
export function snapPoint(
  t: SnapTargets,
  p: Pt,
  tol: number,
  sides: { x: boolean; y: boolean } = { x: true, y: true },
): { p: Pt; hint: SnapHint; snapped: boolean } {
  if (sides.x && sides.y) {
    const a = nearestAnchor(t, p, tol);
    if (a) return { p: { ...a }, hint: { lines: [], points: [], ring: { ...a } }, snapped: true };
  }
  const sx = sides.x ? snapValue(t, 'x', p.x, tol) : null;
  const sy = sides.y ? snapValue(t, 'y', p.y, tol) : null;
  const out = { x: sx ?? p.x, y: sy ?? p.y };
  const lines: SnapLine[] = [];
  if (sx !== null) {
    const l = lineAt(t, 'x', sx, out.y, out.y);
    if (l) lines.push(l);
  }
  if (sy !== null) {
    const l = lineAt(t, 'y', sy, out.x, out.x);
    if (l) lines.push(l);
  }
  const points = lines.length ? [{ ...out }] : [];
  return { p: out, hint: { lines, points }, snapped: sx !== null || sy !== null };
}

/** The nearest anchor within `tol`, or null. */
export function nearestAnchor(t: SnapTargets, p: Pt, tol: number): Pt | null {
  const c = t.cell;
  const r = Math.max(1, Math.ceil(tol / c));
  const cx = Math.floor(p.x / c);
  const cy = Math.floor(p.y / c);
  let best: Pt | null = null;
  let bestD = tol;
  for (let i = cx - r; i <= cx + r; i++) {
    for (let j = cy - r; j <= cy + r; j++) {
      for (const a of t.anchors.get(key(i, j)) ?? []) {
        const d = Math.hypot(a.x - p.x, a.y - p.y);
        if (d <= bestD) {
          bestD = d;
          best = a;
        }
      }
    }
  }
  return best;
}

// ── Rotation (v0.241.10) ──

/** A straight edge: its direction (radians, mod π) and its end points. */
export interface Edge {
  angle: number;
  a: Pt;
  b: Pt;
}

interface EdgeShape {
  subpaths: { closed: boolean; anchors: { x: number; y: number; in?: Pt; out?: Pt }[] }[];
}

/** Direction of a → b, folded into [0, π). */
const fold = (a: number): number => ((a % Math.PI) + Math.PI) % Math.PI;

/**
 * The straight edges of shapes (a segment whose handles both lie on it, or
 * have none), longest first, at most `max`, shorter than `minLen` doc px
 * skipped. Curves have no single direction, so they do not count.
 */
export function straightEdges(specs: readonly EdgeShape[], minLen = 4, max = 4000): Edge[] {
  const out: Edge[] = [];
  const onLine = (a: Pt, b: Pt, h: Pt | undefined): boolean => {
    if (!h) return true;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = Math.hypot(dx, dy) || 1;
    return Math.abs((h.x - a.x) * dy - (h.y - a.y) * dx) / L < 0.01;
  };
  for (const spec of specs) {
    for (const sp of spec.subpaths) {
      const n = sp.anchors.length;
      const segs = sp.closed ? n : n - 1;
      for (let i = 0; i < segs; i++) {
        const p = sp.anchors[i];
        const q = sp.anchors[(i + 1) % n];
        const len = Math.hypot(q.x - p.x, q.y - p.y);
        if (len < minLen || !onLine(p, q, p.out) || !onLine(p, q, q.in)) continue;
        out.push({ angle: fold(Math.atan2(q.y - p.y, q.x - p.x)), a: { x: p.x, y: p.y }, b: { x: q.x, y: q.y } });
      }
    }
  }
  out.sort((e, f) => Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y) - Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y));
  return out.slice(0, max);
}

/**
 * Snap a rotation so one of the turning shape's edges (`own`, as they are
 * before the turn) comes parallel to a target edge (other shapes', and the
 * document's axes). `angle` is the rotation the pointer asks for; the result
 * is the nearest rotation within `tol` radians that lines an own edge up with
 * a target, and that target (to highlight), or null.
 */
export function snapRotation(own: readonly Edge[], targets: readonly Edge[], angle: number, tol: number): { angle: number; target: Edge } | null {
  let best: { angle: number; target: Edge } | null = null;
  let bestD = tol;
  // A shape's own edges repeat directions (a rectangle: two); one of each.
  const dirs = [...new Map(own.slice(0, 64).map((e) => [Math.round(e.angle * 1e4), e.angle] as const)).values()];
  for (const t of targets) {
    for (const o of dirs) {
      // Rotations that put o on t: t − o + kπ; the one nearest `angle`.
      const base = t.angle - o;
      const k = Math.round((angle - base) / Math.PI);
      const cand = base + k * Math.PI;
      const d = Math.abs(cand - angle);
      if (d < bestD) {
        bestD = d;
        best = { angle: cand, target: t };
      }
    }
  }
  return best;
}

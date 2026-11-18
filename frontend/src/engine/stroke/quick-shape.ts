/**
 * QuickShape — recognise a freehand stroke as an ideal line / ellipse /
 * rectangle / polygon (Procreate's "draw and hold"), and edit the result via
 * handles (corner resize, rotate, vertex drag). Pure geometry on document-space
 * points; the caller re-strokes the sampled path through the brush engine.
 */

export interface Pt {
  x: number;
  y: number;
}

export type QuickShape =
  | { kind: 'line'; a: Pt; b: Pt }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; rot: number }
  | { kind: 'rect'; cx: number; cy: number; hw: number; hh: number; rot: number }
  | { kind: 'polygon'; pts: Pt[] };

export interface Handle {
  id: string;
  x: number;
  y: number;
}

const MIN_POINTS = 8;
const MIN_DIAG = 24; // px — ignore tiny scribbles
const ROT_MARGIN = 22; // doc px beyond the shape for the rotate handle (fallback)

/** Rotation snap under Shift, in radians (15°) — shared with the Shape tool. */
export const ANGLE_STEP = Math.PI / 12;

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function rotatePt(p: Pt, c: Pt, ang: number): Pt {
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + cos * dx - sin * dy, y: c.y + sin * dx + cos * dy };
}

function perpDist(p: Pt, a: Pt, b: Pt): number {
  const len = Math.max(1e-6, dist(a, b));
  return Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / len;
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  let dmax = 0;
  let idx = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], a, b);
    if (d > dmax) {
      dmax = d;
      idx = i;
    }
  }
  if (dmax > eps) {
    return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
  }
  return [a, b];
}

export function snap45(a: Pt, b: Pt): Pt {
  const len = dist(a, b);
  const step = Math.PI / 4;
  const snapped = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / step) * step;
  return { x: a.x + Math.cos(snapped) * len, y: a.y + Math.sin(snapped) * len };
}

function meanEdgeDist(pts: Pt[], verts: Pt[]): number {
  let sum = 0;
  for (const p of pts) {
    let best = Infinity;
    for (let i = 0; i < verts.length; i++) {
      const d = segDist(p, verts[i], verts[(i + 1) % verts.length]);
      if (d < best) best = d;
    }
    sum += best;
  }
  return sum / Math.max(1, pts.length);
}

export function recognizeShape(pts: Pt[], constrain: boolean): QuickShape | null {
  if (pts.length < MIN_POINTS) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < MIN_DIAG) return null;

  const start = pts[0];
  const end = pts[pts.length - 1];
  const closed = dist(start, end) < 0.22 * diag;

  const lineLen = Math.max(1, dist(start, end));
  let maxPerp = 0;
  const ux = (end.x - start.x) / lineLen;
  const uy = (end.y - start.y) / lineLen;
  for (const p of pts) {
    const perp = Math.abs((p.x - start.x) * uy - (p.y - start.y) * ux);
    if (perp > maxPerp) maxPerp = perp;
  }
  if (!closed && maxPerp < 0.1 * lineLen) {
    return { kind: 'line', a: start, b: constrain ? snap45(start, end) : end };
  }
  if (!closed) return null;

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let rx = Math.max(1, w / 2);
  let ry = Math.max(1, h / 2);
  let ellipseErr = 0;
  for (const p of pts) {
    ellipseErr += Math.abs(Math.hypot((p.x - cx) / rx, (p.y - cy) / ry) - 1) * Math.min(rx, ry);
  }
  ellipseErr /= pts.length;

  let corners = rdp(pts, 0.04 * diag);
  if (corners.length > 2 && dist(corners[0], corners[corners.length - 1]) < 0.06 * diag) {
    corners = corners.slice(0, -1);
  }
  const n = corners.length;
  const polyErr = n >= 3 ? meanEdgeDist(pts, corners) : Infinity;

  if (polyErr < ellipseErr && n >= 3 && n <= 8) {
    if (n === 4) {
      const bboxCorners = [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ];
      const axisAligned = bboxCorners.every((bc) => corners.some((c) => dist(c, bc) < 0.14 * diag));
      if (axisAligned) {
        const hw = constrain ? Math.max(w, h) / 2 : w / 2;
        const hh = constrain ? Math.max(w, h) / 2 : h / 2;
        return { kind: 'rect', cx, cy, hw: Math.max(1, hw), hh: Math.max(1, hh), rot: 0 };
      }
    }
    return { kind: 'polygon', pts: corners };
  }

  if (constrain) {
    const r = (rx + ry) / 2;
    rx = r;
    ry = r;
  }
  return { kind: 'ellipse', cx, cy, rx, ry, rot: 0 };
}

export function samplePath(shape: QuickShape, step = 2): Pt[] {
  const s = Math.max(1, step);
  const segment = (a: Pt, b: Pt, out: Pt[]) => {
    const m = Math.max(1, Math.ceil(dist(a, b) / s));
    for (let j = 0; j < m; j++) out.push({ x: a.x + ((b.x - a.x) * j) / m, y: a.y + ((b.y - a.y) * j) / m });
  };
  if (shape.kind === 'line') {
    const out: Pt[] = [];
    segment(shape.a, shape.b, out);
    out.push(shape.b);
    return out;
  }
  if (shape.kind === 'ellipse') {
    const c = { x: shape.cx, y: shape.cy };
    const perim =
      Math.PI * (3 * (shape.rx + shape.ry) - Math.sqrt((3 * shape.rx + shape.ry) * (shape.rx + 3 * shape.ry)));
    const n = Math.max(16, Math.ceil(perim / s));
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = (i / n) * Math.PI * 2;
      return rotatePt({ x: shape.cx + shape.rx * Math.cos(t), y: shape.cy + shape.ry * Math.sin(t) }, c, shape.rot);
    });
  }
  const verts =
    shape.kind === 'rect'
      ? [
          { x: shape.cx - shape.hw, y: shape.cy - shape.hh },
          { x: shape.cx + shape.hw, y: shape.cy - shape.hh },
          { x: shape.cx + shape.hw, y: shape.cy + shape.hh },
          { x: shape.cx - shape.hw, y: shape.cy + shape.hh },
        ].map((p) => rotatePt(p, { x: shape.cx, y: shape.cy }, shape.rot))
      : shape.pts;
  const out: Pt[] = [];
  for (let i = 0; i < verts.length; i++) segment(verts[i], verts[(i + 1) % verts.length], out);
  out.push({ ...verts[0] });
  return out;
}

// ── Editing ──

/** Even-odd ray cast: is `p` inside the polygon `pts`? */
function pointInPoly(p: Pt, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Is `p` on or inside `shape`? `tol` is the grab slack in document px.
 *
 * Used to decide whether a press lands ON the editable shape (drag to move) or
 * off it (commit). A line has no interior, so it's the stroke plus the slack;
 * everything else counts its whole inside, filled or not — an outline is a thin
 * target and the shape is the only thing on screen competing for the press.
 */
export function shapeContains(shape: QuickShape, p: Pt, tol = 0): boolean {
  if (shape.kind === 'line') return segDist(p, shape.a, shape.b) <= tol;
  if (shape.kind === 'polygon') {
    if (pointInPoly(p, shape.pts)) return true;
    for (let i = 0; i < shape.pts.length; i++) {
      if (segDist(p, shape.pts[i], shape.pts[(i + 1) % shape.pts.length]) <= tol) return true;
    }
    return false;
  }
  const b = box(shape)!;
  // Work in the box's own frame, so rotation is handled once.
  const l = rotatePt(p, { x: b.cx, y: b.cy }, -b.rot);
  const dx = l.x - b.cx;
  const dy = l.y - b.cy;
  if (shape.kind === 'rect') return Math.abs(dx) <= b.hw + tol && Math.abs(dy) <= b.hh + tol;
  const rx = b.hw + tol;
  const ry = b.hh + tol;
  return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1;
}

/** Slide the whole shape by (dx, dy) document px. */
export function translateShape(shape: QuickShape, dx: number, dy: number): QuickShape {
  if (shape.kind === 'line') {
    return {
      kind: 'line',
      a: { x: shape.a.x + dx, y: shape.a.y + dy },
      b: { x: shape.b.x + dx, y: shape.b.y + dy },
    };
  }
  if (shape.kind === 'polygon') {
    return { kind: 'polygon', pts: shape.pts.map((v) => ({ x: v.x + dx, y: v.y + dy })) };
  }
  if (shape.kind === 'ellipse') return { ...shape, cx: shape.cx + dx, cy: shape.cy + dy };
  return { ...shape, cx: shape.cx + dx, cy: shape.cy + dy };
}

/** Centroid of a polygon's vertices — its rotation pivot. */
function polyCenter(pts: Pt[]): Pt {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return { x: x / pts.length, y: y / pts.length };
}

/** Box (ellipse/rect) center + half-extents + rotation. */
function box(shape: QuickShape): { cx: number; cy: number; hw: number; hh: number; rot: number } | null {
  if (shape.kind === 'ellipse') return { cx: shape.cx, cy: shape.cy, hw: shape.rx, hh: shape.ry, rot: shape.rot };
  if (shape.kind === 'rect') return { cx: shape.cx, cy: shape.cy, hw: shape.hw, hh: shape.hh, rot: shape.rot };
  return null;
}

/**
 * Editable handles for a shape, in document space.
 *
 * `rotMargin` is how far the rotate knob sits beyond the shape, in DOCUMENT px
 * — pass `ROT_OFFSET_PX / scale` to keep it a constant distance on screen (what
 * the transform and text boxes do). The default keeps the pre-v0.172.0
 * behaviour for any caller that doesn't care.
 */
export function shapeHandles(shape: QuickShape, rotMargin = ROT_MARGIN): Handle[] {
  if (shape.kind === 'line') {
    return [
      { id: 'a', x: shape.a.x, y: shape.a.y },
      { id: 'b', x: shape.b.x, y: shape.b.y },
    ];
  }
  if (shape.kind === 'polygon') {
    const hs = shape.pts.map((p, i) => ({ id: `v${i}`, x: p.x, y: p.y }));
    // The knob sits beyond the first vertex, along the direction that vertex
    // points from the centroid. For a Shape-tool polygon that IS the direction
    // you dragged, so the knob shows the current orientation as well as setting
    // it — and a polygon needs no stored angle, because its own vertex 0 is the
    // reference `moveHandle` rotates from.
    const c = polyCenter(shape.pts);
    const a = Math.atan2(shape.pts[0].y - c.y, shape.pts[0].x - c.x);
    let r = 0;
    for (const p of shape.pts) r = Math.max(r, dist(p, c));
    hs.push({ id: 'rot', x: c.x + Math.cos(a) * (r + rotMargin), y: c.y + Math.sin(a) * (r + rotMargin) });
    return hs;
  }
  const b = box(shape)!;
  const c = { x: b.cx, y: b.cy };
  const corner = (sx: number, sy: number) => rotatePt({ x: b.cx + sx * b.hw, y: b.cy + sy * b.hh }, c, b.rot);
  const nw = corner(-1, -1);
  const ne = corner(1, -1);
  const se = corner(1, 1);
  const sw = corner(-1, 1);
  const rotH = rotatePt({ x: b.cx, y: b.cy - b.hh - rotMargin }, c, b.rot);
  return [
    { id: 'nw', x: nw.x, y: nw.y },
    { id: 'ne', x: ne.x, y: ne.y },
    { id: 'se', x: se.x, y: se.y },
    { id: 'sw', x: sw.x, y: sw.y },
    { id: 'rot', x: rotH.x, y: rotH.y },
  ];
}

/**
 * Drag one handle to a new document-space point.
 *
 * `constrain` (Shift) snaps a rotation to 15° steps, matching what the Shape
 * tool's polygon drag does — so the knob and the drag agree. On a line it
 * locks the dragged end to 45° rays from the other end.
 */
export function moveHandle(shape: QuickShape, id: string, p: Pt, constrain = false): QuickShape {
  if (shape.kind === 'line') {
    if (id === 'a') return { ...shape, a: constrain ? snap45(shape.b, p) : p };
    return { ...shape, b: constrain ? snap45(shape.a, p) : p };
  }
  if (shape.kind === 'polygon') {
    if (id === 'rot') {
      // No stored angle: rotate every vertex rigidly by the change in vertex 0's
      // bearing, so a regular polygon stays regular and an irregular one (from a
      // QuickShape snap) keeps its shape too.
      const c = polyCenter(shape.pts);
      const from = Math.atan2(shape.pts[0].y - c.y, shape.pts[0].x - c.x);
      let to = Math.atan2(p.y - c.y, p.x - c.x);
      if (constrain) to = Math.round(to / ANGLE_STEP) * ANGLE_STEP;
      const d = to - from;
      return { kind: 'polygon', pts: shape.pts.map((v) => rotatePt(v, c, d)) };
    }
    const i = Number(id.slice(1));
    return { kind: 'polygon', pts: shape.pts.map((v, j) => (j === i ? p : v)) };
  }
  const b = box(shape)!;
  const c = { x: b.cx, y: b.cy };
  if (id === 'rot') {
    let rot = Math.atan2(p.y - b.cy, p.x - b.cx) + Math.PI / 2;
    if (constrain) rot = Math.round(rot / ANGLE_STEP) * ANGLE_STEP;
    return { ...shape, rot };
  }
  // Corner resize: keep the opposite corner fixed, work in the rotated frame.
  const sign: Record<string, [number, number]> = { nw: [-1, -1], ne: [1, -1], se: [1, 1], sw: [-1, 1] };
  const [sx, sy] = sign[id] ?? [1, 1];
  const oppWorld = rotatePt({ x: b.cx - sx * b.hw, y: b.cy - sy * b.hh }, c, b.rot);
  // Pointer relative to the fixed opposite corner, in the box's local axes.
  const d = rotatePt({ x: p.x, y: p.y }, oppWorld, -b.rot);
  const lx = d.x - oppWorld.x;
  const ly = d.y - oppWorld.y;
  const hw = Math.max(1, Math.abs(lx) / 2);
  const hh = Math.max(1, Math.abs(ly) / 2);
  const newCenter = rotatePt({ x: oppWorld.x + lx / 2, y: oppWorld.y + ly / 2 }, oppWorld, b.rot);
  if (shape.kind === 'ellipse') return { kind: 'ellipse', cx: newCenter.x, cy: newCenter.y, rx: hw, ry: hh, rot: b.rot };
  return { kind: 'rect', cx: newCenter.x, cy: newCenter.y, hw, hh, rot: b.rot };
}

/**
 * QuickShape, pen still down after the snap: reshape `base` (the shape as it
 * snapped) for a pen that was at `from` when it snapped and is now at `to`.
 *
 * A line's free end follows the pen. A closed shape scales and turns about its
 * centre so that the outline point the pen was holding stays under the pen —
 * distance from the centre sets the size, bearing sets the angle. Always
 * computed from `base`, never from the previous result, so it cannot drift.
 *
 * `constrain` (Shift) locks a line to 45° and a turn to 15° steps.
 */
export function holdDragShape(base: QuickShape, from: Pt, to: Pt, constrain = false): QuickShape {
  if (base.kind === 'line') {
    return { kind: 'line', a: { ...base.a }, b: constrain ? snap45(base.a, to) : { ...to } };
  }
  const c = base.kind === 'polygon' ? polyCenter(base.pts) : { x: base.cx, y: base.cy };
  const r0 = dist(from, c);
  const r1 = dist(to, c);
  // A pen that snapped on the centre has no lever arm: no ratio, no bearing.
  if (r0 < 1) return base;
  // Dragged onto the centre: keep a 1px shape at the angle it had, not a point.
  const turn =
    r1 < 1e-6 ? 0 : Math.atan2(to.y - c.y, to.x - c.x) - Math.atan2(from.y - c.y, from.x - c.x);
  return scaleTurn(base, c, Math.max(1, r1) / r0, turn, constrain);
}

/** Scale `shape` by `k` and turn it by `turn` radians about `c`. */
function scaleTurn(shape: Exclude<QuickShape, { kind: 'line' }>, c: Pt, k: number, turn: number, constrain: boolean): QuickShape {
  const snap = (a: number) => (constrain ? Math.round(a / ANGLE_STEP) * ANGLE_STEP : a);
  if (shape.kind === 'polygon') {
    // Like the rotate knob, the first vertex's bearing is the polygon's angle.
    const from = Math.atan2(shape.pts[0].y - c.y, shape.pts[0].x - c.x);
    const d = snap(from + turn) - from;
    return {
      kind: 'polygon',
      pts: shape.pts.map((v) => {
        const r = rotatePt(v, c, d);
        return { x: c.x + (r.x - c.x) * k, y: c.y + (r.y - c.y) * k };
      }),
    };
  }
  const rot = snap(shape.rot + turn);
  if (shape.kind === 'ellipse') {
    return { ...shape, rx: Math.max(1, shape.rx * k), ry: Math.max(1, shape.ry * k), rot };
  }
  return { ...shape, hw: Math.max(1, shape.hw * k), hh: Math.max(1, shape.hh * k), rot };
}

import { documentToScreen } from '../../utils/coords';
import type { Size, ViewportState } from '../../utils/coords';
import { guidesState } from '../../state/guides-store';

/**
 * guides-overlay — draws the non-destructive drawing guides (grid; symmetry &
 * perspective come in later phases) onto a 2D overlay canvas that sits above the
 * WebGL paint canvas. Everything is computed in document space and mapped to
 * screen via the viewport transform, so guides pan/zoom/rotate with the canvas.
 *
 * The context is assumed pre-scaled by devicePixelRatio, so we draw in CSS px.
 */

type Ctx = CanvasRenderingContext2D;

const SYM_AXIS = 'rgba(0, 168, 168, 0.7)';
const SNAP_HV_LINE = 'rgba(80, 150, 255, 0.55)';

/** `#rrggbb` + alpha → `rgba(...)`. Falls back to grey on a bad hex. */
function withAlpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(128, 128, 128, ${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}, ${a})`;
}

/** Screen-space radius of a draggable VP handle (CSS px). */
export const VP_HANDLE_RADIUS = 9;

function line(ctx: Ctx, a: { x: number; y: number }, b: { x: number; y: number }): void {
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
}

function drawGrid(ctx: Ctx, vp: ViewportState, view: Size, doc: Size): void {
  const g = guidesState.grid;
  if (!g.enabled) return;
  const step = Math.max(4, g.size);
  const sub = Math.max(1, g.subdivisions);
  const minor = step / sub;
  const major = withAlpha(g.color, 0.45);
  const minorCol = withAlpha(g.color, 0.22);
  const toS = (x: number, y: number) => documentToScreen({ x, y }, vp, view, doc);

  // Minor subdivisions (skip if none), then major lines on top.
  if (sub > 1) {
    ctx.beginPath();
    ctx.strokeStyle = minorCol;
    ctx.lineWidth = 1;
    for (let x = 0; x <= doc.width + 0.5; x += minor) {
      if (Math.abs(x % step) < 1e-3) continue; // major line handles it
      line(ctx, toS(x, 0), toS(x, doc.height));
    }
    for (let y = 0; y <= doc.height + 0.5; y += minor) {
      if (Math.abs(y % step) < 1e-3) continue;
      line(ctx, toS(0, y), toS(doc.width, y));
    }
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.strokeStyle = major;
  ctx.lineWidth = 1;
  for (let x = 0; x <= doc.width + 0.5; x += step) line(ctx, toS(x, 0), toS(x, doc.height));
  for (let y = 0; y <= doc.height + 0.5; y += step) line(ctx, toS(0, y), toS(doc.width, y));
  ctx.stroke();
}

function drawSymmetry(ctx: Ctx, vp: ViewportState, view: Size, doc: Size): void {
  const sym = guidesState.symmetry;
  if (sym.mode === 'off') return;
  const cx = sym.cx * doc.width;
  const cy = sym.cy * doc.height;
  const a = sym.angle;
  const reach = Math.hypot(doc.width, doc.height);
  const toS = (x: number, y: number) => documentToScreen({ x, y }, vp, view, doc);
  // Full line through the centre along direction φ (tilted axes).
  const axis = (phi: number) => {
    const dx = Math.cos(phi) * reach;
    const dy = Math.sin(phi) * reach;
    line(ctx, toS(cx - dx, cy - dy), toS(cx + dx, cy + dy));
  };

  ctx.beginPath();
  ctx.strokeStyle = SYM_AXIS;
  ctx.lineWidth = 1.5;
  if (sym.mode === 'vertical' || sym.mode === 'both') axis(Math.PI / 2 + a);
  if (sym.mode === 'horizontal' || sym.mode === 'both') axis(a);
  if (sym.mode === 'radial') {
    const n = Math.max(2, sym.radialCount);
    for (let i = 0; i < n; i++) {
      const ang = a + (i / n) * Math.PI * 2;
      line(ctx, toS(cx, cy), toS(cx + Math.cos(ang) * reach, cy + Math.sin(ang) * reach));
    }
  }
  ctx.stroke();

  // Centre/axis drag handle while editing.
  if (sym.editing) {
    const c = toS(cx, cy);
    ctx.fillStyle = SYM_AXIS;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(c.x, c.y, VP_HANDLE_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(c.x, c.y, VP_HANDLE_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Screen position of vanishing point #i (doc-fraction → screen px). */
export function vanishingPointScreen(i: number, vp: ViewportState, view: Size, doc: Size) {
  const p = guidesState.perspective.points[i];
  if (!p) return null;
  return documentToScreen({ x: p.x * doc.width, y: p.y * doc.height }, vp, view, doc);
}

type Pt = { x: number; y: number };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Circle through three points (circumcircle). Null if (near-)collinear. */
export function circleThrough(a: Pt, b: Pt, c: Pt): { cx: number; cy: number; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-6) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { cx, cy, r: Math.hypot(a.x - cx, a.y - cy) };
}

/** Sample the arc from `a` to `b` (doc space) that passes through `thru`.
 *  Collinear → straight segment. Used for fish-eye guide lines and snapping. */
export function arcPointsThrough(a: Pt, b: Pt, thru: Pt, n = 24): Pt[] {
  const circ = circleThrough(a, b, thru);
  if (!circ) return [a, b];
  const ang = (p: Pt) => Math.atan2(p.y - circ.cy, p.x - circ.cx);
  const TAU = Math.PI * 2;
  const norm = (x: number) => ((x % TAU) + TAU) % TAU;
  const start = norm(ang(a));
  let end = norm(ang(b));
  let t = norm(ang(thru));
  // Sweep CCW from start to end iff that arc contains `thru`; else go CW.
  let ccwEnd = end < start ? end + TAU : end;
  const tt = t < start ? t + TAU : t;
  if (tt <= ccwEnd) {
    if (end < start) end += TAU; // CCW
  } else if (end > start) {
    end -= TAU; // CW
  }
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const u = start + ((end - start) * i) / n;
    pts.push({ x: circ.cx + circ.r * Math.cos(u), y: circ.cy + circ.r * Math.sin(u) });
  }
  return pts;
}

/** Fish-eye (5-point spherical): two arc families through the L/R and T/B poles,
 *  radial depth spokes through the centre, and the field-of-view circle. */
function drawFisheyeLines(
  ctx: Ctx,
  toS: (x: number, y: number) => Pt,
  doc: Size,
  points: Pt[],
  density: number,
  color: string,
): void {
  const lineCol = withAlpha(color, 0.3);
  const horizonCol = withAlpha(color, 0.6);
  const P = points.map((p) => ({ x: p.x * doc.width, y: p.y * doc.height }));
  const [L, R, T, B, O] = P;
  const rFov = (dist(O, L) + dist(O, R) + dist(O, T) + dist(O, B)) / 4;

  const strokePolys = (polys: Pt[][], color: string, w: number, alpha: number) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.globalAlpha = alpha;
    for (const poly of polys) {
      const s0 = toS(poly[0].x, poly[0].y);
      ctx.moveTo(s0.x, s0.y);
      for (let i = 1; i < poly.length; i++) {
        const s = toS(poly[i].x, poly[i].y);
        ctx.lineTo(s.x, s.y);
      }
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  const N = Math.max(2, density); // arcs per side of each axis
  // Distribute the bow points EVENLY across the visible canvas (not bunched
  // toward the far poles), so the horizontal arcs fill the top & bottom just as
  // the vertical arcs fill the left & right — a symmetric spherical bulge.
  const reach = 0.5 * Math.hypot(doc.width, doc.height);
  const horiz: Pt[][] = [];
  const vert: Pt[][] = [];
  for (let k = 1; k <= N; k++) {
    const t = (k / N) * reach;
    // Horizontal arcs (through L,R) bowing up & down → curves at top & bottom.
    horiz.push(arcPointsThrough(L, R, { x: O.x, y: O.y - t }));
    horiz.push(arcPointsThrough(L, R, { x: O.x, y: O.y + t }));
    // Vertical arcs (through T,B) bowing left & right → curves at the sides.
    vert.push(arcPointsThrough(T, B, { x: O.x - t, y: O.y }));
    vert.push(arcPointsThrough(T, B, { x: O.x + t, y: O.y }));
  }
  strokePolys([...horiz, ...vert], lineCol, 1, 1);

  // Radial depth spokes through the centre, out to the field edge.
  const spokeCount = Math.max(4, density * 2);
  const spokes: Pt[][] = [];
  for (let i = 0; i < spokeCount; i++) {
    const ang = (i / spokeCount) * Math.PI * 2;
    spokes.push([O, { x: O.x + Math.cos(ang) * rFov, y: O.y + Math.sin(ang) * rFov }]);
  }
  strokePolys(spokes, lineCol, 1, 0.7);

  // Equator (L–R through centre), meridian (T–B through centre), FOV circle.
  const fov: Pt[] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    fov.push({ x: O.x + Math.cos(a) * rFov, y: O.y + Math.sin(a) * rFov });
  }
  strokePolys(
    [arcPointsThrough(L, R, O), arcPointsThrough(T, B, O), fov],
    horizonCol,
    1.5,
    1,
  );
}

function drawPerspective(ctx: Ctx, vp: ViewportState, view: Size, doc: Size): void {
  const persp = guidesState.perspective;
  if (!persp.enabled || persp.points.length === 0) return;
  const toS = (x: number, y: number) => documentToScreen({ x, y }, vp, view, doc);

  if (persp.curved && persp.points.length >= 5) {
    drawFisheyeLines(ctx, toS, doc, persp.points, persp.density, persp.color);
  } else {
    // Sample points around the document border for the convergence fan.
    const FAN = Math.max(6, persp.density * 3);
    const border: { x: number; y: number }[] = [];
    for (let k = 0; k < FAN; k++) {
      const f = k / FAN;
      border.push({ x: f * doc.width, y: 0 });
      border.push({ x: f * doc.width, y: doc.height });
      border.push({ x: 0, y: f * doc.height });
      border.push({ x: doc.width, y: f * doc.height });
    }

    ctx.beginPath();
    ctx.strokeStyle = withAlpha(persp.color, 0.3);
    ctx.lineWidth = 1;
    for (const p of persp.points) {
      const v = toS(p.x * doc.width, p.y * doc.height);
      for (const b of border) line(ctx, v, toS(b.x, b.y));
    }
    ctx.stroke();

    // Horizon line through the first two VPs (typical 2-/3-point reference).
    if (persp.points.length >= 2) {
      ctx.beginPath();
      ctx.strokeStyle = withAlpha(persp.color, 0.6);
      ctx.lineWidth = 1.5;
      const a = persp.points[0];
      const b = persp.points[1];
      line(ctx, toS(a.x * doc.width, a.y * doc.height), toS(b.x * doc.width, b.y * doc.height));
      ctx.stroke();
    }
  }

  // VP handles (visible when editing, faint otherwise).
  ctx.fillStyle = withAlpha(persp.color, 0.95);
  for (const p of persp.points) {
    const v = toS(p.x * doc.width, p.y * doc.height);
    ctx.globalAlpha = persp.editing ? 1 : 0.5;
    ctx.beginPath();
    ctx.arc(v.x, v.y, VP_HANDLE_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    if (persp.editing) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(v.x, v.y, VP_HANDLE_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/** Horizontal + vertical reference lines through the document centre, shown
 * while H/V snap is on so the true upright/level axes are visible to draw to. */
function drawSnapHV(ctx: Ctx, vp: ViewportState, view: Size, doc: Size): void {
  if (!guidesState.snapHV) return;
  const toS = (x: number, y: number) => documentToScreen({ x, y }, vp, view, doc);
  const cx = doc.width / 2;
  const cy = doc.height / 2;
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = SNAP_HV_LINE;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 5]);
  line(ctx, toS(cx, 0), toS(cx, doc.height));
  line(ctx, toS(0, cy), toS(doc.width, cy));
  ctx.stroke();
  ctx.restore();
}

/** Redraw all enabled guides. `view` is the canvas size in CSS px. */
export function drawGuides(ctx: Ctx, view: Size, vp: ViewportState, doc: Size): void {
  ctx.clearRect(0, 0, view.width, view.height);
  drawGrid(ctx, vp, view, doc);
  drawSymmetry(ctx, vp, view, doc);
  drawPerspective(ctx, vp, view, doc);
  drawSnapHV(ctx, vp, view, doc);
}

/** Whether any guide currently needs the overlay drawn (cheap visibility gate). */
export function guidesActive(): boolean {
  return (
    guidesState.grid.enabled ||
    guidesState.symmetry.mode !== 'off' ||
    guidesState.perspective.enabled ||
    guidesState.snapHV
  );
}

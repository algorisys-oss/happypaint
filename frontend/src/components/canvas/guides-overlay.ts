import { documentToScreen, screenToDocument } from '../../utils/coords';
import type { Size, ViewportState } from '../../utils/coords';
import { guidesState } from '../../state/guides-store';
import { guideDirection, rulersPinned, rulerTicks, rulerTicksSpan } from '../../state/guide-lines';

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
/** Guide-line colours, derived from the user's chosen hue (guides-store).
 *  Locked guides keep the colour and lose some alpha — the dashes already say
 *  "locked", and recolouring them would undo the point of choosing a colour
 *  that stands out against the artwork. */
const guideStroke = (locked: boolean | undefined) => withAlpha(guidesState.lineColor, locked ? 0.55 : 0.9);
const MEASURE_LINE = 'rgba(255, 90, 40, 0.95)';
const RULER_BG = 'rgba(24, 26, 30, 0.86)';
const RULER_FG = 'rgba(226, 232, 240, 0.9)';
/** The stretch of a pinned ruler that lies over the document. */
const RULER_DOC_BG = 'rgba(255, 255, 255, 0.07)';
const RULER_EDGE = 'rgba(0, 0, 0, 0.5)';

/** Ruler bar thickness, screen px. */
export const RULER_PX = 18;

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

/**
 * User-placed guide lines.
 *
 * Each is an infinite line, so it is drawn across the whole document diagonal
 * from its anchor — long enough to leave the canvas in both directions at any
 * pan/zoom without computing an intersection with the view rect.
 */
function drawGuideLines(ctx: Ctx, vp: ViewportState, view: Size, doc: Size): void {
  const lines = guidesState.lines;
  if (!lines.length) return;
  const toS = (x: number, y: number) => documentToScreen({ x, y }, vp, view, doc);
  // The view can be much larger than the document when zoomed out; reach far
  // enough to cross it either way.
  const reach = (Math.hypot(doc.width, doc.height) + Math.hypot(view.width, view.height) / vp.scale) * 2;
  ctx.save();
  for (const g of lines) {
    const d = guideDirection(g.angle);
    const a = toS(g.x - d.x * reach, g.y - d.y * reach);
    const b = toS(g.x + d.x * reach, g.y + d.y * reach);
    ctx.beginPath();
    ctx.strokeStyle = guideStroke(g.locked);
    ctx.lineWidth = 1;
    if (g.locked) ctx.setLineDash([4, 4]);
    else ctx.setLineDash([]);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Ruler bars, drawn as a band hugging the **outside** of the document's top and
 * left edges.
 *
 * Outside is the whole trick. It rotates with the artwork (so the ticks always
 * measure a real document axis, which a screen-pinned ruler cannot do once the
 * canvas is turned), and it sits where painting cannot happen — so dragging a
 * guide out of it never has to steal a brush stroke.
 */
function drawRulers(ctx: Ctx, vp: ViewportState, view: Size, doc: Size, dpi: number): void {
  if (!guidesState.rulers) return;
  if (rulersPinned(vp.rotation)) {
    drawPinnedRulers(ctx, vp, view, doc, dpi);
    return;
  }
  const units = guidesState.units;
  const toS = (x: number, y: number) => documentToScreen({ x, y }, vp, view, doc);
  const w = RULER_PX / vp.scale; // band thickness in doc px = constant on screen

  const band = (pts: { x: number; y: number }[]) => {
    ctx.beginPath();
    const s0 = toS(pts[0].x, pts[0].y);
    ctx.moveTo(s0.x, s0.y);
    for (let i = 1; i < pts.length; i++) {
      const s = toS(pts[i].x, pts[i].y);
      ctx.lineTo(s.x, s.y);
    }
    ctx.closePath();
    ctx.fill();
  };

  ctx.save();
  ctx.fillStyle = RULER_BG;
  // Top band, then left, then the little corner square between them.
  band([{ x: 0, y: -w }, { x: doc.width, y: -w }, { x: doc.width, y: 0 }, { x: 0, y: 0 }]);
  band([{ x: -w, y: 0 }, { x: 0, y: 0 }, { x: 0, y: doc.height }, { x: -w, y: doc.height }]);
  band([{ x: -w, y: -w }, { x: 0, y: -w }, { x: 0, y: 0 }, { x: -w, y: 0 }]);

  ctx.strokeStyle = RULER_FG;
  ctx.lineWidth = 1;
  ctx.font = '10px system-ui, sans-serif';
  ctx.fillStyle = RULER_FG;
  ctx.textBaseline = 'middle';

  // Labels are the one place screen space leaks in: they rotate with the band
  // so they sit along it, but flip 180° past the quarter-turns so they are
  // never read upside down.
  const labelAngle = () => {
    const a = vp.rotation;
    const norm = Math.atan2(Math.sin(a), Math.cos(a));
    return Math.abs(norm) > Math.PI / 2 ? norm + Math.PI : norm;
  };

  const drawAxis = (horizontal: boolean) => {
    const length = horizontal ? doc.width : doc.height;
    const ticks = rulerTicks(length, vp.scale, units, dpi);
    ctx.beginPath();
    for (const t of ticks) {
      const inner = t.major ? w : w * 0.45;
      const a = horizontal ? toS(t.pos, -inner) : toS(-inner, t.pos);
      const b = horizontal ? toS(t.pos, 0) : toS(0, t.pos);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    for (const t of ticks) {
      if (!t.label) continue;
      const at = horizontal ? toS(t.pos, -w) : toS(-w, t.pos);
      ctx.save();
      ctx.translate(at.x, at.y);
      ctx.rotate(labelAngle());
      ctx.textAlign = 'left';
      ctx.fillText(t.label, 3, horizontal ? 6 : -6);
      ctx.restore();
    }
  };
  drawAxis(true);
  drawAxis(false);
  ctx.restore();
}

/**
 * Rulers pinned to the view's top and left edges (round 23), used whenever the
 * canvas is unrotated (`rulersPinned`). They show the document coordinate
 * under each screen position, past the document's edges too, so a guide can be
 * pulled out at any zoom without first finding the document's corner. The
 * stretch of each bar that lies over the document is shaded a little lighter,
 * which keeps "where is the page" readable at a glance.
 */
function drawPinnedRulers(ctx: Ctx, vp: ViewportState, view: Size, doc: Size, dpi: number): void {
  const units = guidesState.units;
  const t = RULER_PX;
  const toS = (x: number, y: number) => documentToScreen({ x, y }, vp, view, doc);
  const toD = (x: number, y: number) => screenToDocument({ x, y }, vp, view, doc);
  const o = toS(0, 0);
  const e = toS(doc.width, doc.height);

  ctx.save();
  ctx.fillStyle = RULER_BG;
  ctx.fillRect(0, 0, view.width, t);
  ctx.fillRect(0, t, t, view.height - t);
  ctx.fillStyle = RULER_DOC_BG;
  const x0 = Math.max(t, o.x);
  const x1 = Math.min(view.width, e.x);
  if (x1 > x0) ctx.fillRect(x0, 0, x1 - x0, t);
  const y0 = Math.max(t, o.y);
  const y1 = Math.min(view.height, e.y);
  if (y1 > y0) ctx.fillRect(0, y0, t, y1 - y0);

  ctx.strokeStyle = RULER_FG;
  ctx.fillStyle = RULER_FG;
  ctx.lineWidth = 1;
  ctx.font = '10px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // Top bar: doc x under screen x ∈ [t, view.width].
  ctx.save();
  ctx.beginPath();
  ctx.rect(t, 0, view.width - t, t);
  ctx.clip();
  // Mirrored (v0.240.5) the doc range runs the other way along the bar.
  const hA = toD(t, 0).x, hB = toD(view.width, 0).x;
  const hx = rulerTicksSpan(Math.min(hA, hB), Math.max(hA, hB), vp.scale, units, dpi);
  ctx.beginPath();
  for (const k of hx) {
    const x = Math.round(toS(k.pos, 0).x) + 0.5; // crisp 1px lines
    ctx.moveTo(x, k.major ? 0 : t * 0.55);
    ctx.lineTo(x, t);
  }
  ctx.stroke();
  for (const k of hx) if (k.label) ctx.fillText(k.label, toS(k.pos, 0).x + 3, 6);
  ctx.restore();

  // Left bar: doc y under screen y ∈ [t, view.height]; labels read upward.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, t, t, view.height - t);
  ctx.clip();
  const vA = toD(0, t).y, vB = toD(0, view.height).y;
  const vy = rulerTicksSpan(Math.min(vA, vB), Math.max(vA, vB), vp.scale, units, dpi);
  ctx.beginPath();
  for (const k of vy) {
    const y = Math.round(toS(0, k.pos).y) + 0.5;
    ctx.moveTo(k.major ? 0 : t * 0.55, y);
    ctx.lineTo(t, y);
  }
  ctx.stroke();
  for (const k of vy) {
    if (!k.label) continue;
    ctx.save();
    ctx.translate(6, toS(0, k.pos).y - 3);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(k.label, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // Hairlines where the bars meet the canvas.
  ctx.strokeStyle = RULER_EDGE;
  ctx.beginPath();
  ctx.moveTo(0, t + 0.5);
  ctx.lineTo(view.width, t + 0.5);
  ctx.moveTo(t + 0.5, 0);
  ctx.lineTo(t + 0.5, view.height);
  ctx.stroke();
  ctx.restore();
}

/** The live measure drag: the line, its end caps, and the readout follows in
 *  the status bar (`pointer-readout`), not here. */
function drawMeasure(
  ctx: Ctx,
  vp: ViewportState,
  view: Size,
  doc: Size,
  m: { ax: number; ay: number; bx: number; by: number } | null,
): void {
  if (!m) return;
  const a = documentToScreen({ x: m.ax, y: m.ay }, vp, view, doc);
  const b = documentToScreen({ x: m.bx, y: m.by }, vp, view, doc);
  ctx.save();
  ctx.strokeStyle = MEASURE_LINE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  for (const p of [a, b]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = MEASURE_LINE;
    ctx.fill();
  }
  ctx.restore();
}

/** Redraw all enabled guides. `view` is the canvas size in CSS px. */
export function drawGuides(
  ctx: Ctx,
  view: Size,
  vp: ViewportState,
  doc: Size,
  opts?: { dpi?: number; measure?: { ax: number; ay: number; bx: number; by: number } | null },
): void {
  ctx.clearRect(0, 0, view.width, view.height);
  drawGrid(ctx, vp, view, doc);
  drawSymmetry(ctx, vp, view, doc);
  drawPerspective(ctx, vp, view, doc);
  drawSnapHV(ctx, vp, view, doc);
  drawGuideLines(ctx, vp, view, doc);
  drawRulers(ctx, vp, view, doc, opts?.dpi ?? 300);
  drawMeasure(ctx, vp, view, doc, opts?.measure ?? null);
}

/** Whether any guide currently needs the overlay drawn (cheap visibility gate). */
export function guidesActive(): boolean {
  return (
    guidesState.grid.enabled ||
    guidesState.symmetry.mode !== 'off' ||
    guidesState.perspective.enabled ||
    guidesState.snapHV ||
    guidesState.lines.length > 0 ||
    guidesState.rulers ||
    guidesState.measuring
  );
}

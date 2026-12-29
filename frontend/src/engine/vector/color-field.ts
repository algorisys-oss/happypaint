/**
 * color-field — freeform gradients and gradient meshes for vector shapes
 * (v0.268.0, vector Phase 3 part 6). Pure: no canvas, no GL.
 *
 * Both are "colours at points, blended smoothly", stored as a
 * `PathColorField` on the fill (`engine/stroke/bezier-path.ts`): points in
 * field space, placed by an affine `transform` like a gradient, so moving,
 * scaling or turning the shape carries the colours with it.
 *
 * - **Freeform** (Illustrator's freeform gradient, Points mode): each pixel
 *   mixes every point's colour, weighted by inverse squared distance
 *   (Shepard), scaled by the point's `spread`. A pixel on a point is that
 *   point's colour; between two points the mix eases from one to the other.
 * - **Mesh** (Illustrator's gradient mesh): a grid of points through which a
 *   smooth surface passes (Catmull-Rom in both directions, for position and
 *   colour alike), cut into small triangles and filled with blended colour.
 *   Moving a point bends the grid lines through it, and its colour spreads
 *   over the patches around it.
 *
 * Everything that draws a field (the engine, the canvas renderer, SVG and
 * PDF export) asks `fieldImage` for a straight-RGBA image of a document
 * rectangle and lets the shape's own outline cut it.
 */
import type { Affine, FieldPoint, PathColorField, PathSpec } from '../stroke/bezier-path';
import { invertAffine, type Rgba } from './gradient';

type Rgb3 = [number, number, number];
type Pt = { x: number; y: number };
export interface FieldRect { x: number; y: number; width: number; height: number }

export const MESH_MAX = 12;
export const SPREAD_MIN = 0.25;
export const SPREAD_MAX = 4;

const apply = (m: Affine, x: number, y: number): Pt => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: Rgb3, b: Rgb3, t: number): Rgb3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The map from the unit square onto `box` (a new field's placement). */
export function boxTransform(box: FieldRect): Affine {
  return { a: Math.max(box.width, 1e-6), b: 0, c: 0, d: Math.max(box.height, 1e-6), e: box.x, f: box.y };
}

/** The field's points in document space. */
export function fieldPointsDoc(f: PathColorField): Pt[] {
  return f.points.map((p) => apply(f.transform, p.x, p.y));
}

// ── Freeform ───────────────────────────────────────────────────────────────

/** A new freeform gradient over `box`: four points, from `from` to `to`
 *  with a light and a deep tone between, so the blend reads at once. */
export function defaultFreeform(box: FieldRect, from: Rgb3, to: Rgb3): PathColorField {
  return {
    kind: 'freeform',
    transform: boxTransform(box),
    points: [
      { x: 0.22, y: 0.28, color: [...from] as Rgb3 },
      { x: 0.78, y: 0.72, color: [...to] as Rgb3 },
      { x: 0.75, y: 0.22, color: mix(from, [1, 1, 1], 0.55) },
      { x: 0.25, y: 0.8, color: mix(to, [0, 0, 0], 0.35) },
    ],
  };
}

/** The freeform colour at document point (x, y). */
export function freeformSampler(f: PathColorField): (x: number, y: number) => Rgba {
  const pts = fieldPointsDoc(f);
  const n = pts.length;
  if (!n) return () => [0, 0, 0, 0];
  const col = f.points.map((p) => [p.color[0], p.color[1], p.color[2], p.opacity ?? 1] as Rgba);
  const s2 = f.points.map((p) => {
    const s = Math.min(SPREAD_MAX, Math.max(SPREAD_MIN, p.spread ?? 1));
    return s * s;
  });
  return (x, y) => {
    let r = 0, g = 0, b = 0, a = 0, w = 0;
    for (let i = 0; i < n; i++) {
      const dx = x - pts[i].x;
      const dy = y - pts[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 0.25) return [...col[i]] as Rgba; // on the point (half a pixel)
      const wi = s2[i] / d2;
      const c = col[i];
      r += c[0] * wi; g += c[1] * wi; b += c[2] * wi; a += c[3] * wi; w += wi;
    }
    return [r / w, g / w, b / w, a / w];
  };
}

// ── Mesh ───────────────────────────────────────────────────────────────────

/** Points of a `rows × cols` mesh (row by row, top first) for `index`. */
export const meshIndex = (cols: number, j: number, i: number) => j * (cols + 1) + i;

/** A new mesh over `box`: `rows × cols` patches in `color`, the inner
 *  points lightened halfway to white (Illustrator's "To Center" look), so
 *  the mesh shows at once and each point has something to recolour. */
export function defaultMesh(box: FieldRect, color: Rgb3, rows = 3, cols = 3): PathColorField {
  const R = Math.max(1, Math.min(MESH_MAX, Math.round(rows)));
  const C = Math.max(1, Math.min(MESH_MAX, Math.round(cols)));
  const points: FieldPoint[] = [];
  for (let j = 0; j <= R; j++) {
    for (let i = 0; i <= C; i++) {
      const inner = j > 0 && j < R && i > 0 && i < C;
      points.push({ x: i / C, y: j / R, color: inner ? mix(color, [1, 1, 1], 0.5) : ([...color] as Rgb3) });
    }
  }
  return { kind: 'mesh', transform: boxTransform(box), points, rows: R, cols: C };
}

/** Catmull-Rom weights at fraction t for points p-1, p0, p1, p2. */
function crWeights(t: number): [number, number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  return [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2];
}

/** A mesh's shape: `rows`/`cols` checked against the points it has. */
function meshGrid(f: PathColorField): { rows: number; cols: number } | null {
  const rows = f.rows ?? 0;
  const cols = f.cols ?? 0;
  if (rows < 1 || cols < 1 || f.points.length !== (rows + 1) * (cols + 1)) return null;
  return { rows, cols };
}

/**
 * The mesh surface at grid parameter (s, t), s in 0..cols, t in 0..rows, in
 * FIELD space: position, colour and opacity. Passes through every point.
 */
export function meshAt(f: PathColorField, s: number, t: number): { x: number; y: number; c: Rgba } {
  const g = meshGrid(f);
  if (!g) return { x: 0, y: 0, c: [0, 0, 0, 0] };
  const i0 = Math.min(g.cols - 1, Math.max(0, Math.floor(s)));
  const j0 = Math.min(g.rows - 1, Math.max(0, Math.floor(t)));
  const ws = crWeights(s - i0);
  const wt = crWeights(t - j0);
  let x = 0, y = 0, r = 0, gr = 0, b = 0, a = 0;
  for (let dj = 0; dj < 4; dj++) {
    const j = Math.min(g.rows, Math.max(0, j0 - 1 + dj));
    for (let di = 0; di < 4; di++) {
      const i = Math.min(g.cols, Math.max(0, i0 - 1 + di));
      const w = ws[di] * wt[dj];
      if (!w) continue;
      const p = f.points[meshIndex(g.cols, j, i)];
      x += p.x * w; y += p.y * w;
      r += p.color[0] * w; gr += p.color[1] * w; b += p.color[2] * w; a += (p.opacity ?? 1) * w;
    }
  }
  return { x, y, c: [clamp01(r), clamp01(gr), clamp01(b), clamp01(a)] };
}

/** A mesh resampled to `rows × cols` patches: new points on the old
 *  surface, so the look stays while the grid gets finer or coarser. */
export function resizeMesh(f: PathColorField, rows: number, cols: number): PathColorField {
  const g = meshGrid(f);
  const R = Math.max(1, Math.min(MESH_MAX, Math.round(rows)));
  const C = Math.max(1, Math.min(MESH_MAX, Math.round(cols)));
  if (!g) return f;
  if (g.rows === R && g.cols === C) return f;
  const points: FieldPoint[] = [];
  for (let j = 0; j <= R; j++) {
    for (let i = 0; i <= C; i++) {
      const m = meshAt(f, (i / C) * g.cols, (j / R) * g.rows);
      const p: FieldPoint = { x: m.x, y: m.y, color: [m.c[0], m.c[1], m.c[2]] };
      if (m.c[3] < 0.999) p.opacity = m.c[3];
      points.push(p);
    }
  }
  return { ...f, points, rows: R, cols: C };
}

/** Fill triangle (a, b, c) of image `w × h` (pixel-centre test, pixel
 *  coordinates) with colours interpolated from the corners. */
function fillTriangle(img: Float32Array, cov: Uint8Array, w: number, h: number, a: Pt, b: Pt, c: Pt, ca: Rgba, cb: Rgba, cc: Rgba): void {
  const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (!Number.isFinite(area) || Math.abs(area) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
  const inv = 1 / area;
  const eps = -1e-6;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const wa = ((b.x - px) * (c.y - py) - (b.y - py) * (c.x - px)) * inv;
      const wb = ((c.x - px) * (a.y - py) - (c.y - py) * (a.x - px)) * inv;
      const wc = 1 - wa - wb;
      if (wa < eps || wb < eps || wc < eps) continue;
      const k = (y * w + x) * 4;
      img[k] = ca[0] * wa + cb[0] * wb + cc[0] * wc;
      img[k + 1] = ca[1] * wa + cb[1] * wb + cc[1] * wc;
      img[k + 2] = ca[2] * wa + cb[2] * wb + cc[2] * wc;
      img[k + 3] = ca[3] * wa + cb[3] * wb + cc[3] * wc;
      cov[y * w + x] = 1;
    }
  }
}

/** Draw the mesh into `img` (pixel space via `toPx`); marks covered pixels. */
function rasterizeMesh(f: PathColorField, img: Float32Array, cov: Uint8Array, w: number, h: number, toPx: (p: Pt) => Pt): void {
  const g = meshGrid(f);
  if (!g) return;
  const corner = (j: number, i: number) => toPx(apply(f.transform, f.points[meshIndex(g.cols, j, i)].x, f.points[meshIndex(g.cols, j, i)].y));
  for (let j = 0; j < g.rows; j++) {
    for (let i = 0; i < g.cols; i++) {
      // Steps per patch side: about one per 4 px of its longest side.
      const q = [corner(j, i), corner(j, i + 1), corner(j + 1, i + 1), corner(j + 1, i)];
      let side = 0;
      for (let k = 0; k < 4; k++) side = Math.max(side, Math.hypot(q[k].x - q[(k + 1) % 4].x, q[k].y - q[(k + 1) % 4].y));
      const n = Math.max(2, Math.min(48, Math.ceil(side / 4)));
      const row: { p: Pt; c: Rgba }[][] = [];
      for (let b = 0; b <= n; b++) {
        const r: { p: Pt; c: Rgba }[] = [];
        for (let a = 0; a <= n; a++) {
          const m = meshAt(f, i + a / n, j + b / n);
          r.push({ p: toPx(apply(f.transform, m.x, m.y)), c: m.c });
        }
        row.push(r);
      }
      for (let b = 0; b < n; b++) {
        for (let a = 0; a < n; a++) {
          const p00 = row[b][a], p10 = row[b][a + 1], p01 = row[b + 1][a], p11 = row[b + 1][a + 1];
          fillTriangle(img, cov, w, h, p00.p, p10.p, p11.p, p00.c, p10.c, p11.c);
          fillTriangle(img, cov, w, h, p00.p, p11.p, p01.p, p00.c, p11.c, p01.c);
        }
      }
    }
  }
}

/** Grow covered pixels into uncovered neighbours, `passes` times: the
 *  shape's antialiased edge reaches half a pixel past the mesh. */
function dilate(img: Float32Array, cov: Uint8Array, w: number, h: number, passes: number): void {
  for (let pass = 0; pass < passes; pass++) {
    const next = cov.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (cov[y * w + x]) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || !cov[ny * w + nx]) continue;
          const s = (ny * w + nx) * 4, d = (y * w + x) * 4;
          img[d] = img[s]; img[d + 1] = img[s + 1]; img[d + 2] = img[s + 2]; img[d + 3] = img[s + 3];
          next[y * w + x] = 1;
          break;
        }
      }
    }
    cov.set(next);
  }
}

// ── Both ───────────────────────────────────────────────────────────────────

/**
 * The field over document rectangle `rect` as a `pxW × pxH` image, straight
 * RGBA 0..1 (row by row from the top). Pixel (u, v) is sampled at its centre.
 * A mesh that leaves part of the rectangle uncovered (points dragged inward)
 * shows `fallback` there, past a two-pixel margin.
 */
export function fieldImage(f: PathColorField, rect: FieldRect, pxW: number, pxH: number, fallback: Rgba): Float32Array {
  const w = Math.max(1, Math.round(pxW));
  const h = Math.max(1, Math.round(pxH));
  const img = new Float32Array(w * h * 4);
  const kx = w / Math.max(rect.width, 1e-9);
  const ky = h / Math.max(rect.height, 1e-9);
  if (f.kind === 'freeform') {
    const at = freeformSampler(f);
    for (let v = 0; v < h; v++) {
      const y = rect.y + (v + 0.5) / ky;
      for (let u = 0; u < w; u++) {
        const c = at(rect.x + (u + 0.5) / kx, y);
        img.set(c, (v * w + u) * 4);
      }
    }
    return img;
  }
  const cov = new Uint8Array(w * h);
  // Pixel space with the pixel's centre at +0.5 (fillTriangle samples there).
  rasterizeMesh(f, img, cov, w, h, (p) => ({ x: (p.x - rect.x) * kx, y: (p.y - rect.y) * ky }));
  dilate(img, cov, w, h, 2);
  for (let k = 0; k < w * h; k++) if (!cov[k]) img.set(fallback, k * 4);
  return img;
}

/** Does this fill have a field the renderers can draw? */
export function hasField(fill: PathSpec['fill']): fill is NonNullable<PathSpec['fill']> & { field: PathColorField } {
  const f = fill?.field;
  if (!f || !f.points?.length || !invertAffine(f.transform)) return false;
  return f.kind === 'freeform' || (f.kind === 'mesh' && !!meshGrid(f));
}

// ── Editing ────────────────────────────────────────────────────────────────

/** The spec with field point `index` changed (a copy). */
export function withFieldPoint(spec: PathSpec, index: number, patch: Partial<FieldPoint>): PathSpec {
  const f = spec.fill?.field;
  if (!spec.fill || !f || index < 0 || index >= f.points.length) return spec;
  const points = f.points.map((p, k) => (k === index ? { ...p, ...patch, color: [...(patch.color ?? p.color)] as Rgb3 } : p));
  return { ...spec, fill: { ...spec.fill, field: { ...f, points } } };
}

/** The spec with field point `index` moved to document point `doc`. */
export function moveFieldPoint(spec: PathSpec, index: number, doc: Pt): PathSpec {
  const f = spec.fill?.field;
  const inv = f && invertAffine(f.transform);
  if (!f || !inv) return spec;
  const p = apply(inv, doc.x, doc.y);
  return withFieldPoint(spec, index, { x: p.x, y: p.y });
}

/** A freeform gradient with a new point at document point `doc`, in the
 *  colour the field already has there (so adding changes nothing until it
 *  is recoloured or moved). Returns the new spec and the point's index. */
export function addFreeformPoint(spec: PathSpec, doc: Pt, color?: Rgb3): { spec: PathSpec; index: number } {
  const f = spec.fill?.field;
  const inv = f && invertAffine(f.transform);
  if (!spec.fill || !f || f.kind !== 'freeform' || !inv) return { spec, index: -1 };
  const p = apply(inv, doc.x, doc.y);
  const here = freeformSampler(f)(doc.x, doc.y);
  const point: FieldPoint = { x: p.x, y: p.y, color: color ? ([...color] as Rgb3) : [here[0], here[1], here[2]] };
  if (!color && here[3] < 0.999) point.opacity = here[3];
  return { spec: { ...spec, fill: { ...spec.fill, field: { ...f, points: [...f.points, point] } } }, index: f.points.length };
}

/** A freeform gradient without point `index` (the last point stays). */
export function removeFreeformPoint(spec: PathSpec, index: number): PathSpec {
  const f = spec.fill?.field;
  if (!spec.fill || !f || f.kind !== 'freeform' || f.points.length <= 1 || index < 0 || index >= f.points.length) return spec;
  return { ...spec, fill: { ...spec.fill, field: { ...f, points: f.points.filter((_, k) => k !== index) } } };
}

/** The field point nearest document point `doc` within `radius`, or -1. */
export function fieldPointAt(f: PathColorField, doc: Pt, radius: number): number {
  let best = -1;
  let bestD = radius;
  fieldPointsDoc(f).forEach((p, k) => {
    const d = Math.hypot(p.x - doc.x, p.y - doc.y);
    if (d <= bestD) {
      best = k;
      bestD = d;
    }
  });
  return best;
}

/** A mesh's grid lines in document space, for drawing over the shape:
 *  each a polyline along the surface. */
export function meshLines(f: PathColorField, steps = 12): Pt[][] {
  const g = meshGrid(f);
  if (!g) return [];
  const lines: Pt[][] = [];
  const at = (s: number, t: number) => {
    const m = meshAt(f, s, t);
    return apply(f.transform, m.x, m.y);
  };
  for (let j = 0; j <= g.rows; j++) {
    const line: Pt[] = [];
    for (let k = 0; k <= g.cols * steps; k++) line.push(at(k / steps, j));
    lines.push(line);
  }
  for (let i = 0; i <= g.cols; i++) {
    const line: Pt[] = [];
    for (let k = 0; k <= g.rows * steps; k++) line.push(at(i, k / steps));
    lines.push(line);
  }
  return lines;
}

/** Every colour of the field mapped through `fn` (Recolor, swatches). */
export function recolorField(f: PathColorField, fn: (c: Rgb3) => Rgb3): PathColorField {
  return { ...f, points: f.points.map((p) => ({ ...p, color: fn([...p.color] as Rgb3) })) };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A clean field from file data, or null. */
export function sanitizeColorField(raw: unknown): PathColorField | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== 'freeform' && r.kind !== 'mesh') return null;
  const t = r.transform as Record<string, unknown> | undefined;
  if (!t || ![t.a, t.b, t.c, t.d, t.e, t.f].every(finite)) return null;
  if (!Array.isArray(r.points)) return null;
  const points: FieldPoint[] = [];
  for (const q of r.points as unknown[]) {
    const p = q as Record<string, unknown>;
    const c = p?.color as unknown[];
    if (!p || !finite(p.x) || !finite(p.y) || !Array.isArray(c) || c.length !== 3 || !c.every(finite)) return null;
    const out: FieldPoint = { x: p.x, y: p.y, color: [clamp01(c[0] as number), clamp01(c[1] as number), clamp01(c[2] as number)] };
    if (finite(p.opacity)) out.opacity = clamp01(p.opacity);
    if (finite(p.spread)) out.spread = Math.min(SPREAD_MAX, Math.max(SPREAD_MIN, p.spread));
    points.push(out);
  }
  if (!points.length || points.length > (MESH_MAX + 1) * (MESH_MAX + 1) * 4) return null;
  const field: PathColorField = { kind: r.kind, transform: { a: t.a as number, b: t.b as number, c: t.c as number, d: t.d as number, e: t.e as number, f: t.f as number }, points };
  if (r.kind === 'mesh') {
    if (!finite(r.rows) || !finite(r.cols)) return null;
    field.rows = Math.round(r.rows);
    field.cols = Math.round(r.cols);
    if (field.rows < 1 || field.cols < 1 || field.rows > MESH_MAX || field.cols > MESH_MAX || points.length !== (field.rows + 1) * (field.cols + 1)) return null;
  }
  return field;
}

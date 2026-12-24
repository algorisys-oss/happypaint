import { affinePathSpec, type Affine, type GradientStop, type PathAnchor, type PathGradient, type PathSpec, type StrokeCap, type StrokeJoin, type Subpath } from '../engine/stroke/bezier-path';
import { hasGroups, type VectorNode } from '../engine/vector/vector-tree';
import { normalizeStops } from '../engine/vector/gradient';
import { geometryBox } from '../engine/vector/selection-transform';
import { flips, HEAD_SCALE_MAX, HEAD_SCALE_MIN, type ArrowHead, type ArrowHeadKind } from '../engine/vector/arrowheads';

/**
 * svg-import — an SVG file's shapes as editable vector objects
 * (docs/pro-vector-roadmap.md, I/O). Written from the SVG 1.1 / 2 specs
 * (path grammar §9.3, arcs Appendix B.2.4, transforms §8.5, presentation
 * attributes and inheritance).
 *
 * Read: <path> (M L H V C S Q T A Z, absolute and relative), <rect> (with
 * rx/ry), <circle>, <ellipse>, <line>, <polyline>, <polygon>, nested <g> and
 * <svg>, transform lists, and fill / stroke / their opacities / width / caps /
 * joins / miter limit / dashes, inherited down the tree and from `style=""`.
 * Each shape becomes one PathSpec with a plain stroke; transforms are applied
 * to the geometry exactly (Béziers map through affine transforms). Not read:
 * text, images, patterns (their shape still comes in, with a black fill),
 * clip paths, masks, filters, CSS stylesheets. Linear and radial
 * gradient fills are read (`gradientFromSvg`): stops, units, transform and
 * href inheritance; not the focal point or spread (they pad). Hidden
 * shapes (display:none, visibility:hidden) are skipped.
 *
 * `<use>` (v0.228.7) draws what it points at, placed by its x / y and
 * transform. When it points at a `<symbol>`, the shapes come in as an
 * instance of a happypaint symbol (one symbol per `<symbol>` id, one
 * instance per `<use>`), so our own SVG export round-trips its symbols.
 *
 * The parsing below is pure; `svgToPathSpecs` needs a DOMParser (the browser).
 */

type Pt = { x: number; y: number };
const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** m ∘ n: apply n first, then m. */
export function multiply(m: Affine, n: Affine): Affine {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}

/** Numbers in an SVG attribute: signs, decimals, exponents, packed (".5.5"). */
export function parseNumbers(s: string): number[] {
  const out: number[] = [];
  const re = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(Number(m[0]));
  return out;
}

/** A `transform` list → one matrix (applied right to left, as SVG does). */
export function parseTransform(s: string | null | undefined): Affine {
  if (!s) return IDENTITY;
  let m = IDENTITY;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(s))) {
    const v = parseNumbers(t[2]);
    let n: Affine = IDENTITY;
    switch (t[1]) {
      case 'matrix':
        if (v.length >= 6) n = { a: v[0], b: v[1], c: v[2], d: v[3], e: v[4], f: v[5] };
        break;
      case 'translate':
        n = { ...IDENTITY, e: v[0] ?? 0, f: v[1] ?? 0 };
        break;
      case 'scale':
        n = { ...IDENTITY, a: v[0] ?? 1, d: v[1] ?? v[0] ?? 1 };
        break;
      case 'rotate': {
        const r = ((v[0] ?? 0) * Math.PI) / 180;
        const cos = Math.cos(r);
        const sin = Math.sin(r);
        const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
        // translate(cx,cy) rotate(r) translate(−cx,−cy)
        n = { a: cos, b: sin, c: -sin, d: cos, e: cx - cos * cx + sin * cy, f: cy - sin * cx - cos * cy };
        break;
      }
      case 'skewX':
        n = { ...IDENTITY, c: Math.tan(((v[0] ?? 0) * Math.PI) / 180) };
        break;
      case 'skewY':
        n = { ...IDENTITY, b: Math.tan(((v[0] ?? 0) * Math.PI) / 180) };
        break;
    }
    m = multiply(m, n);
  }
  return m;
}

// ── Path data → subpaths of anchors ──

/** Builds anchors segment by segment; handles are anchor-relative. */
class SubBuilder {
  subs: Subpath[] = [];
  private cur: PathAnchor[] = [];
  move(p: Pt): void {
    this.flush(false);
    this.cur = [{ x: p.x, y: p.y, kind: 'corner' }];
  }
  private last(): PathAnchor {
    if (!this.cur.length) this.cur = [{ x: 0, y: 0, kind: 'corner' }];
    return this.cur[this.cur.length - 1];
  }
  line(p: Pt): void {
    this.last();
    this.cur.push({ x: p.x, y: p.y, kind: 'corner' });
  }
  cubic(c1: Pt, c2: Pt, p: Pt): void {
    const a = this.last();
    a.outX = c1.x - a.x;
    a.outY = c1.y - a.y;
    this.cur.push({ x: p.x, y: p.y, inX: c2.x - p.x, inY: c2.y - p.y, kind: 'corner' });
  }
  /** Close: a last anchor sitting on the first merges into it (its in-handle
   *  becomes the first's), so the closing join is a real join. */
  close(): void {
    const a = this.cur;
    if (a.length >= 2) {
      const f = a[0];
      const l = a[a.length - 1];
      if (Math.hypot(f.x - l.x, f.y - l.y) < 1e-6) {
        if (l.inX !== undefined || l.inY !== undefined) {
          f.inX = l.inX;
          f.inY = l.inY;
        }
        a.pop();
      }
    }
    this.flush(true);
  }
  flush(closed: boolean): void {
    if (this.cur.length >= 2 || (closed && this.cur.length >= 1)) {
      // An anchor whose two handles are opposite is smooth (the Pen edits it so).
      for (const p of this.cur) {
        if (p.inX !== undefined && p.outX !== undefined) {
          const cross = (p.inX ?? 0) * (p.outY ?? 0) - (p.inY ?? 0) * (p.outX ?? 0);
          const dot = (p.inX ?? 0) * (p.outX ?? 0) + (p.inY ?? 0) * (p.outY ?? 0);
          if (Math.abs(cross) < 1e-6 * (1 + Math.abs(dot)) && dot < 0) p.kind = 'smooth';
        }
      }
      this.subs.push({ anchors: this.cur, closed });
    }
    this.cur = [];
  }
}

/**
 * An elliptical arc as cubics (SVG Appendix B.2.4: endpoint → centre
 * parameterisation, out-of-range radii scaled up, split into ≤ 90° pieces,
 * each a cubic with handles k = 4/3·tan(Δθ/4) along the tangents).
 */
export function arcToCubics(
  p0: Pt, rx: number, ry: number, phiDeg: number, largeArc: boolean, sweep: boolean, p1: Pt,
): [Pt, Pt, Pt][] {
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-12) return [];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx < 1e-12 || ry < 1e-12) return [[p0, p1, p1]]; // a straight line
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let coef = Math.sqrt(Math.max(0, num / den));
  if (largeArc === sweep) coef = -coef;
  const cxp = (coef * rx * y1) / ry;
  const cyp = (-coef * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (p0.x + p1.x) / 2;
  const cy = sin * cxp + cos * cyp + (p0.y + p1.y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const theta1 = angle(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let delta = angle((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  else if (sweep && delta < 0) delta += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
  const step = delta / n;
  const k = (4 / 3) * Math.tan(step / 4);
  const point = (t: number) => ({
    x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
    y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
  });
  const deriv = (t: number) => ({
    x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
    y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos,
  });
  const out: [Pt, Pt, Pt][] = [];
  for (let i = 0; i < n; i++) {
    const t0 = theta1 + i * step;
    const t1 = t0 + step;
    const a = point(t0);
    const b = i === n - 1 ? p1 : point(t1);
    const da = deriv(t0);
    const db = deriv(t1);
    out.push([
      { x: a.x + k * da.x, y: a.y + k * da.y },
      { x: b.x - k * db.x, y: b.y - k * db.y },
      b,
    ]);
  }
  return out;
}

/** Path data (`d`) → subpaths. Malformed data stops at the first bad command
 *  and keeps what was read, as browsers do. */
export function parsePathData(d: string): Subpath[] {
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const b = new SubBuilder();
  let i = 0;
  let cmd = '';
  let cur: Pt = { x: 0, y: 0 };
  let start: Pt = { x: 0, y: 0 };
  let lastC: Pt | null = null; // the last cubic's second control (for S)
  let lastQ: Pt | null = null; // the last quadratic's control (for T)
  const isCmd = (t: string | undefined) => !!t && /^[A-Za-z]$/.test(t);
  const num = (): number | null => {
    const t = tokens[i];
    if (t === undefined || isCmd(t)) return null;
    i++;
    return Number(t);
  };
  // Arc flags may be packed ("a1 1 0 011 1"): read single digits for them.
  const flag = (): boolean | null => {
    const t = tokens[i];
    if (t === undefined || isCmd(t)) return null;
    if (t[0] === '0' || t[0] === '1') {
      if (t.length === 1) i++;
      else tokens[i] = t.slice(1);
      return t[0] === '1';
    }
    return null;
  };
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++];
    else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const R = (x: number, y: number): Pt => (rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
    const C = cmd.toUpperCase();
    if (C === 'Z') {
      b.close();
      cur = { ...start };
      lastC = lastQ = null;
      continue;
    }
    if (C === 'M' || C === 'L' || C === 'T') {
      const x = num();
      const y = num();
      if (x === null || y === null) break;
      const p = R(x, y);
      if (C === 'M') {
        b.move(p);
        start = p;
        cmd = rel ? 'l' : 'L'; // more pairs after M are line-tos
        lastC = lastQ = null;
      } else if (C === 'L') {
        b.line(p);
        lastC = lastQ = null;
      } else {
        const q: Pt = lastQ ? { x: 2 * cur.x - lastQ.x, y: 2 * cur.y - lastQ.y } : cur;
        b.cubic(
          { x: cur.x + (2 / 3) * (q.x - cur.x), y: cur.y + (2 / 3) * (q.y - cur.y) },
          { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) },
          p,
        );
        lastQ = q;
        lastC = null;
      }
      cur = p;
    } else if (C === 'H' || C === 'V') {
      const v = num();
      if (v === null) break;
      const p = C === 'H' ? { x: rel ? cur.x + v : v, y: cur.y } : { x: cur.x, y: rel ? cur.y + v : v };
      b.line(p);
      cur = p;
      lastC = lastQ = null;
    } else if (C === 'C' || C === 'S') {
      let c1: Pt;
      if (C === 'C') {
        const x1 = num();
        const y1 = num();
        if (x1 === null || y1 === null) break;
        c1 = R(x1, y1);
      } else c1 = lastC ? { x: 2 * cur.x - lastC.x, y: 2 * cur.y - lastC.y } : cur;
      const x2 = num();
      const y2 = num();
      const x = num();
      const y = num();
      if (x2 === null || y2 === null || x === null || y === null) break;
      const c2 = R(x2, y2);
      const p = R(x, y);
      b.cubic(c1, c2, p);
      lastC = c2;
      lastQ = null;
      cur = p;
    } else if (C === 'Q') {
      const qx = num();
      const qy = num();
      const x = num();
      const y = num();
      if (qx === null || qy === null || x === null || y === null) break;
      const q = R(qx, qy);
      const p = R(x, y);
      b.cubic(
        { x: cur.x + (2 / 3) * (q.x - cur.x), y: cur.y + (2 / 3) * (q.y - cur.y) },
        { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) },
        p,
      );
      lastQ = q;
      lastC = null;
      cur = p;
    } else if (C === 'A') {
      const rx = num();
      const ry = num();
      const rot = num();
      const large = flag();
      const sweep = flag();
      const x = num();
      const y = num();
      if (rx === null || ry === null || rot === null || large === null || sweep === null || x === null || y === null) break;
      const p = R(x, y);
      for (const [c1, c2, e] of arcToCubics(cur, rx, ry, rot, large, sweep, p)) b.cubic(c1, c2, e);
      cur = p;
      lastC = lastQ = null;
    } else break;
  }
  b.flush(false);
  return b.subs;
}

// ── Styles ──

const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], lime: [0, 255, 0], green: [0, 128, 0],
  blue: [0, 0, 255], yellow: [255, 255, 0], cyan: [0, 255, 255], aqua: [0, 255, 255], magenta: [255, 0, 255],
  fuchsia: [255, 0, 255], gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192],
  maroon: [128, 0, 0], olive: [128, 128, 0], navy: [0, 0, 128], purple: [128, 0, 128], teal: [0, 128, 128],
  orange: [255, 165, 0], pink: [255, 192, 203], brown: [165, 42, 42],
};

/** A paint value → RGB 0..1, `null` for none, `undefined` for "not a colour
 *  we read" (a gradient: url(#…)) — the caller then uses black. */
export function parseColor(v: string | null | undefined): [number, number, number] | null | undefined {
  if (v === null || v === undefined) return undefined;
  const s = v.trim().toLowerCase();
  if (s === 'none' || s === 'transparent') return null;
  if (s === 'currentcolor') return [0, 0, 0];
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16) / 255) as [number, number, number];
  }
  const rgb = s.match(/^rgba?\(([^)]*)\)$/);
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean);
    const ch = parts.slice(0, 3).map((p) => (p.endsWith('%') ? Number(p.slice(0, -1)) / 100 : Number(p) / 255));
    if (ch.length === 3 && ch.every((c) => Number.isFinite(c))) return ch.map((c) => Math.min(1, Math.max(0, c))) as [number, number, number];
  }
  const named = NAMED[s];
  return named ? (named.map((c) => c / 255) as [number, number, number]) : undefined;
}

/** The style properties we read, as inherited down the tree. */
export interface SvgStyle {
  fill: [number, number, number] | null;
  /** The id a `fill="url(#id)"` points at (`fill` is then its fallback). */
  fillRef?: string;
  stroke: [number, number, number] | null;
  strokeWidth: number;
  opacity: number; // the element's own (not inherited; multiplied per group)
  fillOpacity: number;
  strokeOpacity: number;
  cap: StrokeCap;
  join: StrokeJoin;
  miterLimit: number;
  dash: number[] | null;
  hidden: boolean;
  /** SVG's `fill-rule` (inherited; initial value nonzero). */
  fillRule?: 'nonzero' | 'evenodd';
  /** The ids `marker-start` / `marker-end` point at (inherited). */
  markerStart?: string;
  markerEnd?: string;
}

/** SVG's initial values: black fill, no stroke, width 1, butt caps, miter joins. */
export const INITIAL_STYLE: SvgStyle = {
  fill: [0, 0, 0],
  stroke: null,
  strokeWidth: 1,
  opacity: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  hidden: false,
};

/** `style="a: b; c: d"` → a map. */
export function parseStyleAttr(s: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (s ?? '').split(';')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  return out;
}

/** One element's style: its attributes and `style=""` over what it inherits. */
export function resolveStyle(get: (name: string) => string | null, parent: SvgStyle): SvgStyle {
  const css = parseStyleAttr(get('style'));
  const prop = (name: string) => css[name] ?? get(name) ?? undefined;
  const s: SvgStyle = { ...parent, opacity: 1 };
  const fill = prop('fill');
  if (fill !== undefined && fill !== 'inherit') {
    const ref = fill.match(/^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)\s*(.*)$/);
    const c = parseColor(ref ? ref[2] || undefined : fill);
    s.fill = c === undefined ? [0, 0, 0] : c;
    if (ref) s.fillRef = ref[1];
    else delete s.fillRef;
  }
  const stroke = prop('stroke');
  if (stroke !== undefined && stroke !== 'inherit') {
    const c = parseColor(stroke);
    s.stroke = c === undefined ? [0, 0, 0] : c;
  }
  const n = (name: string, fallback: number) => {
    const v = prop(name);
    const x = v === undefined ? NaN : parseFloat(v);
    return Number.isFinite(x) ? x : fallback;
  };
  s.strokeWidth = Math.max(0, n('stroke-width', parent.strokeWidth));
  s.opacity = Math.min(1, Math.max(0, n('opacity', 1)));
  s.fillOpacity = Math.min(1, Math.max(0, n('fill-opacity', parent.fillOpacity)));
  s.strokeOpacity = Math.min(1, Math.max(0, n('stroke-opacity', parent.strokeOpacity)));
  s.miterLimit = Math.max(1, n('stroke-miterlimit', parent.miterLimit));
  const cap = prop('stroke-linecap');
  if (cap === 'butt' || cap === 'round' || cap === 'square') s.cap = cap;
  const join = prop('stroke-linejoin');
  if (join === 'miter' || join === 'round' || join === 'bevel') s.join = join;
  else if (join === 'miter-clip' || join === 'arcs') s.join = 'miter';
  const dash = prop('stroke-dasharray');
  if (dash !== undefined) {
    const v = dash === 'none' ? [] : parseNumbers(dash);
    // An odd count repeats (SVG), and a bad list means solid.
    s.dash = v.length && v.every((x) => x >= 0) && v.some((x) => x > 0) ? (v.length % 2 ? [...v, ...v] : v) : null;
  }
  const rule = prop('fill-rule');
  if (rule === 'nonzero' || rule === 'evenodd') s.fillRule = rule;
  // Markers (v0.255.0): the `marker` shorthand sets every end, then the
  // longhands; `none` clears an inherited one.
  const markerId = (v: string | undefined): string | undefined | null =>
    v === undefined || v === 'inherit' ? undefined : (/^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(v)?.[1] ?? null);
  for (const [key, name] of [
    ['markerStart', 'marker'],
    ['markerEnd', 'marker'],
    ['markerStart', 'marker-start'],
    ['markerEnd', 'marker-end'],
  ] as const) {
    const id = markerId(prop(name));
    if (id === null) delete s[key];
    else if (id !== undefined) s[key] = id;
  }
  const display = prop('display');
  const visibility = prop('visibility');
  s.hidden = parent.hidden || display === 'none' || visibility === 'hidden' || visibility === 'collapse';
  return s;
}

/**
 * One shape's geometry + style → path objects (in the shape's own
 * coordinates; the caller applies the transform). SVG fills an open subpath as
 * if it were closed but strokes it open; one of our objects cannot be both, so
 * a filled and stroked open path becomes two: the fill, then the stroke.
 */
export function specsFromStyle(subpaths: Subpath[], style: SvgStyle, groupOpacity: number): PathSpec[] {
  if (!subpaths.length || style.hidden) return [];
  const o = groupOpacity * style.opacity;
  const fillable = subpaths.filter((s) => s.anchors.length >= 3);
  const fill = style.fill && fillable.length ? { color: style.fill, opacity: o * style.fillOpacity } : undefined;
  // SVG fills non-zero unless told otherwise; even-odd is our default, so only
  // non-zero needs writing down.
  const rule = (style.fillRule ?? 'nonzero') === 'nonzero' ? { fillRule: 'nonzero' as const } : {};
  const stroke = style.stroke && style.strokeWidth > 0 ? strokeOf(style, o) : undefined;
  if (!fill) return stroke ? [{ subpaths, stroke }] : [];
  const allClosed = subpaths.every((s) => s.closed);
  if (allClosed) return [{ subpaths, fill, ...rule, ...(stroke ? { stroke } : {}) }];
  const closedCopies = fillable.map((s) => ({ ...s, closed: true }));
  return stroke ? [{ subpaths: closedCopies, fill, ...rule }, { subpaths, stroke }] : [{ subpaths: closedCopies, fill, ...rule }];
}

function strokeOf(style: SvgStyle, o: number): NonNullable<PathSpec['stroke']> {
  return {
    kind: 'plain',
    brushId: 'hard-round',
    size: style.strokeWidth,
    color: style.stroke!,
    opacity: o * style.strokeOpacity,
    cap: style.cap,
    join: style.join,
    ...(style.miterLimit !== 4 ? { miterLimit: style.miterLimit } : {}),
    ...(style.dash ? { dash: style.dash } : {}),
  };
}

// ── Shapes ──

const n0 = (v: string | null) => {
  const x = v === null ? NaN : parseFloat(v);
  return Number.isFinite(x) ? x : 0;
};

/** The basic shapes as path data, per the SVG spec's equivalent paths. */
export function shapeToPathData(tag: string, get: (name: string) => string | null): string | null {
  switch (tag) {
    case 'path':
      return get('d');
    case 'rect': {
      const x = n0(get('x'));
      const y = n0(get('y'));
      const w = n0(get('width'));
      const h = n0(get('height'));
      if (w <= 0 || h <= 0) return null;
      let rx = get('rx') !== null ? n0(get('rx')) : NaN;
      let ry = get('ry') !== null ? n0(get('ry')) : NaN;
      if (!Number.isFinite(rx)) rx = Number.isFinite(ry) ? ry : 0;
      if (!Number.isFinite(ry)) ry = rx;
      rx = Math.min(Math.max(0, rx), w / 2);
      ry = Math.min(Math.max(0, ry), h / 2);
      if (!rx || !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      return (
        `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}` +
        `A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}` +
        `V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
      );
    }
    case 'circle':
    case 'ellipse': {
      const cx = n0(get('cx'));
      const cy = n0(get('cy'));
      const rx = tag === 'circle' ? n0(get('r')) : n0(get('rx'));
      const ry = tag === 'circle' ? rx : n0(get('ry'));
      if (rx <= 0 || ry <= 0) return null;
      return `M${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx} ${cy + ry}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx} ${cy - ry}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}Z`;
    }
    case 'line':
      return `M${n0(get('x1'))} ${n0(get('y1'))}L${n0(get('x2'))} ${n0(get('y2'))}`;
    case 'polyline':
    case 'polygon': {
      const v = parseNumbers(get('points') ?? '');
      if (v.length < 4) return null;
      let d = `M${v[0]} ${v[1]}`;
      for (let i = 2; i + 1 < v.length; i += 2) d += `L${v[i]} ${v[i + 1]}`;
      return tag === 'polygon' ? d + 'Z' : d;
    }
    default:
      return null;
  }
}

/** Where the SVG's user space lands in document pixels: the viewBox mapped
 *  onto width × height (uniform, centred — `xMidYMid meet`, the default). */
export function rootMap(get: (name: string) => string | null): { map: Affine; width: number; height: number } {
  const vb = parseNumbers(get('viewBox') ?? '');
  const px = (v: string | null) => (v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : NaN);
  let w = px(get('width'));
  let h = px(get('height'));
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    if (!Number.isFinite(w) && !Number.isFinite(h)) {
      w = vb[2];
      h = vb[3];
    } else if (!Number.isFinite(w)) w = (h * vb[2]) / vb[3];
    else if (!Number.isFinite(h)) h = (w * vb[3]) / vb[2];
    const s = Math.min(w / vb[2], h / vb[3]);
    const tx = (w - vb[2] * s) / 2 - vb[0] * s;
    const ty = (h - vb[3] * s) / 2 - vb[1] * s;
    return { map: { a: s, b: 0, c: 0, d: s, e: tx, f: ty }, width: w, height: h };
  }
  return { map: IDENTITY, width: Number.isFinite(w) ? w : 0, height: Number.isFinite(h) ? h : 0 };
}

// ── Gradients ──

/** A length that may be a percentage: `50%` → 0.5 × `whole`. */
function lengthOf(v: string | null, whole: number, fallback: number): number {
  if (v === null) return fallback;
  const t = v.trim();
  const x = parseFloat(t);
  if (!Number.isFinite(x)) return fallback;
  return t.endsWith('%') ? (x / 100) * whole : x;
}

/**
 * A gradient element as a `PathGradient` in the shape's own user space.
 * `get` reads an attribute, following the href chain (the caller does that);
 * `stops` are the element's stops (or the one it inherits them from); `box` is
 * the shape's geometry box, for the default objectBoundingBox units; `view`
 * is the viewport size, for percentages in user space. SVG's order: units box
 * · gradientTransform · the gradient's own line or circle. Null when there are
 * no stops (SVG paints nothing).
 */
export function gradientFromSvg(
  tag: 'lineargradient' | 'radialgradient',
  get: (name: string) => string | null,
  stops: GradientStop[],
  box: { x: number; y: number; width: number; height: number },
  view: { width: number; height: number },
): PathGradient | null {
  if (!stops.length) return null;
  const bbox = get('gradientUnits') !== 'userSpaceOnUse';
  // In bbox units a percentage is of 1; in user space, of the viewport.
  const W = bbox ? 1 : view.width;
  const H = bbox ? 1 : view.height;
  const D = bbox ? 1 : Math.hypot(view.width, view.height) / Math.SQRT2;
  let own: Affine;
  let focal: { x: number; y: number } | undefined;
  if (tag === 'lineargradient') {
    const x1 = lengthOf(get('x1'), W, 0);
    const y1 = lengthOf(get('y1'), H, 0);
    const x2 = lengthOf(get('x2'), W, bbox ? 1 : view.width);
    const y2 = lengthOf(get('y2'), H, 0);
    let dx = x2 - x1;
    const dy = y2 - y1;
    if (Math.hypot(dx, dy) < 1e-9) dx = 1e-9; // SVG: the last stop's colour; near enough
    own = { a: dx, b: dy, c: -dy, d: dx, e: x1, f: y1 };
  } else {
    const cx = lengthOf(get('cx'), W, bbox ? 0.5 : view.width / 2);
    const cy = lengthOf(get('cy'), H, bbox ? 0.5 : view.height / 2);
    const r = Math.max(1e-9, lengthOf(get('r'), D, bbox ? 0.5 : D / 2));
    own = { a: r, b: 0, c: 0, d: r, e: cx, f: cy };
    // The focal point (fx / fy default to the centre), in gradient space.
    const fx = lengthOf(get('fx'), W, cx);
    const fy = lengthOf(get('fy'), H, cy);
    if (Math.abs(fx - cx) > 1e-9 || Math.abs(fy - cy) > 1e-9) focal = { x: (fx - cx) / r, y: (fy - cy) / r };
  }
  const sm = get('spreadMethod');
  const spread = sm === 'reflect' || sm === 'repeat' ? sm : undefined;
  let m = multiply(parseTransform(get('gradientTransform')), own);
  if (bbox) m = multiply({ a: Math.max(box.width, 1e-9), b: 0, c: 0, d: Math.max(box.height, 1e-9), e: box.x, f: box.y }, m);
  return {
    kind: tag === 'lineargradient' ? 'linear' : 'radial',
    transform: m,
    stops: normalizeStops(stops),
    ...(focal ? { focal } : {}),
    ...(spread ? { spread } : {}),
  };
}

/** A `<stop>`'s offset, colour and opacity (attributes or `style=""`). */
export function stopOf(get: (name: string) => string | null): GradientStop {
  const css = parseStyleAttr(get('style'));
  const prop = (n: string) => css[n] ?? get(n);
  const off = prop('offset');
  const o = off === null ? 0 : off.trim().endsWith('%') ? parseFloat(off) / 100 : parseFloat(off);
  const op = parseFloat(prop('stop-opacity') ?? '1');
  return {
    offset: Number.isFinite(o) ? o : 0,
    color: parseColor(prop('stop-color') ?? 'black') ?? [0, 0, 0],
    opacity: Number.isFinite(op) ? Math.max(0, Math.min(1, op)) : 1,
  };
}

// ── The document ──

/**
 * The arrowhead nearest an SVG `<marker>` (v0.255.0): SVG draws any picture
 * at a line's end, we draw one of six heads, so the marker's first shape is
 * read for its outline — a circle is a Dot (filled) or Circle (not), a
 * closed three-point shape a Triangle, an open V an Arrow, four points a
 * Diamond (or a notched Triangle), a line or thin box a Bar. Its size comes
 * from markerWidth: in stroke widths by default (markerUnits), as is our head
 * unit. A start marker with `orient="auto"` lies along the line, so a pointed
 * one points back into it: flipped. Null: no shape we can read.
 */
export function headFromMarker(marker: Element, strokeWidth: number, atStart: boolean): ArrowHead | null {
  const at = (el: Element) => (name: string) => el.getAttribute(name);
  let kind: ArrowHeadKind | null = null;
  for (const el of Array.from(marker.querySelectorAll('path, polygon, polyline, circle, ellipse, rect, line'))) {
    const tag = el.localName.toLowerCase();
    const st = resolveStyle(at(el), INITIAL_STYLE);
    if (st.hidden) continue;
    const filled = !!st.fill;
    if (tag === 'circle' || tag === 'ellipse') kind = filled ? 'dot' : 'circle';
    else if (tag === 'line') kind = 'bar';
    else if (tag === 'rect') {
      const w = parseFloat(el.getAttribute('width') ?? '0') || 0;
      const h = parseFloat(el.getAttribute('height') ?? '0') || 0;
      kind = Math.min(w, h) <= Math.max(w, h) * 0.5 ? 'bar' : 'diamond';
    } else {
      const d = shapeToPathData(tag, at(el));
      const sub = d ? parsePathData(d).find((sp) => sp.anchors.length >= 2) : undefined;
      if (!sub) continue;
      // A closing point on the first one is not another corner.
      const A = sub.anchors;
      const pts = A.length > 2 && Math.hypot(A[A.length - 1].x - A[0].x, A[A.length - 1].y - A[0].y) < 1e-6 ? A.slice(0, -1) : A;
      const curved = sub.anchors.some((a) => (a.inX ?? 0) !== 0 || (a.inY ?? 0) !== 0 || (a.outX ?? 0) !== 0 || (a.outY ?? 0) !== 0);
      const closed = sub.closed || tag === 'polygon';
      if (curved) kind = filled ? 'dot' : 'circle';
      else if (pts.length === 2) kind = 'bar';
      else if (pts.length === 3) kind = closed && filled ? 'triangle' : 'arrow';
      else if (pts.length === 4) {
        // A notched arrow has one point inside the triangle of the others.
        const inside = pts.some((p, i) => {
          const [a, b, c] = pts.filter((_, j) => j !== i);
          const cr = (u: { x: number; y: number }, v: { x: number; y: number }) => (v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x);
          const s1 = cr(a, b);
          const s2 = cr(b, c);
          const s3 = cr(c, a);
          return (s1 > 0 && s2 > 0 && s3 > 0) || (s1 < 0 && s2 < 0 && s3 < 0);
        });
        kind = inside ? 'triangle' : 'diamond';
      } else kind = 'triangle';
    }
    break;
  }
  if (!kind) return null;
  const head: ArrowHead = { kind };
  const mw = parseFloat(marker.getAttribute('markerWidth') ?? '3');
  const units = marker.getAttribute('markerUnits') === 'userSpaceOnUse' ? 1 / Math.max(1e-6, strokeWidth) : 1;
  // markerWidth in stroke widths; our head is 4 units long, a unit being the
  // width (at least 2 px).
  const widths = (Number.isFinite(mw) && mw > 0 ? mw : 3) * units;
  const scale = (widths * strokeWidth) / (4 * Math.max(2, strokeWidth));
  const k = Math.round(Math.min(HEAD_SCALE_MAX, Math.max(HEAD_SCALE_MIN, scale)) * 100) / 100;
  if (Math.abs(k - 1) > 0.05) head.scale = k;
  if (atStart && (marker.getAttribute('orient') ?? '') === 'auto' && flips(kind)) head.flip = true;
  return head;
}

const SKIP = new Set(['defs', 'clippath', 'mask', 'pattern', 'lineargradient', 'radialgradient', 'filter', 'symbol', 'marker', 'style', 'script', 'title', 'desc', 'metadata', 'text', 'image', 'foreignobject']);

/**
 * Every shape in the SVG as a PathSpec, in paint order, in document pixels
 * (the root viewBox mapped to its width × height). Needs a DOMParser.
 * Throws when the text is not SVG.
 */
export function svgToPathSpecs(text: string): { specs: PathSpec[]; tree?: VectorNode[]; width: number; height: number; skipped: number } {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('Not an SVG file');
  const at = (el: Element) => (name: string) => el.getAttribute(name);
  const { map, width, height } = rootMap(at(root));
  const specs: PathSpec[] = [];
  let skipped = 0;
  const byId = (id: string): Element | null => {
    for (const el of Array.from(doc.getElementsByTagName('*'))) if (el.getAttribute('id') === id) return el;
    return null;
  };
  /** The gradient `id` names, for a shape with geometry `box`; follows href
   *  for attributes and stops; null when it is not a gradient we read. */
  const gradientFor = (id: string, box: { x: number; y: number; width: number; height: number }): PathGradient | null => {
    const chain: Element[] = [];
    for (let el = byId(id); el && chain.length < 8 && !chain.includes(el); ) {
      chain.push(el);
      const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      el = href?.startsWith('#') ? byId(href.slice(1)) : null;
    }
    const tag = chain[0]?.localName.toLowerCase();
    if (tag !== 'lineargradient' && tag !== 'radialgradient') return null;
    const get = (name: string) => {
      for (const el of chain) {
        // Attributes inherit along the chain only between gradients of one kind
        // (SVG); units, transform and spread are shared by both kinds.
        const shared = name === 'gradientUnits' || name === 'gradientTransform' || name === 'spreadMethod';
        if ((shared || el.localName.toLowerCase() === tag) && el.hasAttribute(name)) return el.getAttribute(name);
      }
      return null;
    };
    const stopEls = chain.map((el) => Array.from(el.children).filter((c) => c.localName.toLowerCase() === 'stop')).find((l) => l.length) ?? [];
    return gradientFromSvg(tag, get, stopEls.map((el) => stopOf(at(el))), box, { width, height });
  };
  // <use> of a <symbol>: one happypaint symbol per <symbol> element, a fresh
  // instance per <use>. `inUse` guards against reference cycles.
  const symbolIds = new Map<Element, { id: string; name: string }>();
  const fresh = () => Math.random().toString(36).slice(2, 10);
  const inUse = new Set<Element>();
  // Groups and clipping masks (v0.237.0): the walk builds the vector tree
  // beside the shapes. A <g> of two or more drawn items is a group (one item:
  // no wrapper — exporters wrap almost everything); clip-path="url(#…)" on a
  // group or shape is a clipping mask whose clip path is the <clipPath>'s
  // shapes joined into one, unpainted.
  let groupN = 0;
  const label = (el: Element): string =>
    (el.getAttribute('inkscape:label') ?? el.getAttributeNS('http://www.inkscape.org/namespaces/inkscape', 'label') ?? el.getAttribute('id') ?? '').trim().slice(0, 60);
  const clipRefOf = (el: Element): string | null => {
    const raw = el.getAttribute('clip-path') ?? /(?:^|;)\s*clip-path\s*:\s*([^;]+)/.exec(el.getAttribute('style') ?? '')?.[1] ?? null;
    return raw ? (/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(raw)?.[1] ?? null) : null;
  };
  /** The clip path an element names, as one unpainted shape in its space. */
  const clipShape = (id: string, mm: Affine, st: SvgStyle): PathSpec | null => {
    const cp = byId(id);
    if (!cp || cp.localName.toLowerCase() !== 'clippath' || cp.getAttribute('clipPathUnits') === 'objectBoundingBox') return null;
    const sink: PathSpec[] = [];
    const cm = multiply(mm, parseTransform(cp.getAttribute('transform')));
    for (const c of Array.from(cp.children)) walk(c, cm, { ...st, opacity: 1 }, 1, [], sink);
    const subpaths = sink.flatMap((p) => p.subpaths.filter((sp) => sp.closed));
    if (!subpaths.length) return null;
    const rule = cp.querySelector('[clip-rule="evenodd"]') ? {} : { fillRule: 'nonzero' as const };
    return { id: fresh(), subpaths, ...rule };
  };
  /** Wrap `kids` as the element's group / clipping mask, into `out`. */
  const wrapGroup = (el: Element, kids: VectorNode[], out: VectorNode[], sink: PathSpec[], mm: Affine, st: SvgStyle, isGroup: boolean) => {
    const ref = clipRefOf(el);
    const clip = ref ? clipShape(ref, mm, st) : null;
    if (clip && kids.length) {
      sink.push(clip);
      out.push({ kind: 'group', group: { id: fresh(), name: label(el) || `Clip Group ${++groupN}`, clip: true }, children: [...kids, { kind: 'shape', id: clip.id! }] });
    } else if (isGroup && kids.length >= 2) {
      out.push({ kind: 'group', group: { id: fresh(), name: label(el) || `Group ${++groupN}` }, children: kids });
    } else out.push(...kids);
  };
  const walk = (el: Element, m: Affine, style: SvgStyle, groupOpacity: number, out: VectorNode[] = topNodes, sink: PathSpec[] = specs) => {
    const tag = el.localName.toLowerCase();
    if (SKIP.has(tag)) {
      if (tag === 'text' || tag === 'image') skipped++;
      return;
    }
    const get = at(el);
    const st = resolveStyle(get, style);
    if (st.hidden) return;
    const mm = multiply(m, parseTransform(get('transform')));
    if (tag === 'use') {
      const href = get('href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? get('xlink:href');
      const target = href?.startsWith('#') ? byId(href.slice(1)) : null;
      if (!target || inUse.has(target) || inUse.size > 16) return;
      const place = multiply(mm, { a: 1, b: 0, c: 0, d: 1, e: parseFloat(get('x') ?? '0') || 0, f: parseFloat(get('y') ?? '0') || 0 });
      inUse.add(target);
      const from = sink.length;
      const ttag = target.localName.toLowerCase();
      if (ttag === 'symbol') {
        // A symbol's own viewBox is not read; its content draws in its user space.
        for (const c of Array.from(target.children)) walk(c, place, { ...st, opacity: 1 }, groupOpacity * st.opacity, out, sink);
        let sym = symbolIds.get(target);
        if (!sym) {
          const label = target.getAttribute('inkscape:label') ?? target.getAttributeNS('http://www.inkscape.org/namespaces/inkscape', 'label') ?? target.getAttribute('id') ?? 'Symbol';
          symbolIds.set(target, (sym = { id: fresh(), name: label.trim().slice(0, 60) || 'Symbol' }));
        }
        const instance = fresh();
        for (let k = from; k < sink.length; k++) {
          if (!sink[k].symbol) sink[k] = { ...sink[k], symbol: { id: sym.id, name: sym.name, instance, transform: { ...place } } };
        }
      } else {
        walk(target, place, st, groupOpacity, out, sink);
      }
      inUse.delete(target);
      return;
    }
    if (tag === 'g' || tag === 'svg' || tag === 'a' || tag === 'switch') {
      const kids: VectorNode[] = [];
      for (const c of Array.from(el.children)) walk(c, mm, { ...st, opacity: 1 }, groupOpacity * st.opacity, kids, sink);
      // An Inkscape / happypaint *layer* is not a group of shapes: its items
      // go in flat (a clip on it still clips them).
      const layerG = (el.getAttribute('inkscape:groupmode') ?? el.getAttributeNS('http://www.inkscape.org/namespaces/inkscape', 'groupmode')) === 'layer';
      wrapGroup(el, kids, out, sink, mm, st, tag === 'g' && !layerG);
      return;
    }
    const d = shapeToPathData(tag, get);
    if (d === null) return;
    const kids: VectorNode[] = [];
    for (const spec of specsFromStyle(parsePathData(d), st, groupOpacity)) {
      if (spec.fill && st.fillRef) {
        const box = geometryBox([spec]);
        const g = box ? gradientFor(st.fillRef, box) : null;
        if (g) spec.fill = { ...spec.fill, color: [...g.stops[0].color] as [number, number, number], gradient: g };
      }
      // Markers on an open plain line become its arrowheads (v0.255.0).
      if (spec.stroke?.kind === 'plain' && (st.markerStart || st.markerEnd) && spec.subpaths.some((sp) => !sp.closed)) {
        for (const [id, key, atStart] of [
          [st.markerStart, 'startHead', true],
          [st.markerEnd, 'endHead', false],
        ] as const) {
          const mk = id ? byId(id) : null;
          if (mk?.localName.toLowerCase() !== 'marker') continue;
          const h = headFromMarker(mk, spec.stroke.size, atStart);
          if (h) spec.stroke = { ...spec.stroke, [key]: h };
        }
      }
      const placed = { ...affinePathSpec(spec, mm), id: fresh() };
      sink.push(placed);
      kids.push({ kind: 'shape', id: placed.id });
    }
    wrapGroup(el, kids, out, sink, mm, st, false);
  };
  const topNodes: VectorNode[] = [];
  for (const c of Array.from(root.children)) walk(c, map, resolveStyle(at(root), INITIAL_STYLE), 1);
  return { specs, ...(hasGroups(topNodes) ? { tree: topNodes } : {}), width, height, skipped };
}

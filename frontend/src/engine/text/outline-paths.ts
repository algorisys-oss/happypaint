import type { PathAnchor, Pt, Subpath } from '../stroke/bezier-path';
import type { TracedLoop } from './glyph-trace';

/**
 * outline-paths — glyph outlines (font path commands, or traced loops) as
 * editable subpaths for Create Outlines.
 *
 * Font outlines are in font units with y up; `map` takes a font-unit point
 * to the document (scale, flip, the glyph's pen position, the text object's
 * rotation). The map is affine, so mapping a Bézier's control points maps
 * the curve exactly; handles are then stored relative to their anchors.
 * TrueType quadratics are raised to cubics exactly:
 * `c1 = p0 + ⅔(q − p0)`, `c2 = p3 + ⅔(q − p3)`.
 */

export interface PathCommand {
  command: 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'bezierCurveTo' | 'closePath';
  args: number[];
}

const EPS = 1e-9;

/** Mark an anchor smooth when its handles are collinear and opposite. */
function settleKind(a: PathAnchor): PathAnchor {
  if (a.inX === undefined || a.outX === undefined) return a;
  const cross = a.inX * a.outY! - a.inY! * a.outX;
  const dot = a.inX * a.outX + a.inY! * a.outY!;
  const li = Math.hypot(a.inX, a.inY!);
  const lo = Math.hypot(a.outX, a.outY!);
  return li > EPS && lo > EPS && Math.abs(cross) <= 1e-6 * li * lo && dot < 0 ? { ...a, kind: 'smooth' } : a;
}

const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 1e-7 && Math.abs(a.y - b.y) < 1e-7;

/** Font path commands → closed subpaths in document space. */
export function commandsToSubpaths(cmds: readonly PathCommand[], map: (x: number, y: number) => Pt): Subpath[] {
  const out: Subpath[] = [];
  let anchors: PathAnchor[] = [];
  let cur: Pt | null = null;
  const flush = () => {
    if (anchors.length >= 2) {
      // A contour that ends on its start: the last anchor *is* the first.
      const last = anchors[anchors.length - 1];
      if (same(last, anchors[0])) {
        anchors.pop();
        anchors[0] = { ...anchors[0], ...(last.inX !== undefined ? { inX: last.inX, inY: last.inY } : {}) };
      }
      if (anchors.length >= 2) out.push({ anchors: anchors.map(settleKind), closed: true });
    }
    anchors = [];
    cur = null;
  };
  const addCubic = (c1: Pt, c2: Pt, p: Pt) => {
    const prev = anchors[anchors.length - 1];
    prev.outX = c1.x - prev.x;
    prev.outY = c1.y - prev.y;
    anchors.push({ x: p.x, y: p.y, inX: c2.x - p.x, inY: c2.y - p.y, kind: 'corner' });
    cur = p;
  };
  for (const c of cmds) {
    const a = c.args;
    switch (c.command) {
      case 'moveTo': {
        flush();
        const p = map(a[0], a[1]);
        cur = p;
        anchors.push({ x: p.x, y: p.y, kind: 'corner' });
        break;
      }
      case 'lineTo': {
        if (!cur) break;
        const p = map(a[0], a[1]);
        if (same(p, cur)) break;
        anchors.push({ x: p.x, y: p.y, kind: 'corner' });
        cur = p;
        break;
      }
      case 'quadraticCurveTo': {
        if (!cur) break;
        const q = map(a[0], a[1]);
        const p = map(a[2], a[3]);
        const p0 = cur;
        addCubic({ x: p0.x + (2 / 3) * (q.x - p0.x), y: p0.y + (2 / 3) * (q.y - p0.y) }, { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) }, p);
        break;
      }
      case 'bezierCurveTo': {
        if (!cur) break;
        addCubic(map(a[0], a[1]), map(a[2], a[3]), map(a[4], a[5]));
        break;
      }
      case 'closePath':
        // A straight closing edge needs no anchor: the subpath is closed.
        flush();
        break;
    }
  }
  flush();
  return out;
}

/** Traced loops (image px) → closed subpaths through `map`. */
export function tracedToSubpaths(loops: readonly TracedLoop[], map: (x: number, y: number) => Pt): Subpath[] {
  const out: Subpath[] = [];
  for (const l of loops) {
    const n = l.pieces.length;
    if (n < 2) continue;
    const anchors: PathAnchor[] = l.pieces.map((c, i) => {
      const p = map(c[0].x, c[0].y);
      const o = map(c[1].x, c[1].y);
      const prev = l.pieces[(i - 1 + n) % n];
      const ip = map(prev[2].x, prev[2].y);
      return { x: p.x, y: p.y, outX: o.x - p.x, outY: o.y - p.y, inX: ip.x - p.x, inY: ip.y - p.y, kind: l.corner[i] ? 'corner' : 'smooth' };
    });
    out.push({ anchors, closed: true });
  }
  return out;
}

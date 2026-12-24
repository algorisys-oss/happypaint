import { describe, expect, test } from 'bun:test';
import { ARROW_HEAD_KINDS, hasHeads, headShape, isHeadPart, paintGroups, trimSubpath, type ArrowHead } from './arrowheads';
import { expandAppearance, paintsOf } from './appearance';
import { vectorSpecBounds } from './vector-paths';
import { outlineStrokeSpecs } from './offset';
import { cubicAt, flattenSubpath, type PathSpec, type PathStrokeStyle, type Subpath } from '../stroke/bezier-path';
import { pathElement } from '../../storage/svg-export';

const stroke = (size: number, heads: { startHead?: ArrowHead; endHead?: ArrowHead } = {}): PathStrokeStyle => ({
  kind: 'plain',
  brushId: 'plain',
  size,
  color: [0, 0, 1],
  opacity: 1,
  ...heads,
});
const line = (s: PathStrokeStyle, x1 = 200): PathSpec => ({
  subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: x1, y: 0, kind: 'corner' }] }],
  stroke: s,
});
const last = (sub: Subpath) => sub.anchors[sub.anchors.length - 1];
const xs = (sub: Subpath) => sub.anchors.map((a) => a.x);

describe('arrowheads', () => {
  test('a shape without heads is drawn exactly as before (same object)', () => {
    const spec = line(stroke(4));
    expect(paintsOf(spec)).toEqual([spec]);
    expect(paintsOf(spec)[0]).toBe(spec);
    expect(hasHeads(spec.stroke)).toBe(false);
  });

  test('heads apply to plain strokes only', () => {
    expect(hasHeads({ ...stroke(4, { endHead: { kind: 'triangle' } }), kind: 'brush' })).toBe(false);
    expect(hasHeads(stroke(0, { endHead: { kind: 'triangle' } }))).toBe(false);
    expect(hasHeads(stroke(4, { endHead: { kind: 'nope' as never } }))).toBe(false);
  });

  test('an end triangle: the line stops inside the head, the head tip is the line end', () => {
    const w = 4;
    const parts = paintsOf(line(stroke(w, { endHead: { kind: 'triangle' } })));
    expect(parts.length).toBe(2);
    const [ln, head] = parts;
    expect(ln.stroke?.endHead).toBeUndefined();
    expect(isHeadPart(head)).toBe(true);
    expect(head.fill?.color).toEqual([0, 0, 1]);
    // Head 4 units long (unit = the width): tip at 200, base at 184.
    const hx = xs(head.subpaths[0]);
    expect(Math.max(...hx)).toBeCloseTo(200, 6);
    expect(Math.min(...hx)).toBeCloseTo(200 - 4 * w, 6);
    // The line stops w/2 short of the base, so a round cap reaches it.
    expect(last(ln.subpaths[0]).x).toBeCloseTo(200 - (4 * w - w / 2), 6);
    expect(ln.subpaths[0].anchors[0].x).toBe(0);
  });

  test('a start head points out of the start; scale 2 doubles it', () => {
    const parts = paintsOf(line(stroke(4, { startHead: { kind: 'triangle', scale: 2 } })));
    const head = parts[1];
    const hx = xs(head.subpaths[0]);
    expect(Math.min(...hx)).toBeCloseTo(0, 6); // the tip at the start
    expect(Math.max(...hx)).toBeCloseTo(32, 6); // 4 units × 2
    expect(parts[0].subpaths[0].anchors[0].x).toBeCloseTo(32 - 2, 6);
  });

  test('offset: + moves the head out past the end with a gap, − back over the line', () => {
    const w = 4;
    const out = paintsOf(line(stroke(w, { endHead: { kind: 'triangle', offset: 30 } })));
    const hx = xs(out[1].subpaths[0]);
    expect(Math.max(...hx)).toBeCloseTo(230, 6);
    expect(Math.min(...hx)).toBeCloseTo(214, 6);
    // The head no longer covers the line: it runs to its own end.
    expect(last(out[0].subpaths[0]).x).toBeCloseTo(200, 6);
    const back = paintsOf(line(stroke(w, { endHead: { kind: 'triangle', offset: -10 } })));
    expect(Math.max(...xs(back[1].subpaths[0]))).toBeCloseTo(190, 6);
    expect(last(back[0].subpaths[0]).x).toBeCloseTo(200 - (4 * w - w / 2) - 10, 6);
    // Bounds take the gap in.
    const b = vectorSpecBounds(line(stroke(w, { endHead: { kind: 'triangle', offset: 30 } })));
    expect(b!.x + b!.width).toBeGreaterThanOrEqual(230);
  });

  test('flip turns a triangle round: its point at the line, its base at the end', () => {
    const w = 4;
    const parts = paintsOf(line(stroke(w, { endHead: { kind: 'triangle', flip: true } })));
    const sub = parts[1].subpaths[0];
    const hx = xs(sub);
    expect(Math.max(...hx)).toBeCloseTo(200, 6);
    expect(Math.min(...hx)).toBeCloseTo(184, 6);
    // The point (the anchor on the axis) is now at the back, at 184.
    const onAxis = sub.anchors.filter((a) => Math.abs(a.y) < 1e-9);
    expect(onAxis.length).toBe(1);
    expect(onAxis[0].x).toBeCloseTo(184, 6);
    // Two anchors at the end, the base.
    expect(sub.anchors.filter((a) => Math.abs(a.x - 200) < 1e-9).length).toBe(2);
    // The line runs to the base less half its width.
    expect(last(parts[0].subpaths[0]).x).toBeCloseTo(200 - w / 2, 6);
    // A dot looks the same either way.
    const dot = paintsOf(line(stroke(w, { endHead: { kind: 'dot', flip: true } })));
    const plainDot = paintsOf(line(stroke(w, { endHead: { kind: 'dot' } })));
    expect(dot[1].subpaths).toEqual(plainDot[1].subpaths);
  });

  test('every kind makes a closed outline in front of its trim', () => {
    for (const kind of ARROW_HEAD_KINDS) {
      const { subpaths, trim } = headShape(kind, 4, 4);
      expect(subpaths.length).toBeGreaterThan(0);
      for (const s of subpaths) {
        expect(s.closed).toBe(true);
        for (const p of flattenSubpath(s)) expect(p.x).toBeLessThanOrEqual(1e-9); // never past the tip
      }
      expect(trim).toBeGreaterThanOrEqual(0);
      expect(trim).toBeLessThanOrEqual(4 * 4);
    }
  });

  test('a curved end: the cut point lies on the original curve', () => {
    const sub: Subpath = {
      closed: false,
      anchors: [
        { x: 0, y: 0, outX: 100, outY: 0, kind: 'smooth' },
        { x: 200, y: 100, inX: 0, inY: -100, kind: 'smooth' },
      ],
    };
    const cut = trimSubpath(sub, 30, 50)!;
    expect(cut.anchors.length).toBe(2);
    const P = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
    ] as const;
    const near = (q: { x: number; y: number }) => {
      let best = Infinity;
      for (let k = 0; k <= 2000; k++) {
        const c = cubicAt(P[0], P[1], P[2], P[3], k / 2000);
        best = Math.min(best, Math.hypot(c.x - q.x, c.y - q.y));
      }
      return best;
    };
    expect(near(cut.anchors[0])).toBeLessThan(0.2);
    expect(near(cut.anchors[1])).toBeLessThan(0.2);
    // The kept curve's middle is on the original too (exact split, not a chord).
    const [a, b] = cut.anchors;
    const mid = cubicAt(a, { x: a.x + (a.outX ?? 0), y: a.y + (a.outY ?? 0) }, { x: b.x + (b.inX ?? 0), y: b.y + (b.inY ?? 0) }, b, 0.5);
    expect(near(mid)).toBeLessThan(0.2);
    // Lengths: 30 off the start, 50 off the end (within sampling error).
    expect(Math.hypot(cut.anchors[0].x, cut.anchors[0].y)).toBeGreaterThan(28);
  });

  test('a multi-segment line keeps its middle anchors', () => {
    const sub: Subpath = {
      closed: false,
      anchors: [
        { x: 0, y: 0, kind: 'corner' },
        { x: 100, y: 0, kind: 'corner' },
        { x: 100, y: 100, kind: 'corner' },
      ],
    };
    const cut = trimSubpath(sub, 10, 120)!; // the end cut reaches into the first segment
    expect(cut.anchors.length).toBe(2);
    expect(cut.anchors[0].x).toBeCloseTo(10, 6);
    expect(cut.anchors[1].x).toBeCloseTo(80, 6);
    const kept = trimSubpath(sub, 10, 10)!;
    expect(kept.anchors.map((a) => [a.x, a.y])).toEqual([
      [10, 0],
      [100, 0],
      [100, 90],
    ]);
  });

  test('a line shorter than its heads draws the heads only', () => {
    const parts = paintsOf(line(stroke(4, { startHead: { kind: 'triangle' }, endHead: { kind: 'triangle' } }), 20));
    expect(parts.length).toBe(1);
    expect(isHeadPart(parts[0])).toBe(true);
    expect(parts[0].subpaths.length).toBe(2);
  });

  test('closed shapes keep their outline and fill untouched', () => {
    const sq: PathSpec = {
      subpaths: [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 50, y: 0, kind: 'corner' }, { x: 50, y: 50, kind: 'corner' }] }],
      stroke: stroke(2, { endHead: { kind: 'dot' } }),
      fill: { color: [1, 0, 0], opacity: 1 },
    };
    const parts = paintsOf(sq);
    expect(parts.some(isHeadPart)).toBe(false);
    expect(parts[0].fill).toEqual(sq.fill!);
    expect(parts[1].subpaths[0]).toEqual(sq.subpaths[0]);
  });

  test('bounds reach the head', () => {
    const b = vectorSpecBounds(line(stroke(4, { endHead: { kind: 'triangle', scale: 3 } })))!;
    // Head half-width 1.5 × 4 × 3 = 18 above and below the line.
    expect(b.y).toBeLessThanOrEqual(-18);
    expect(b.y + b.height).toBeGreaterThanOrEqual(18);
  });

  test('SVG export draws the cut line and the filled head', () => {
    const svg = pathElement(line(stroke(4, { endHead: { kind: 'triangle' } })));
    expect(svg.startsWith('<g>')).toBe(true);
    expect(svg).toContain('stroke="#0000ff"');
    expect(svg).toContain('fill="#0000ff"');
    expect(svg).toContain('fill-rule="nonzero"');
    expect(svg).not.toContain('200 0"'); // the line no longer reaches the tip as a stroke end
  });

  test('Outline Stroke and Expand Appearance keep the heads', () => {
    const spec = line(stroke(4, { endHead: { kind: 'arrow' } }));
    const out = outlineStrokeSpecs(spec);
    expect(out.failed).toBe(false);
    expect(out.specs.length).toBe(2);
    expect(out.specs.every((s) => s.fill && !s.stroke)).toBe(true);
    const ex = expandAppearance(spec);
    expect(ex.length).toBe(2);
    expect(ex[1].fill?.color).toEqual([0, 0, 1]);
  });

  test('heads on every stroke of an appearance stack', () => {
    const spec: PathSpec = {
      ...line(stroke(2)),
      appearance: [{ kind: 'stroke', stroke: stroke(8, { endHead: { kind: 'bar' } }) }, { kind: 'base' }],
    };
    const parts = paintsOf(spec);
    expect(parts.filter(isHeadPart).length).toBe(1);
    expect(parts.length).toBe(3);
  });

  test('paintsOf is cached per shape (no new objects per frame)', () => {
    const spec = line(stroke(4, { endHead: { kind: 'diamond' } }));
    expect(paintsOf(spec)).toBe(paintsOf(spec));
  });

  test('a translucent line and its head draw as one group (no darker overlap)', () => {
    const spec = line({ ...stroke(4, { endHead: { kind: 'dot' } }), opacity: 0.5 });
    const groups = paintGroups(paintsOf(spec));
    expect(groups.length).toBe(1);
    const g = groups[0];
    expect('group' in g && g.opacity).toBe(0.5);
    if ('group' in g) {
      expect(g.group[0].stroke?.opacity).toBe(1);
      expect(g.group[1].fill?.opacity).toBe(1);
    }
    // Opaque: no group needed.
    expect(paintGroups(paintsOf(line(stroke(4, { endHead: { kind: 'dot' } })))).every((x) => 'part' in x)).toBe(true);
    const svg = pathElement(spec);
    expect(svg).toContain('<g opacity="0.5">');
    expect(svg).not.toContain('stroke-opacity');
  });
});

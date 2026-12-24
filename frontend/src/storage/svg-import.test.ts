import { describe, expect, test } from 'bun:test';
import { cubicAt, segmentControls } from '../engine/stroke/bezier-path';
import {
  arcToCubics,
  gradientFromSvg,
  INITIAL_STYLE,
  parseColor,
  parsePathData,
  parseTransform,
  resolveStyle,
  rootMap,
  shapeToPathData,
  specsFromStyle,
  stopOf,
} from './svg-import';
import { gradientSampler } from '../engine/vector/gradient';

/**
 * SVG import, the pure parts (docs/pro-vector-roadmap.md, I/O). What these
 * pin: the path grammar (relative, implicit line-tos, packed numbers and arc
 * flags, S / T reflection), arcs that stay on their circle, transform order,
 * colours, inheritance with style="" winning, basic shapes, the viewBox map,
 * and an open filled + stroked path splitting into fill and stroke.
 */

const pts = (d: string) => parsePathData(d).map((s) => ({ closed: s.closed, a: s.anchors.map((p) => [p.x, p.y]) }));
const g = (attrs: Record<string, string>) => (n: string) => attrs[n] ?? null;

describe('parsePathData', () => {
  test('lines: absolute, relative, H / V, implicit line-tos after M, Z merges the end', () => {
    expect(pts('M10 10 L20 10 V20 H10 Z')).toEqual([{ closed: true, a: [[10, 10], [20, 10], [20, 20], [10, 20]] }]);
    expect(pts('m10 10 10 0 0 10z')).toEqual([{ closed: true, a: [[10, 10], [20, 10], [20, 20]] }]);
    expect(pts('M0 0L10 10 M50 50 L60 60')).toEqual([
      { closed: false, a: [[0, 0], [10, 10]] },
      { closed: false, a: [[50, 50], [60, 60]] },
    ]);
  });

  test('packed numbers: "M.5.5L-1-2"', () => {
    expect(pts('M.5.5L-1-2')).toEqual([{ closed: false, a: [[0.5, 0.5], [-1, -2]] }]);
  });

  test('cubic handles are anchor-relative; S reflects the last control', () => {
    const [s] = parsePathData('M0 0 C0 10 20 10 20 0 S40 -10 40 0');
    expect(s.anchors[0].outY).toBe(10);
    expect(s.anchors[1].inX).toBe(0);
    expect(s.anchors[1].inY).toBe(10);
    // S: first control = reflection of (20,10) about (20,0) = (20,-10).
    expect(s.anchors[1].outX).toBe(0);
    expect(s.anchors[1].outY).toBe(-10);
    expect(s.anchors[1].kind).toBe('smooth');
  });

  test('a quadratic becomes the exact cubic (controls at 2/3)', () => {
    const [s] = parsePathData('M0 0 Q30 30 60 0');
    expect(s.anchors[0].outX).toBeCloseTo(20, 9);
    expect(s.anchors[0].outY).toBeCloseTo(20, 9);
    expect(s.anchors[1].inX).toBeCloseTo(-20, 9);
  });

  test('an arc stays on its circle; packed flags "01100" read as 0, 1, 100', () => {
    // Flags are one character each, so "01100" is large 0, sweep 1, x 100.
    // Misread, the numbers would shift and the arc would end elsewhere.
    const subs = parsePathData('M100 0 a100 100 0 01100 0');
    const last = subs[0].anchors[subs[0].anchors.length - 1];
    expect(last.x).toBeCloseTo(200, 9);
    expect(last.y).toBeCloseTo(0, 9);
    const [s] = parsePathData('M0 -100 A100 100 0 0 1 100 0 A100 100 0 0 1 0 100');
    for (let i = 0; i + 1 < s.anchors.length; i++) {
      const [p0, p1, p2, p3] = segmentControls(s.anchors[i], s.anchors[i + 1]);
      for (let t = 0; t <= 1; t += 0.1) {
        const p = cubicAt(p0, p1, p2, p3, t);
        expect(Math.abs(Math.hypot(p.x, p.y) - 100)).toBeLessThan(0.03);
      }
    }
  });

  test('arcs: too-small radii scale up; zero radius is a line', () => {
    const c = arcToCubics({ x: 0, y: 0 }, 1, 1, 0, false, true, { x: 100, y: 0 });
    const end = c[c.length - 1][2];
    expect(end.x).toBeCloseTo(100, 9);
    expect(arcToCubics({ x: 0, y: 0 }, 0, 5, 0, false, true, { x: 10, y: 0 })).toEqual([[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }]]);
  });

  test('bad data keeps what was read', () => {
    expect(pts('M0 0 L10 10 L oops')).toEqual([{ closed: false, a: [[0, 0], [10, 10]] }]);
    expect(parsePathData('')).toEqual([]);
  });
});

describe('transforms, colours, styles', () => {
  test('a transform list applies right to left', () => {
    const m = parseTransform('translate(100,0) scale(2)');
    expect(m.a * 5 + m.e).toBe(110); // scale first, then translate
    const r = parseTransform('rotate(90 10 10)');
    expect(r.a * 20 + r.c * 10 + r.e).toBeCloseTo(10, 9);
    expect(r.b * 20 + r.d * 10 + r.f).toBeCloseTo(20, 9);
  });

  test('colours: hex, short hex, rgb(), rgb(%), names, none, gradients', () => {
    expect(parseColor('#ff8000')).toEqual([1, 128 / 255, 0]);
    expect(parseColor('#0f0')).toEqual([0, 1, 0]);
    expect(parseColor('rgb(255, 0, 0)')).toEqual([1, 0, 0]);
    expect(parseColor('rgb(100%,0%,50%)')).toEqual([1, 0, 0.5]);
    expect(parseColor('Navy')).toEqual([0, 0, 128 / 255]);
    expect(parseColor('none')).toBeNull();
    expect(parseColor('url(#grad)')).toBeUndefined();
  });

  test('inherited; style="" beats attributes; a gradient fill reads as black', () => {
    const parent = resolveStyle(g({ fill: 'red', 'stroke-width': '3' }), INITIAL_STYLE);
    const child = resolveStyle(g({ stroke: 'blue', style: 'fill: #00ff00; stroke-linecap: round' }), parent);
    expect(child.fill).toEqual([0, 1, 0]);
    expect(child.stroke).toEqual([0, 0, 1]);
    expect(child.strokeWidth).toBe(3);
    expect(child.cap).toBe('round');
    expect(resolveStyle(g({ fill: 'url(#a)' }), INITIAL_STYLE).fill).toEqual([0, 0, 0]);
    expect(resolveStyle(g({ display: 'none' }), INITIAL_STYLE).hidden).toBe(true);
    expect(resolveStyle(g({ 'stroke-dasharray': '5' }), INITIAL_STYLE).dash).toEqual([5, 5]);
  });
});

describe('shapes, viewBox, objects', () => {
  test('basic shapes as path data', () => {
    expect(shapeToPathData('rect', g({ x: '1', y: '2', width: '10', height: '5' }))).toBe('M1 2H11V7H1Z');
    expect(shapeToPathData('rect', g({ width: '10', height: '10', rx: '2' }))).toContain('A2 2');
    expect(shapeToPathData('polygon', g({ points: '0,0 10,0 5,8' }))).toBe('M0 0L10 0L5 8Z');
    expect(shapeToPathData('circle', g({ cx: '0', cy: '0', r: '0' }))).toBeNull();
  });

  test('the viewBox maps into width × height (meet, centred)', () => {
    const { map, width, height } = rootMap(g({ viewBox: '0 0 100 50', width: '400', height: '400' }));
    expect(width).toBe(400);
    expect(map.a).toBe(4); // min(400/100, 400/50)
    expect(map.f).toBe(100); // centred vertically: (400 − 200) / 2
    expect(rootMap(g({ viewBox: '10 10 100 100' })).map.e).toBe(-10);
  });

  test('an open path, filled and stroked, becomes a fill and a stroke', () => {
    const open = parsePathData('M0 0 L10 0 L10 10');
    const style = { ...INITIAL_STYLE, fill: [1, 0, 0] as [number, number, number], stroke: [0, 0, 0] as [number, number, number] };
    const out = specsFromStyle(open, style, 1);
    expect(out.length).toBe(2);
    expect(out[0].fill && out[0].subpaths[0].closed).toBe(true);
    expect(out[1].stroke && !out[1].subpaths[0].closed).toBe(true);
    expect(specsFromStyle(parsePathData('M0 0 L10 0 L10 10 Z'), style, 0.5)).toEqual([
      expect.objectContaining({ fill: { color: [1, 0, 0], opacity: 0.5 } }),
    ]);
    expect(specsFromStyle(open, { ...INITIAL_STYLE, fill: null }, 1)).toEqual([]);
  });
});

describe('gradients', () => {
  const at = (g: import('../engine/stroke/bezier-path').PathGradient, x: number, y: number) => gradientSampler(g)(x, y)[0];
  const stops = [
    { offset: 0, color: [0, 0, 0] as [number, number, number], opacity: 1 },
    { offset: 1, color: [1, 1, 1] as [number, number, number], opacity: 1 },
  ];
  const box = { x: 100, y: 50, width: 200, height: 100 };
  const view = { width: 1000, height: 1000 };

  test('a url() fill keeps its id, and the colour after it as the fallback', () => {
    const s = resolveStyle(g({ fill: "url('#sky') red" }), INITIAL_STYLE);
    expect(s.fillRef).toBe('sky');
    expect(s.fill).toEqual([1, 0, 0]);
    expect(resolveStyle(g({ fill: 'blue' }), s).fillRef).toBeUndefined();
  });

  test('linear, default bbox units: left to right across the shape', () => {
    const gr = gradientFromSvg('lineargradient', g({}), stops, box, view)!;
    expect(at(gr, 100, 70)).toBeCloseTo(0, 9);
    expect(at(gr, 200, 140)).toBeCloseTo(0.5, 9);
    expect(at(gr, 300, 60)).toBeCloseTo(1, 9);
  });

  test('linear in user space, with a gradientTransform', () => {
    const gr = gradientFromSvg('lineargradient', g({ gradientUnits: 'userSpaceOnUse', x1: '0', x2: '100', y1: '0', y2: '0', gradientTransform: 'translate(50 0)' }), stops, box, view)!;
    expect(at(gr, 100, 999)).toBeCloseTo(0.5, 9);
  });

  test('radial, bbox units: an ellipse filling the box', () => {
    const gr = gradientFromSvg('radialgradient', g({}), stops, box, view)!;
    expect(at(gr, 200, 100)).toBeCloseTo(0, 9);
    expect(at(gr, 300, 100)).toBeCloseTo(1, 9); // the box's right edge
    expect(at(gr, 200, 150)).toBeCloseTo(1, 9); // its bottom edge
  });

  test('stops: % offsets, style="", no stops = no gradient', () => {
    expect(stopOf(g({ offset: '40%', style: 'stop-color: #ff0000; stop-opacity: .5' }))).toEqual({ offset: 0.4, color: [1, 0, 0], opacity: 0.5 });
    expect(gradientFromSvg('lineargradient', g({}), [], box, view)).toBeNull();
  });
});

describe('gradient focal point and spread', () => {
  const stops = [
    { offset: 0, color: [0, 0, 0] as [number, number, number], opacity: 1 },
    { offset: 1, color: [1, 1, 1] as [number, number, number], opacity: 1 },
  ];
  test('fx / fy become a focal point in gradient space; spreadMethod is kept', () => {
    const gr = gradientFromSvg('radialgradient', g({ gradientUnits: 'userSpaceOnUse', cx: '50', cy: '50', r: '50', fx: '75', fy: '50', spreadMethod: 'reflect' }), stops, { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 })!;
    expect(gr.focal).toEqual({ x: 0.5, y: 0 });
    expect(gr.spread).toBe('reflect');
    expect(gradientSampler(gr)(75, 50)[0]).toBeCloseTo(0, 6); // black at the focal point
    expect(gradientFromSvg('radialgradient', g({}), stops, { x: 0, y: 0, width: 10, height: 10 }, { width: 10, height: 10 })!.focal).toBeUndefined();
  });
});

describe('fill-rule', () => {
  const sq = parsePathData('M0 0 L10 0 L10 10 L0 10 Z');
  test("SVG's default is non-zero, and that is kept", () => {
    const st = resolveStyle(g({ fill: '#000' }), INITIAL_STYLE);
    expect(specsFromStyle(sq, st, 1)[0].fillRule).toBe('nonzero');
  });
  test('an explicit even-odd is our default: nothing written; it inherits', () => {
    const parent = resolveStyle(g({ 'fill-rule': 'evenodd' }), INITIAL_STYLE);
    const child = resolveStyle(g({ fill: '#f00' }), parent);
    expect(specsFromStyle(sq, child, 1)[0].fillRule).toBeUndefined();
  });
});

describe('markers (v0.255.0)', () => {
  test('marker-start / marker-end ids inherit; the shorthand sets both; none clears', () => {
    const parent = resolveStyle(g({ marker: 'url(#m1)' }), INITIAL_STYLE);
    expect([parent.markerStart, parent.markerEnd]).toEqual(['m1', 'm1']);
    const child = resolveStyle(g({ style: 'marker-start: none; marker-end: url("#m2")' }), parent);
    expect(child.markerStart).toBeUndefined();
    expect(child.markerEnd).toBe('m2');
    const plain = resolveStyle(g({}), child);
    expect(plain.markerEnd).toBe('m2');
  });
});

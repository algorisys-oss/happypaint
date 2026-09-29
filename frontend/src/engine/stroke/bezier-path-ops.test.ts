import { describe, expect, test } from 'bun:test';
import {
  affinePathSpec,
  flattenSubpath,
  pathAreaContours,
  pathSpecsBounds,
  simulatedPressure,
  type PathSpec,
} from './bezier-path';

/**
 * Path operations for the Pen tool (artist feedback round 21: Photoshop's
 * Make Selection / Fill / Stroke / Free Transform Path). Pure geometry.
 *
 * Run with `bun run test` (from `frontend/`).
 */
const curve: PathSpec = {
  subpaths: [
    {
      closed: false,
      anchors: [
        { x: 0, y: 0, outX: 30, outY: 0, kind: 'corner' },
        { x: 100, y: 50, inX: -20, inY: -10, outX: 20, outY: 10, kind: 'smooth' },
        { x: 200, y: 0, kind: 'corner' },
      ],
    },
  ],
  stroke: { brushId: 'ink', size: 10, color: [1, 0, 0], opacity: 1 },
};

describe('affinePathSpec', () => {
  test('a pure translation moves anchors, not handles', () => {
    const t = affinePathSpec(curve, { a: 1, b: 0, c: 0, d: 1, e: 5, f: -7 });
    const a = t.subpaths[0].anchors[1];
    expect([a.x, a.y, a.inX, a.inY, a.outX, a.outY]).toEqual([105, 43, -20, -10, 20, 10]);
    expect(t.stroke!.size).toBe(10);
  });

  test('control points map exactly (rotation + non-uniform scale + mirror), so the curve does too', () => {
    const r = 0.7;
    const m = { a: -2 * Math.cos(r), b: -2 * Math.sin(r), c: -0.5 * Math.sin(r), d: 0.5 * Math.cos(r), e: 40, f: 12 };
    const map = (x: number, y: number) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
    const t = affinePathSpec(curve, m);
    curve.subpaths[0].anchors.forEach((a, i) => {
      const b = t.subpaths[0].anchors[i];
      const p = map(a.x, a.y);
      expect(b.x).toBeCloseTo(p.x, 9);
      expect(b.y).toBeCloseTo(p.y, 9);
      if (a.outX !== undefined) {
        const h = map(a.x + a.outX, a.y + (a.outY ?? 0));
        expect(b.x + b.outX!).toBeCloseTo(h.x, 9);
        expect(b.y + b.outY!).toBeCloseTo(h.y, 9);
      }
      if (a.inX !== undefined) {
        const h = map(a.x + a.inX, a.y + (a.inY ?? 0));
        expect(b.x + b.inX!).toBeCloseTo(h.x, 9);
        expect(b.y + b.inY!).toBeCloseTo(h.y, 9);
      }
      expect(b.kind).toBe(a.kind);
    });
    expect(t.stroke!.size).toBeCloseTo(10, 9); // |det| = 2 × 0.5 = 1
    const half = affinePathSpec(curve, { a: 0.5, b: 0, c: 0, d: 0.5, e: 0, f: 0 });
    expect(half.stroke!.size).toBeCloseTo(5, 9);
  });

  test('does not share arrays with the source', () => {
    const t = affinePathSpec(curve, { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    t.subpaths[0].anchors[0].x = 999;
    t.stroke!.color[0] = 0;
    expect(curve.subpaths[0].anchors[0].x).toBe(0);
    expect(curve.stroke!.color[0]).toBe(1);
  });
});

describe('pathSpecsBounds', () => {
  test('pads by half the stroke', () => {
    const b = pathSpecsBounds([curve])!;
    expect(b.x).toBeCloseTo(-5, 6);
    expect(b.x + b.width).toBeCloseTo(205, 6);
    expect(b.y).toBeCloseTo(-5, 6);
  });
  test('empty → null', () => {
    expect(pathSpecsBounds([])).toBeNull();
  });
});

describe('pathAreaContours', () => {
  test('an open path is closed back to its start for area operations', () => {
    const c = pathAreaContours([curve]);
    expect(c.length).toBe(1);
    const last = c[0][c[0].length - 1];
    expect([last.x, last.y]).toEqual([0, 0]);
  });
  test('a lone anchor encloses nothing', () => {
    const dot: PathSpec = { subpaths: [{ closed: false, anchors: [{ x: 5, y: 5, kind: 'corner' }] }] };
    expect(pathAreaContours([dot])).toEqual([]);
  });
});

describe('simulatedPressure', () => {
  const line = Array.from({ length: 101 }, (_, i) => ({ x: i * 10, y: 0 }));
  test('tapers at both ends and is full in the middle', () => {
    const p = simulatedPressure(line);
    expect(p[0]).toBeCloseTo(0.05, 6);
    expect(p[100]).toBeCloseTo(0.05, 6);
    expect(p[50]).toBe(1);
    expect(p[10]).toBeLessThan(p[20]);
  });
  test('the taper is capped on long paths', () => {
    const long = Array.from({ length: 1001 }, (_, i) => ({ x: i * 10, y: 0 }));
    const p = simulatedPressure(long);
    expect(p[40]).toBe(1); // 400 px in: already full
  });
  test('symmetric', () => {
    const p = simulatedPressure(line);
    for (let i = 0; i <= 100; i++) expect(p[i]).toBeCloseTo(p[100 - i], 9);
  });
});

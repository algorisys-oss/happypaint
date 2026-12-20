import { describe, expect, test } from 'bun:test';
import { flattenSubpath, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { blobLike, blobMerge, blobShape, pressureMul, pressureWidths } from './blob-brush';
import { area, specArea } from './pathfinder';
import { fitFreehand } from './pencil';

const line = (x0: number, y0: number, x1: number, y1: number, n = 40): Pt[] =>
  Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y: y0 + ((y1 - y0) * i) / (n - 1) }));
const RED: [number, number, number] = [0.9, 0.1, 0.1];
const BLUE: [number, number, number] = [0.1, 0.2, 0.9];
const blob = (pts: Pt[], color = RED, size = 20): PathSpec => {
  const sp = fitFreehand(pts, 1)!;
  return blobShape(sp, { size, color, opacity: 1 })!;
};
// Measured on the drawn outline (a round cap's tip is between anchors).
const boxOf = (s: PathSpec) => {
  const pts = s.subpaths.flatMap((p) => flattenSubpath(p, 0.5));
  const xs = pts.map((a) => a.x);
  const ys = pts.map((a) => a.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

describe('pressure → width', () => {
  test('0.5 is the stroke weight; clamped to 0.1..2', () => {
    expect(pressureMul(0.5)).toBe(1);
    expect(pressureMul(0)).toBe(0.1);
    expect(pressureMul(1)).toBe(2);
  });
  test('flat pressure (a mouse) gives no profile', () => {
    const pts = line(0, 0, 200, 0);
    const sp = fitFreehand(pts, 1)!;
    expect(pressureWidths(pts, pts.map(() => 0.5), sp)).toBeUndefined();
    expect(pressureWidths(pts, pts.map((_, i) => 0.5 + (i % 2) * 0.02), sp)).toBeUndefined();
  });
  test('a pen pressing harder along the line widens it along the fitted path', () => {
    const pts = line(0, 0, 300, 0, 60);
    const sp = fitFreehand(pts, 1)!;
    const ws = pressureWidths(pts, pts.map((_, i) => 0.1 + (0.8 * i) / 59), sp)!;
    expect(ws.length).toBeGreaterThanOrEqual(3);
    expect(ws[0].t).toBe(0);
    expect(ws[ws.length - 1].t).toBe(1);
    expect(ws[0].w).toBeLessThan(0.5);
    expect(ws[ws.length - 1].w).toBeGreaterThan(1.5);
    for (let i = 1; i < ws.length; i++) expect(ws[i].w).toBeGreaterThanOrEqual(ws[i - 1].w - 1e-9);
  });
  test('a closed path rotated to start at a corner still lines up', () => {
    // A square drawn from the middle of its top side: the fit starts at a corner.
    const pts = [...line(50, 0, 100, 0, 20), ...line(100, 0, 100, 100, 40).slice(1), ...line(100, 100, 0, 100, 40).slice(1), ...line(0, 100, 0, 0, 40).slice(1), ...line(0, 0, 50, 0, 20).slice(1)];
    const press = pts.map((p) => (p.y > 99 ? 0.9 : 0.3)); // hard along the bottom side only
    const sp = fitFreehand(pts, 1, { closeDist: 5 })!;
    expect(sp.closed).toBe(true);
    const ws = pressureWidths(pts, press, sp)!;
    const spec: PathSpec = { subpaths: [sp] };
    // The widest points sit on the bottom side of the FITTED path.
    const { pointAlong } = require('./stroke-width') as typeof import('./stroke-width');
    const wide = ws.filter((w) => w.w > 1.5);
    expect(wide.length).toBeGreaterThan(0);
    for (const w of wide) expect(pointAlong(spec, 0, w.t)!.point.y).toBeGreaterThan(90);
  });
});

describe('blob shape', () => {
  test('a stroke becomes a filled outline as wide as the brush, no stroke', () => {
    const s = blob(line(0, 0, 200, 0), RED, 20);
    expect(s.stroke).toBeUndefined();
    expect(s.fill?.color).toEqual(RED);
    const b = boxOf(s);
    expect(b.y1 - b.y0).toBeGreaterThan(18);
    expect(b.y1 - b.y0).toBeLessThan(22);
    expect(b.x0).toBeLessThan(-8); // round caps
    // Area of a 200 × 20 capsule.
    expect(Math.abs(area(specArea(s)) - (200 * 20 + Math.PI * 100))).toBeLessThan(80);
  });
  test('pressure makes a tapering blob', () => {
    const pts = line(0, 0, 300, 0, 60);
    const sp = fitFreehand(pts, 1)!;
    const ws = pressureWidths(pts, pts.map((_, i) => 0.1 + (0.8 * i) / 59), sp);
    const s = blobShape(sp, { size: 20, color: RED, opacity: 1 }, ws)!;
    const ys = (x: number) => s.subpaths[0].anchors.filter((a) => Math.abs(a.x - x) < 30).map((a) => Math.abs(a.y));
    expect(Math.max(...ys(280))).toBeGreaterThan(Math.max(0, ...ys(20)) * 2);
  });
});

describe('blob merge', () => {
  test('a blob over a blob of the same colour merges into one shape', () => {
    const a = { ...blob(line(0, 0, 200, 0)), id: 'a' };
    const b = blob(line(100, -50, 100, 50));
    const r = blobMerge([a], undefined, b)!;
    expect(r.indices).toEqual([0]);
    expect(r.spec.id).toBe('a');
    expect(r.spec.subpaths.length).toBe(1);
    const sum = area(specArea(a)) + area(specArea(b));
    const got = area(specArea(r.spec));
    expect(got).toBeLessThan(sum - 300); // the overlap counted once
    expect(got).toBeGreaterThan(area(specArea(a)));
  });
  test('another colour, a stroke, or no overlap: no merge', () => {
    const b = blob(line(100, -50, 100, 50));
    expect(blobMerge([blob(line(0, 0, 200, 0), BLUE)], undefined, b)).toBeNull();
    expect(blobMerge([{ ...blob(line(0, 0, 200, 0)), stroke: { kind: 'plain', brushId: 'plain', size: 2, color: RED, opacity: 1 } }], undefined, b)).toBeNull();
    expect(blobMerge([blob(line(0, 300, 200, 300))], undefined, b)).toBeNull();
  });
  test('a different shape on top of the stroke stops the merge below it', () => {
    const under = blob(line(0, 0, 200, 0));
    const cover = blob(line(80, -30, 120, 30), BLUE, 40);
    expect(blobMerge([under, cover], undefined, blob(line(100, -50, 100, 50)))).toBeNull();
  });
  test('a shape is not lifted over another it overlaps', () => {
    // red1 (0) under blue (1) where they cross at x≈300; the new blob meets red1 only at x≈50.
    const red1 = blob(line(0, 0, 400, 0));
    const blue = blob(line(300, -60, 300, 60), BLUE);
    expect(blobMerge([red1, blue], undefined, blob(line(50, -50, 50, 50)))).toBeNull();
  });
  test('merges with several, including through gaps of unrelated shapes', () => {
    const r1 = blob(line(0, 0, 100, 0));
    const far = blob(line(0, 500, 100, 500), BLUE); // does not touch anything
    const r2 = blob(line(0, 60, 100, 60));
    const r = blobMerge([r1, far, r2], undefined, blob(line(50, -30, 50, 90)))!;
    expect(r.indices).toEqual([0, 2]);
    expect(r.spec.subpaths.length).toBe(1);
  });
  test('shapes in a group are left alone', () => {
    const a = { ...blob(line(0, 0, 200, 0)), id: 'a' };
    const tree = [{ kind: 'group' as const, group: { id: 'g', name: 'G' } as never, children: [{ kind: 'shape' as const, id: 'a' }] }];
    expect(blobMerge([a], tree, blob(line(100, -50, 100, 50)))).toBeNull();
  });
  test('blobLike: flat fill, same colour within a byte, no stroke, gradient or effects', () => {
    const s = blob(line(0, 0, 100, 0));
    expect(blobLike(s, [0.9 + 0.001, 0.1, 0.1], 1)).toBe(true);
    expect(blobLike(s, RED, 0.5)).toBe(false);
    expect(blobLike({ ...s, hidden: true }, RED, 1)).toBe(false);
    expect(blobLike({ ...s, effects: [{} as never] }, RED, 1)).toBe(false);
  });
});

void (null as unknown as Subpath);

/** v0.253.0: Brush-kind strokes keep the pen pressure itself. */
describe('brush pressure', () => {
  const { brushPressure, cleanPressure, pressureAt, pressureProfile } = require('./blob-brush') as typeof import('./blob-brush');
  test('a profile from a pen; none from a mouse', () => {
    const pts = line(0, 0, 300, 0, 60);
    const sp = fitFreehand(pts, 1)!;
    expect(pressureProfile(pts, pts.map(() => 0.5), sp)).toBeUndefined();
    const prof = pressureProfile(pts, pts.map((_, i) => 0.1 + (0.8 * i) / 59), sp)!;
    expect(prof[0].t).toBe(0);
    expect(prof[prof.length - 1].t).toBe(1);
    expect(prof[0].p).toBeLessThan(0.25);
    expect(prof[prof.length - 1].p).toBeGreaterThan(0.75);
  });
  test('pressureAt: linear between points, held past the ends; full pressure with none', () => {
    const ps = [{ t: 0.2, p: 0.2 }, { t: 0.6, p: 1 }];
    expect(pressureAt(ps, 0)).toBe(0.2);
    expect(pressureAt(ps, 0.4)).toBeCloseTo(0.6);
    expect(pressureAt(ps, 1)).toBe(1);
    expect(pressureAt([], 0.5)).toBe(1);
  });
  test('cleanPressure: drops junk, clamps and sorts; nothing usable → undefined', () => {
    expect(cleanPressure(undefined)).toBeUndefined();
    expect(cleanPressure('x')).toBeUndefined();
    expect(cleanPressure([{ t: NaN, p: 1 }, null])).toBeUndefined();
    expect(cleanPressure([{ t: 0.9, p: 3 }, { t: -1, p: 0.4 }, { t: 0.5, p: 'a' }])).toEqual([{ t: 0, p: 0.4 }, { t: 0.9, p: 1 }]);
    expect(cleanPressure(Array.from({ length: 100 }, (_, i) => ({ t: i / 99, p: 0.5 })))!.length).toBe(64);
  });
  test('brushPressure keeps a floor so the lightest touch still marks', () => {
    expect(brushPressure([{ t: 0, p: 0 }, { t: 1, p: 0.8 }])).toEqual([{ t: 0, p: 0.05 }, { t: 1, p: 0.8 }]);
  });
});

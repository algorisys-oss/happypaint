import { describe, expect, test } from 'bun:test';
import { extraShapePaths, clampGridDiv, clampSpiralDecay, clampSpiralSegments, isExtraKind } from './shape-extra';
import { KAPPA } from './shape-paths';

const o = { constrain: false, fromCenter: false };

describe('Arc (v0.259.1)', () => {
  test('one open cubic from the press to the cursor, quarter-ellipse handles', () => {
    const [sp] = extraShapePaths('arc', { x: 0, y: 0 }, { x: 100, y: 50 }, o)!;
    expect(sp.closed).toBe(false);
    expect(sp.anchors.map((a) => [a.x, a.y])).toEqual([[0, 0], [100, 50]]);
    expect(sp.anchors[0].outX).toBeCloseTo(KAPPA * 100);
    expect(sp.anchors[0].outY).toBe(0);
    expect(sp.anchors[1].inX).toBe(0);
    expect(sp.anchors[1].inY).toBeCloseTo(-KAPPA * 50);
  });
  test('Shift makes a quarter circle in the drag direction', () => {
    const [sp] = extraShapePaths('arc', { x: 0, y: 0 }, { x: -100, y: 30 }, { ...o, constrain: true })!;
    expect([sp.anchors[1].x, sp.anchors[1].y]).toEqual([-100, 100]);
  });
  test('a tap or a flat drag makes nothing', () => {
    expect(extraShapePaths('arc', { x: 0, y: 0 }, { x: 1, y: 0 }, o)).toBeNull();
    expect(extraShapePaths('arc', { x: 0, y: 0 }, { x: 100, y: 0 }, o)).toBeNull();
  });
});

describe('Spiral (v0.259.1)', () => {
  test('starts under the cursor and winds in by the decay each quarter', () => {
    const [sp] = extraShapePaths('spiral', { x: 0, y: 0 }, { x: 100, y: 0 }, { ...o, spiralSegments: 4, spiralDecay: 0.5 })!;
    expect(sp.closed).toBe(false);
    expect(sp.anchors.length).toBe(5);
    const r = sp.anchors.map((a) => Math.hypot(a.x, a.y));
    [100, 50, 25, 12.5, 6.25].forEach((v, i) => expect(r[i]).toBeCloseTo(v));
    // Clockwise on screen (y down): the second anchor is straight below.
    expect(sp.anchors[1].x).toBeCloseTo(0);
    expect(sp.anchors[1].y).toBeCloseTo(50);
    expect(sp.anchors[0].inX).toBeUndefined();
    expect(sp.anchors[4].outX).toBeUndefined();
  });
  test('Shift turns it in 45° steps', () => {
    const [sp] = extraShapePaths('spiral', { x: 0, y: 0 }, { x: 100, y: 10 }, { ...o, constrain: true })!;
    expect(sp.anchors[0].y).toBeCloseTo(0);
  });
});

describe('Rectangular grid (v0.259.1)', () => {
  test('a frame plus the inner lines, one object', () => {
    const sps = extraShapePaths('grid', { x: 0, y: 0 }, { x: 100, y: 60 }, { ...o, gridCols: 4, gridRows: 3 })!;
    expect(sps.length).toBe(1 + 3 + 2);
    expect(sps[0].closed).toBe(true);
    expect(sps.slice(1).every((s) => !s.closed && s.anchors.length === 2)).toBe(true);
    expect(sps[1].anchors[0].x).toBe(25);
    expect(sps[4].anchors[0].y).toBe(20);
  });
  test('Alt draws it from the centre', () => {
    const sps = extraShapePaths('grid', { x: 50, y: 50 }, { x: 100, y: 80 }, { ...o, fromCenter: true, gridCols: 1, gridRows: 1 })!;
    expect(sps.length).toBe(1);
    expect(sps[0].anchors.map((a) => [a.x, a.y])).toEqual([[0, 20], [100, 20], [100, 80], [0, 80]]);
  });
});

describe('limits', () => {
  test('junk falls back to the defaults, values clamp', () => {
    expect(clampSpiralSegments(NaN)).toBe(10);
    expect(clampSpiralSegments(999)).toBe(40);
    expect(clampSpiralDecay(2)).toBe(0.95);
    expect(clampGridDiv(0)).toBe(1);
    expect(isExtraKind('grid') && !isExtraKind('rect')).toBe(true);
  });
});

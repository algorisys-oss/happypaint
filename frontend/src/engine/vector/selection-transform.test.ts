import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { applyMap, geometryBox, handleAt, rotateMap, scaleMap, sideShearMap } from './selection-transform';

/**
 * Select Shape's handles. What these pin: the box is the geometry (not the
 * stroke); a corner drag keeps the opposite corner still and puts the dragged
 * one under the pointer; edges scale one way; Alt scales from the centre;
 * Shift keeps the aspect; a side never collapses to 0; rotation turns about
 * the centre and snaps to 15°.
 */

const box = { x: 100, y: 100, width: 200, height: 100 };
const near = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

describe('geometryBox / handleAt', () => {
  test('the box is the geometry, not the stroke', () => {
    const spec: PathSpec = {
      subpaths: [{ closed: true, anchors: [{ x: 10, y: 20, kind: 'corner' }, { x: 50, y: 20, kind: 'corner' }, { x: 50, y: 60, kind: 'corner' }] }],
      stroke: { kind: 'plain', brushId: 'b', size: 30, color: [0, 0, 0], opacity: 1 },
    };
    expect(geometryBox([spec])).toEqual({ x: 10, y: 20, width: 40, height: 40 });
    expect(geometryBox([])).toBeNull();
  });

  test('finds the knob, the corners and the edges within tolerance', () => {
    expect(handleAt(box, { x: 200, y: 76 }, 5, 24)).toBe('rot');
    expect(handleAt(box, { x: 302, y: 199 }, 5, 24)).toBe('se');
    expect(handleAt(box, { x: 100, y: 150 }, 5, 24)).toBe('w');
    expect(handleAt(box, { x: 200, y: 150 }, 5, 24)).toBeNull();
  });
});

describe('scaleMap', () => {
  test('a corner: the opposite corner stays, the dragged one follows', () => {
    const m = scaleMap(box, 'se', { x: 500, y: 300 });
    near(applyMap(m, { x: 100, y: 100 }), 100, 100);
    near(applyMap(m, { x: 300, y: 200 }), 500, 300);
  });

  test('an edge scales one way only', () => {
    const m = scaleMap(box, 'e', { x: 400, y: 999 });
    near(applyMap(m, { x: 300, y: 200 }), 400, 200);
    expect(m.d).toBe(1);
  });

  test('Alt: from the centre; Shift: the larger factor both ways', () => {
    const c = scaleMap(box, 'e', { x: 400, y: 150 }, { fromCenter: true });
    near(applyMap(c, { x: 200, y: 150 }), 200, 150); // the centre stays
    near(applyMap(c, { x: 100, y: 150 }), 0, 150); // the far side moves out too
    const k = scaleMap(box, 'se', { x: 500, y: 220 }, { keepAspect: true });
    expect(k.a).toBeCloseTo(2, 9);
    expect(k.d).toBeCloseTo(2, 9);
  });

  test('a side never collapses to zero; dragging past the fixed side mirrors', () => {
    const z = scaleMap(box, 'e', { x: 100, y: 150 });
    expect(Math.abs(z.a)).toBeGreaterThan(0);
    const flip = scaleMap(box, 'e', { x: 0, y: 150 });
    expect(flip.a).toBeCloseTo(-0.5, 9);
  });
});

describe('rotateMap', () => {
  test('turns about the centre by the swept angle; Shift snaps to 15°', () => {
    const { map, angle } = rotateMap(box, { x: 300, y: 150 }, { x: 200, y: 250 });
    expect(angle).toBeCloseTo(Math.PI / 2, 9);
    near(applyMap(map, { x: 200, y: 150 }), 200, 150);
    near(applyMap(map, { x: 300, y: 150 }), 200, 250);
    const snapped = rotateMap(box, { x: 300, y: 150 }, { x: 300, y: 168 }, true);
    expect(snapped.angle).toBeCloseTo(Math.PI / 12, 9); // ~10.2° → 15°
    expect(rotateMap(box, { x: 300, y: 150 }, { x: 300, y: 160 }, true).angle).toBeCloseTo(0, 9); // ~5.7° → 0°
  });
});

describe('sideShearMap (Free Transform, v0.259.1)', () => {
  const box = { x: 100, y: 100, width: 200, height: 100 };
  const at = (m: { a: number; b: number; c: number; d: number; e: number; f: number }, x: number, y: number) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });

  test('dragging the east handle down shears: the west side stays, the east side moves with the pointer', () => {
    const m = sideShearMap(box, 'e', { x: 300, y: 190 });
    expect(at(m, 100, 100)).toEqual({ x: 100, y: 100 });
    expect(at(m, 100, 200)).toEqual({ x: 100, y: 200 });
    const ne = at(m, 300, 100);
    expect(ne.x).toBeCloseTo(300);
    expect(ne.y).toBeCloseTo(140);
  });

  test('across the side it stretches; both at once; Shift keeps the larger', () => {
    const m = sideShearMap(box, 'e', { x: 400, y: 160 });
    const ne = at(m, 300, 100);
    expect(ne.x).toBeCloseTo(400);
    expect(ne.y).toBeCloseTo(110);
    const shearOnly = sideShearMap(box, 'e', { x: 310, y: 250 }, { constrain: true });
    expect(at(shearOnly, 300, 100).x).toBeCloseTo(300);
    const scaleOnly = sideShearMap(box, 'e', { x: 500, y: 160 }, { constrain: true });
    expect(at(scaleOnly, 300, 100).y).toBeCloseTo(100);
  });

  test('the north handle shears sideways about the south side; Alt about the centre', () => {
    const m = sideShearMap(box, 'n', { x: 250, y: 100 });
    expect(at(m, 100, 200)).toEqual({ x: 100, y: 200 });
    expect(at(m, 100, 100).x).toBeCloseTo(150);
    const c = sideShearMap(box, 'w', { x: 100, y: 130 }, { fromCenter: true });
    // About the centre line x = 200: the west side follows the pointer up 20, the east side goes down 20.
    expect(at(c, 100, 150).y).toBeCloseTo(130);
    expect(at(c, 300, 150).y).toBeCloseTo(170);
  });
});

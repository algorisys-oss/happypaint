import { describe, expect, test } from 'bun:test';
import { readShapeFields, shapeFieldMap } from './shape-fields';
import { applyMap } from './selection-transform';

const box = { x: 100, y: 50, width: 200, height: 100 };
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('shape fields', () => {
  test('X / Y read the reference point', () => {
    expect(readShapeFields(box, { fx: 0, fy: 0 })).toEqual({ x: 100, y: 50, w: 200, h: 100 });
    expect(readShapeFields(box, { fx: 0.5, fy: 1 })).toEqual({ x: 200, y: 150, w: 200, h: 100 });
  });

  test('typing X moves the reference point there', () => {
    const m = shapeFieldMap(box, { fx: 1, fy: 0 }, 'x', 400, false)!;
    close(applyMap(m, { x: 300, y: 50 }), { x: 400, y: 50 });
    close(applyMap(m, { x: 100, y: 80 }), { x: 200, y: 80 });
  });

  test('typing W scales about the reference point, which stays', () => {
    const m = shapeFieldMap(box, { fx: 1, fy: 0.5 }, 'w', 100, false)!;
    close(applyMap(m, { x: 300, y: 100 }), { x: 300, y: 100 }); // the ref point
    close(applyMap(m, { x: 100, y: 50 }), { x: 200, y: 50 }); // half as wide, same height
  });

  test('uniform: W scales H by the same factor', () => {
    const m = shapeFieldMap(box, { fx: 0, fy: 0 }, 'w', 400, true)!;
    close(applyMap(m, { x: 300, y: 150 }), { x: 500, y: 250 });
  });

  test('angle turns clockwise about the reference point', () => {
    const m = shapeFieldMap(box, { fx: 0, fy: 0 }, 'angle', 90, false)!;
    close(applyMap(m, { x: 100, y: 50 }), { x: 100, y: 50 });
    // y-down canvas: a point to the right ends up below.
    close(applyMap(m, { x: 300, y: 50 }), { x: 100, y: 250 });
  });

  test('no change gives null; so does W on a zero-width line', () => {
    expect(shapeFieldMap(box, { fx: 0, fy: 0 }, 'x', 100, false)).toBeNull();
    expect(shapeFieldMap(box, { fx: 0, fy: 0 }, 'w', 200, false)).toBeNull();
    expect(shapeFieldMap(box, { fx: 0, fy: 0 }, 'angle', 0, false)).toBeNull();
    expect(shapeFieldMap({ x: 0, y: 0, width: 0, height: 50 }, { fx: 0, fy: 0 }, 'w', 30, false)).toBeNull();
    expect(shapeFieldMap(box, { fx: 0, fy: 0 }, 'x', Number.NaN, false)).toBeNull();
  });
});

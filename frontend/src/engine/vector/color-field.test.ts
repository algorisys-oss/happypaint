import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { affinePathSpec } from '../stroke/bezier-path';
import {
  addFreeformPoint, defaultFreeform, defaultMesh, fieldImage, fieldPointAt, fieldPointsDoc, freeformSampler, hasField,
  meshAt, meshIndex, moveFieldPoint, removeFreeformPoint, resizeMesh, sanitizeColorField, withFieldPoint,
} from './color-field';

const box = { x: 100, y: 50, width: 200, height: 100 };
const red: [number, number, number] = [1, 0, 0];
const blue: [number, number, number] = [0, 0, 1];
const square = (field: NonNullable<PathSpec['fill']>['field']): PathSpec => ({
  subpaths: [{ closed: true, anchors: [{ x: 100, y: 50, kind: 'corner' }, { x: 300, y: 50, kind: 'corner' }, { x: 300, y: 150, kind: 'corner' }, { x: 100, y: 150, kind: 'corner' }] }],
  fill: { color: red, opacity: 1, field },
});
const near = (a: number[], b: number[], tol = 1e-6) => a.every((v, k) => Math.abs(v - b[k]) <= tol);

describe('freeform gradient', () => {
  const two = { kind: 'freeform' as const, transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, points: [{ x: 0, y: 0, color: red }, { x: 100, y: 0, color: blue }] };

  test('a pixel on a point is that point\'s colour; halfway between two is their average', () => {
    const at = freeformSampler(two);
    expect(near(at(0, 0), [1, 0, 0, 1])).toBe(true);
    expect(near(at(100, 0), [0, 0, 1, 1])).toBe(true);
    expect(near(at(50, 0), [0.5, 0, 0.5, 1])).toBe(true);
    // Nearer red is redder, and far away both still mix.
    expect(at(25, 0)[0]).toBeGreaterThan(0.85);
    const far = at(50, 10000);
    expect(far[0]).toBeGreaterThan(0.45);
    expect(far[2]).toBeGreaterThan(0.45);
  });

  test('spread widens a point\'s reach', () => {
    const wide = { ...two, points: [{ ...two.points[0], spread: 2 }, two.points[1]] };
    expect(freeformSampler(wide)(50, 0)[0]).toBeCloseTo(0.8, 6); // weights 4 : 1
  });

  test('the default has four points over the box, from and to among them', () => {
    const f = defaultFreeform(box, red, blue);
    expect(f.points.length).toBe(4);
    const doc = fieldPointsDoc(f);
    expect(doc.every((p) => p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height)).toBe(true);
    expect(f.points[0].color).toEqual(red);
    expect(f.points[1].color).toEqual(blue);
  });

  test('a transform of the shape carries the points', () => {
    const spec = square(defaultFreeform(box, red, blue));
    const before = fieldPointsDoc(spec.fill!.field!);
    const moved = affinePathSpec(spec, { a: 2, b: 0, c: 0, d: 2, e: 10, f: -5 });
    const after = fieldPointsDoc(moved.fill!.field!);
    after.forEach((p, k) => {
      expect(p.x).toBeCloseTo(before[k].x * 2 + 10, 6);
      expect(p.y).toBeCloseTo(before[k].y * 2 - 5, 6);
    });
    // The original is untouched.
    expect(fieldPointsDoc(spec.fill!.field!)).toEqual(before);
  });

  test('add, move, recolour and remove points', () => {
    const spec = square(defaultFreeform(box, red, blue));
    const here = freeformSampler(spec.fill!.field!)(200, 100);
    const added = addFreeformPoint(spec, { x: 200, y: 100 });
    expect(added.index).toBe(4);
    // A new point takes the colour already there, so nothing changes yet.
    expect(near(freeformSampler(added.spec.fill!.field!)(200, 100), here, 1e-6)).toBe(true);
    const moved = moveFieldPoint(added.spec, 4, { x: 150, y: 60 });
    expect(fieldPointsDoc(moved.fill!.field!)[4].x).toBeCloseTo(150, 6);
    expect(fieldPointAt(moved.fill!.field!, { x: 152, y: 61 }, 8)).toBe(4);
    expect(fieldPointAt(moved.fill!.field!, { x: 10, y: 10 }, 8)).toBe(-1);
    const green = withFieldPoint(moved, 4, { color: [0, 1, 0] });
    expect(near(freeformSampler(green.fill!.field!)(150, 60), [0, 1, 0, 1])).toBe(true);
    const removed = removeFreeformPoint(green, 4);
    expect(removed.fill!.field!.points.length).toBe(4);
    // The last point cannot go.
    let one = square({ ...spec.fill!.field!, points: [spec.fill!.field!.points[0]] });
    one = removeFreeformPoint(one, 0);
    expect(one.fill!.field!.points.length).toBe(1);
  });
});

describe('gradient mesh', () => {
  test('the surface passes through every point, position and colour', () => {
    const f = defaultMesh(box, red, 2, 3);
    expect(f.points.length).toBe(3 * 4);
    const g = withFieldPoint(square(f), meshIndex(3, 1, 1), { x: 0.4, y: 0.6, color: blue }).fill!.field!;
    for (let j = 0; j <= 2; j++) {
      for (let i = 0; i <= 3; i++) {
        const m = meshAt(g, i, j);
        const p = g.points[meshIndex(3, j, i)];
        expect(m.x).toBeCloseTo(p.x, 9);
        expect(m.y).toBeCloseTo(p.y, 9);
        expect(near(m.c.slice(0, 3), p.color, 1e-9)).toBe(true);
      }
    }
  });

  test('a one-colour mesh fills its box with that colour, edge pixels included', () => {
    const f = { ...defaultMesh(box, red, 2, 2) };
    f.points = f.points.map((p) => ({ ...p, color: [0.2, 0.4, 0.6] as [number, number, number] }));
    // One pixel of margin: the fill's antialiased edge reaches past the box.
    const img = fieldImage(f, { x: 99, y: 49, width: 202, height: 102 }, 202, 102, [1, 1, 1, 1]);
    let off = 0;
    for (let k = 0; k < img.length; k += 4) if (!near([img[k], img[k + 1], img[k + 2], img[k + 3]], [0.2, 0.4, 0.6, 1], 1e-5)) off++;
    expect(off).toBe(0);
  });

  test('a recoloured point shows at its pixel and fades over the patches around it', () => {
    const base = square(defaultMesh(box, [0, 0, 0], 2, 2));
    const flat = { ...base.fill!.field!, points: base.fill!.field!.points.map((p) => ({ ...p, color: [0, 0, 0] as [number, number, number] })) };
    const lit = withFieldPoint(square(flat), meshIndex(2, 1, 1), { color: [1, 1, 1] }).fill!.field!;
    const img = fieldImage(lit, box, 200, 100, [0, 0, 0, 1]);
    const at = (x: number, y: number) => img[((y | 0) * 200 + (x | 0)) * 4];
    expect(at(100, 50)).toBeGreaterThan(0.95); // the centre point
    expect(at(50, 50)).toBeGreaterThan(0.2);
    expect(at(50, 50)).toBeLessThan(0.8);
    expect(at(2, 2)).toBeLessThan(0.05); // a corner, black
  });

  test('points dragged inward leave the rest to the fill colour', () => {
    const f = defaultMesh({ x: 150, y: 75, width: 50, height: 25 }, red, 1, 1);
    const img = fieldImage(f, box, 200, 100, [0, 1, 0, 1]);
    expect(img[(2 * 200 + 2) * 4 + 1]).toBe(1); // far corner: the fallback
    expect(img[(37 * 200 + 75) * 4]).toBeCloseTo(1, 6); // doc (175, 87), inside the mesh: red
  });

  test('resizing keeps the look', () => {
    const base = square(defaultMesh(box, [0.2, 0.3, 0.4], 2, 2));
    const f = withFieldPoint(base, meshIndex(2, 1, 1), { color: [0.9, 0.8, 0.1] }).fill!.field!;
    const finer = resizeMesh(f, 4, 4);
    expect(finer.points.length).toBe(25);
    expect(resizeMesh(f, 2, 2)).toBe(f);
    const a = fieldImage(f, box, 100, 50, [0, 0, 0, 1]);
    const b = fieldImage(finer, box, 100, 50, [0, 0, 0, 1]);
    let worst = 0;
    for (let k = 0; k < a.length; k++) worst = Math.max(worst, Math.abs(a[k] - b[k]));
    expect(worst).toBeLessThan(0.05);
  });
});

describe('fields on file', () => {
  test('hasField and sanitize accept good fields and refuse broken ones', () => {
    const mesh = defaultMesh(box, red, 2, 2);
    expect(hasField({ color: red, opacity: 1, field: mesh })).toBe(true);
    expect(hasField({ color: red, opacity: 1 })).toBe(false);
    expect(hasField({ color: red, opacity: 1, field: { ...mesh, rows: 3 } })).toBe(false);
    expect(sanitizeColorField(JSON.parse(JSON.stringify(mesh)))).toEqual(mesh);
    const ff = defaultFreeform(box, red, blue);
    expect(sanitizeColorField(JSON.parse(JSON.stringify(ff)))).toEqual(ff);
    expect(sanitizeColorField({ ...mesh, rows: 5 })).toBeNull();
    expect(sanitizeColorField({ ...ff, kind: 'swirl' })).toBeNull();
    expect(sanitizeColorField({ ...ff, transform: { a: 1 } })).toBeNull();
    expect(sanitizeColorField({ ...ff, points: [{ x: 0, y: 0, color: [1, 0] }] })).toBeNull();
    const clamped = sanitizeColorField({ ...ff, points: [{ x: 0, y: 0, color: [2, -1, 0.5], spread: 99 }] })!;
    expect(clamped.points[0]).toEqual({ x: 0, y: 0, color: [1, 0, 0.5], spread: 4 });
  });
});

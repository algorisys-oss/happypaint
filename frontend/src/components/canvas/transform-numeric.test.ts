import { describe, expect, test } from 'bun:test';
import { applyTransformFields, readTransformFields, type RefPoint } from './transform-numeric';
import { applyDocTransform, boundsCorners } from './transform-overlay';
import type { DocTransform } from '../../engine/paint-engine';

/**
 * The Transform panel's numbers (artist feedback round 35): X / Y / W / H in
 * px, angle in degrees, read from and written back to the Move tool's live
 * transform. Run with `bun run test` (from `frontend/`).
 */

const doc = { width: 1000, height: 800 };
const b = { x: 100, y: 200, width: 300, height: 150 };
const I: DocTransform = { dx: 0, dy: 0, scale: 1, rotation: 0 };
const close = (a: number, e: number, tol = 1e-6) => expect(Math.abs(a - e)).toBeLessThan(tol);
const corners = (t: DocTransform) => boundsCorners(b).map((p) => applyDocTransform(p, t, doc));
const centre = (t: DocTransform) => applyDocTransform({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, t, doc);

describe('readTransformFields', () => {
  test('an untouched box reads as its bounds, angle 0', () => {
    expect(readTransformFields(b, I, doc)).toEqual({ x: 100, y: 200, w: 300, h: 150, angle: 0 });
  });
  test('W/H are the size, positive even when mirrored', () => {
    const f = readTransformFields(b, { dx: 0, dy: 0, scale: -2, scaleY: 0.5, rotation: 0 }, doc);
    close(f.w, 600);
    close(f.h, 75);
  });
  test('angle is in degrees, normalised to (-180, 180]', () => {
    close(readTransformFields(b, { ...I, rotation: (3 * Math.PI) / 2 }, doc).angle, -90);
    close(readTransformFields(b, { ...I, rotation: Math.PI }, doc).angle, 180);
  });
  test('X/Y are the top-left of what the box covers on the canvas', () => {
    const t = { ...I, rotation: Math.PI / 4 };
    const f = readTransformFields(b, t, doc);
    close(f.x, Math.min(...corners(t).map((p) => p.x)));
    close(f.y, Math.min(...corners(t).map((p) => p.y)));
  });
});

describe('applyTransformFields', () => {
  test('X/Y move without resizing or rotating', () => {
    const t = applyTransformFields(b, I, doc, { x: 10, y: 20 }, false);
    expect(readTransformFields(b, t, doc)).toEqual({ x: 10, y: 20, w: 300, h: 150, angle: 0 });
  });
  test('W alone stretches one axis and keeps X/Y', () => {
    const f = readTransformFields(b, applyTransformFields(b, I, doc, { w: 450 }, false), doc);
    close(f.w, 450);
    close(f.h, 150);
    close(f.x, 100);
    close(f.y, 200);
  });
  test('W with the aspect linked scales H to match', () => {
    const f = readTransformFields(b, applyTransformFields(b, I, doc, { w: 600 }, true), doc);
    close(f.w, 600);
    close(f.h, 300);
    close(f.x, 100);
  });
  test('H with the aspect linked scales W to match', () => {
    const f = readTransformFields(b, applyTransformFields(b, I, doc, { h: 50 }, true), doc);
    close(f.w, 100);
    close(f.h, 50);
  });
  test('the angle turns about the box centre and keeps the size', () => {
    const t = applyTransformFields(b, I, doc, { angle: 30 }, false);
    const c0 = centre(I);
    const c1 = centre(t);
    close(c1.x, c0.x);
    close(c1.y, c0.y);
    const f = readTransformFields(b, t, doc);
    close(f.angle, 30);
    close(f.w, 300);
    close(f.h, 150);
  });
  test('resizing a rotated box keeps its on-canvas top-left', () => {
    const t0 = applyTransformFields(b, I, doc, { angle: 40 }, false);
    const f0 = readTransformFields(b, t0, doc);
    const f1 = readTransformFields(b, applyTransformFields(b, t0, doc, { w: 120 }, false), doc);
    close(f1.x, f0.x);
    close(f1.y, f0.y);
    close(f1.w, 120);
    close(f1.angle, 40);
  });
  test('a mirrored box stays mirrored when resized', () => {
    const t = applyTransformFields(b, { ...I, scale: -1, scaleY: 1 }, doc, { w: 150 }, false);
    expect(t.scale).toBeLessThan(0);
    close(readTransformFields(b, t, doc).w, 150);
  });
  test('sizes are floored at 1 px', () => {
    const f = readTransformFields(b, applyTransformFields(b, I, doc, { w: 0, h: -5 }, false), doc);
    close(f.w, 1);
    close(f.h, 1);
  });
  test('non-finite input is ignored', () => {
    const t = applyTransformFields(b, I, doc, { w: Number.NaN, x: Number.POSITIVE_INFINITY }, true);
    expect(readTransformFields(b, t, doc)).toEqual(readTransformFields(b, I, doc));
  });
  test('writing back what was read reproduces the box exactly', () => {
    const t0: DocTransform = { dx: 37, dy: -12, scale: 1.7, scaleY: -0.6, rotation: 2.2 };
    const t1 = applyTransformFields(b, I, doc, readTransformFields(b, t0, doc), false);
    // Mirroring is Flip's job, not a field, so the result is unmirrored: the
    // same four points on the canvas, with TL/BL swapped. Compare as a set.
    const sorted = (ps: { x: number; y: number }[]) => [...ps].sort((p, q) => p.x - q.x || p.y - q.y);
    const want = sorted(corners(t0));
    sorted(corners(t1)).forEach((p, i) => {
      close(p.x, want[i].x, 1e-6);
      close(p.y, want[i].y, 1e-6);
    });
  });
  test('an empty box is left alone', () => {
    const z = { x: 5, y: 5, width: 0, height: 10 };
    expect(applyTransformFields(z, I, doc, { w: 50 }, false)).toEqual({ ...I, scaleY: 1 });
  });
});

describe('reference point (Pro workspace phase 2)', () => {
  const CENTRE: RefPoint = { fx: 0.5, fy: 0.5 };
  const BOTTOM_RIGHT: RefPoint = { fx: 1, fy: 1 };

  test('X/Y read the chosen point of the bounds', () => {
    const c = readTransformFields(b, I, doc, CENTRE);
    expect([c.x, c.y]).toEqual([250, 275]);
    const br = readTransformFields(b, I, doc, BOTTOM_RIGHT);
    expect([br.x, br.y]).toEqual([400, 350]);
  });

  test('typed X/Y put the chosen point there', () => {
    const t = applyTransformFields(b, I, doc, { x: 500, y: 400 }, false, CENTRE);
    const f = readTransformFields(b, t, doc, CENTRE);
    close(f.x, 500);
    close(f.y, 400);
    close(f.w, 300);
  });

  test('resizing about the centre grows the box evenly on every side', () => {
    const t = applyTransformFields(b, I, doc, { w: 600 }, true, CENTRE);
    const f = readTransformFields(b, t, doc, CENTRE);
    close(f.x, 250);
    close(f.y, 275);
    close(f.w, 600);
    close(f.h, 300);
    const tl = readTransformFields(b, t, doc);
    close(tl.x, 100 - 150);
    close(tl.y, 200 - 75);
  });

  test('resizing about the bottom-right keeps that corner and grows up and left', () => {
    const t = applyTransformFields(b, I, doc, { h: 300 }, false, BOTTOM_RIGHT);
    const f = readTransformFields(b, t, doc, BOTTOM_RIGHT);
    close(f.x, 400);
    close(f.y, 350);
    close(f.h, 300);
    close(readTransformFields(b, t, doc).y, 50);
  });

  test('a rotated box keeps its reference point through a resize', () => {
    const r: DocTransform = { ...I, rotation: Math.PI / 6 };
    const before = readTransformFields(b, r, doc, BOTTOM_RIGHT);
    const t = applyTransformFields(b, r, doc, { w: 450 }, true, BOTTOM_RIGHT);
    const after = readTransformFields(b, t, doc, BOTTOM_RIGHT);
    close(after.x, before.x, 1e-6);
    close(after.y, before.y, 1e-6);
    close(after.w, 450);
  });
});

import { describe, expect, test } from 'bun:test';
import { documentToScreen, mirrorAngle, screenToDocument, type ViewportState } from '../utils/coords';
import { clearFlip, restoreViewport, toggleFlip, viewportState } from './viewport-store';

const view = { width: 1000, height: 700 };
const doc = { width: 1600, height: 1200 };
const pts = [{ x: 0, y: 0 }, { x: 1600, y: 1200 }, { x: 333, y: 911 }, { x: 1201.5, y: 47.25 }];
const snap = (): ViewportState => ({ ...viewportState });

describe('Mirror canvas (v0.240.5)', () => {
  test('screen ↔ document round-trips with every mirror, rotated and panned', () => {
    for (const flipX of [false, true]) for (const flipY of [false, true]) {
      const vp = { scale: 0.73, rotation: 0.61, offsetX: 37, offsetY: -52, flipX, flipY };
      for (const p of pts) {
        const q = screenToDocument(documentToScreen(p, vp, view, doc), vp, view, doc);
        expect(q.x).toBeCloseTo(p.x, 6);
        expect(q.y).toBeCloseTo(p.y, 6);
      }
    }
  });

  for (const axis of ['x', 'y'] as const) {
    test(`toggling ${axis} mirrors the screen about the view centre, at any rotation and pan`, () => {
      restoreViewport({ scale: 0.8, rotation: 0.4, offsetX: 60, offsetY: -25 });
      const before = pts.map((p) => documentToScreen(p, snap(), view, doc));
      toggleFlip(axis);
      const after = pts.map((p) => documentToScreen(p, snap(), view, doc));
      before.forEach((b, i) => {
        if (axis === 'x') {
          expect(after[i].x).toBeCloseTo(view.width - b.x, 6);
          expect(after[i].y).toBeCloseTo(b.y, 6);
        } else {
          expect(after[i].x).toBeCloseTo(b.x, 6);
          expect(after[i].y).toBeCloseTo(view.height - b.y, 6);
        }
      });
      // And back: exactly the view it started from.
      toggleFlip(axis);
      const again = pts.map((p) => documentToScreen(p, snap(), view, doc));
      again.forEach((a, i) => { expect(a.x).toBeCloseTo(before[i].x, 6); expect(a.y).toBeCloseTo(before[i].y, 6); });
      expect(viewportState.rotation).toBeCloseTo(0.4, 9);
    });
  }

  test('clearFlip undoes both mirrors', () => {
    restoreViewport({ scale: 1, rotation: 0.2, offsetX: 10, offsetY: 20 });
    toggleFlip('x');
    toggleFlip('y');
    clearFlip();
    expect(viewportState.flipX).toBe(false);
    expect(viewportState.flipY).toBe(false);
    expect(viewportState.rotation).toBeCloseTo(0.2, 9);
    expect(viewportState.offsetX).toBeCloseTo(10, 9);
  });

  test('restoring an older saved view (no flip fields) is unmirrored', () => {
    toggleFlip('x');
    restoreViewport({ scale: 1, rotation: 0, offsetX: 0, offsetY: 0 });
    expect(viewportState.flipX).toBe(false);
  });

  test('a screen angle seen through the mirror', () => {
    const vp = (flipX: boolean, flipY: boolean): ViewportState => ({ scale: 1, rotation: 0, offsetX: 0, offsetY: 0, flipX, flipY });
    expect(mirrorAngle(0.3, vp(false, false))).toBeCloseTo(0.3, 9);
    expect(mirrorAngle(0.3, vp(true, false))).toBeCloseTo(Math.PI - 0.3, 9);
    expect(mirrorAngle(0.3, vp(false, true))).toBeCloseTo(-0.3, 9);
    expect(mirrorAngle(0.3, vp(true, true))).toBeCloseTo(0.3 + Math.PI, 9);
  });
});

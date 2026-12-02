import { describe, expect, test } from 'bun:test';
import { documentToScreen } from './coords';
import { fitThumbnail, offsetCentring, viewQuad } from './navigator-geometry';

/**
 * The Navigator panel's maths (docs/pro-workspace-spec.md, phase 3). What these
 * pin: the thumbnail keeps the document's aspect and never upscales; the view
 * outline is the canvas view in document pixels (also when rotated); and a
 * drag on the thumbnail really does centre the view on the point under it.
 */

const doc = { width: 2000, height: 1000 };
const view = { width: 800, height: 600 };

describe('fitThumbnail', () => {
  test('fits the box, keeps the aspect', () => {
    expect(fitThumbnail(doc, { width: 240, height: 240 })).toEqual({ width: 240, height: 120, scale: 0.12 });
    expect(fitThumbnail({ width: 1000, height: 2000 }, { width: 240, height: 200 })).toEqual({
      width: 100,
      height: 200,
      scale: 0.1,
    });
  });

  test('never upscales a small document; survives an empty one', () => {
    expect(fitThumbnail({ width: 64, height: 32 }, { width: 240, height: 240 })).toEqual({ width: 64, height: 32, scale: 1 });
    expect(fitThumbnail({ width: 0, height: 0 }, { width: 240, height: 240 }).width).toBe(1);
  });
});

describe('viewQuad', () => {
  test('at 100% and no offset, the view is centred on the document', () => {
    const q = viewQuad({ scale: 1, rotation: 0, offsetX: 0, offsetY: 0 }, view, doc);
    expect(q[0]).toEqual({ x: 600, y: 200 });
    expect(q[2]).toEqual({ x: 1400, y: 800 });
  });

  test('zooming in shrinks the outline; panning moves it the other way', () => {
    const q = viewQuad({ scale: 2, rotation: 0, offsetX: 200, offsetY: 0 }, view, doc);
    // 800×600 screen px at 2× is 400×300 document px, shifted left by 200/2.
    expect(q[0]).toEqual({ x: 700, y: 350 });
    expect(q[2]).toEqual({ x: 1100, y: 650 });
  });

  test('a rotated view gives a rotated outline (same corners, mapped back)', () => {
    const vp = { scale: 1, rotation: Math.PI / 6, offsetX: 30, offsetY: -40 };
    const q = viewQuad(vp, view, doc);
    const back = documentToScreen(q[1], vp, view, doc);
    expect(back.x).toBeCloseTo(800, 6);
    expect(back.y).toBeCloseTo(0, 6);
  });
});

describe('offsetCentring', () => {
  test('the document centre needs no offset', () => {
    expect(offsetCentring({ x: 1000, y: 500 }, { scale: 3, rotation: 1, offsetX: 99, offsetY: 9 }, doc)).toEqual({
      offsetX: 0,
      offsetY: 0,
    });
  });

  test('puts the point at the view centre, at any zoom and rotation', () => {
    for (const vp of [
      { scale: 1, rotation: 0, offsetX: 0, offsetY: 0 },
      { scale: 4, rotation: 0.7, offsetX: -300, offsetY: 120 },
      { scale: 0.25, rotation: -2.1, offsetX: 50, offsetY: 50 },
    ]) {
      const p = { x: 1500, y: 260 };
      const next = { ...vp, ...offsetCentring(p, vp, doc) };
      const s = documentToScreen(p, next, view, doc);
      expect(s.x).toBeCloseTo(view.width / 2, 6);
      expect(s.y).toBeCloseTo(view.height / 2, 6);
    }
  });
});

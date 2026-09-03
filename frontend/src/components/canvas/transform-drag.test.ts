import { describe, expect, test } from 'bun:test';
import { applyDocTransform, type RectLike } from './transform-overlay';
import { applyScaleDrag, beginScaleDrag, resolveScaleMods, type ScaleKind } from './transform-drag';
import type { DocTransform } from '../../engine/paint-engine';

/**
 * Handle-scale math for the Move tool's transform box (v0.176.3). The drag is
 * defined by the pinned pivot — the opposite corner/edge by default, the box
 * centre with Alt — so the tests assert on where the pivot LANDS after the
 * drag, which is what an artist actually sees.
 *
 * Run with `bun test` (from `frontend/`).
 */

const DOC = { width: 100, height: 100 };
const B: RectLike = { x: 20, y: 30, width: 40, height: 20 }; // corners TL(20,30) BR(60,50)
const IDENT: DocTransform = { dx: 0, dy: 0, scale: 1, scaleY: 1, rotation: 0 };

const corners = (b: RectLike) => [
  { x: b.x, y: b.y },
  { x: b.x + b.width, y: b.y },
  { x: b.x + b.width, y: b.y + b.height },
  { x: b.x, y: b.y + b.height },
];
const edgeMids = (b: RectLike) => [
  { x: b.x + b.width / 2, y: b.y },
  { x: b.x + b.width, y: b.y + b.height / 2 },
  { x: b.x + b.width / 2, y: b.y + b.height },
  { x: b.x, y: b.y + b.height / 2 },
];

/** Start a drag on corner `i` (TL TR BR BL) with an identity transform. */
const grabCorner = (i: number, t = IDENT) =>
  beginScaleDrag('corner', B, t, DOC, corners(B)[(i + 2) % 4], applyDocTransform(corners(B)[i], t, DOC));
/** Start a drag on edge `i` (top right bottom left). */
const grabEdge = (i: number, t = IDENT) =>
  beginScaleDrag(
    (i % 2 === 0 ? 'edgeY' : 'edgeX') as ScaleKind,
    B,
    t,
    DOC,
    edgeMids(B)[(i + 2) % 4],
    applyDocTransform(edgeMids(B)[i], t, DOC),
  );

const NONE = { proportional: false, fromCenter: false };
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);
const closePt = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  close(a.x, b.x);
  close(a.y, b.y);
};

describe('handle scale — default (pivot on the opposite side)', () => {
  test('corner drag scales uniformly and pins the opposite corner', () => {
    const d = grabCorner(2); // drag BR, pin TL(20,30)
    // BR sits 40,20 from TL; move it to twice that distance along the diagonal.
    const t = applyScaleDrag(d, { x: 100, y: 70 }, NONE, DOC);
    close(t.scale, 2);
    close(t.scaleY, 2);
    closePt(applyDocTransform({ x: 20, y: 30 }, t, DOC), { x: 20, y: 30 });
  });

  test('edge drag stretches one axis only', () => {
    const d = grabEdge(1); // right edge → edgeX
    const t = applyScaleDrag(d, { x: 100, y: 40 }, NONE, DOC);
    close(t.scale, 2); // width 40 → 80
    close(t.scaleY, 1);
    closePt(applyDocTransform({ x: 20, y: 40 }, t, DOC), { x: 20, y: 40 }); // left edge pinned
  });

  test('dragging an edge past its pivot mirrors instead of collapsing', () => {
    const d = grabEdge(1);
    const t = applyScaleDrag(d, { x: 0, y: 40 }, NONE, DOC);
    expect(t.scale).toBeLessThan(0);
    close(t.scale, -0.5);
  });
});

describe('proportional (Shift)', () => {
  test('Shift on a side handle scales both axes by the same ratio', () => {
    const d = grabEdge(1);
    const t = applyScaleDrag(d, { x: 100, y: 40 }, { proportional: true, fromCenter: false }, DOC);
    close(t.scale, 2);
    close(t.scaleY, 2);
    // Still anchored on the opposite (left) edge midpoint.
    closePt(applyDocTransform({ x: 20, y: 40 }, t, DOC), { x: 20, y: 40 });
  });

  test('sideways pointer drift does not change a Shift side-scale', () => {
    const d = grabEdge(1);
    const a = applyScaleDrag(d, { x: 100, y: 40 }, { proportional: true, fromCenter: false }, DOC);
    const b = applyScaleDrag(d, { x: 100, y: 500 }, { proportional: true, fromCenter: false }, DOC);
    close(a.scale, b.scale);
    close(a.scaleY, b.scaleY);
  });

  test('Shift is a no-op on a corner (already uniform)', () => {
    const d = grabCorner(2);
    const a = applyScaleDrag(d, { x: 100, y: 70 }, NONE, DOC);
    const b = applyScaleDrag(d, { x: 100, y: 70 }, { proportional: true, fromCenter: false }, DOC);
    expect(b).toEqual(a);
  });
});

describe('from centre (Alt)', () => {
  test('Alt + corner keeps the box centre fixed', () => {
    const d = grabCorner(2); // BR is (20,10) from the centre (40,40)
    const t = applyScaleDrag(d, { x: 80, y: 60 }, { proportional: false, fromCenter: true }, DOC);
    close(t.scale, 2);
    close(t.scaleY, 2);
    closePt(applyDocTransform({ x: 40, y: 40 }, t, DOC), { x: 40, y: 40 });
  });

  test('Alt + side handle stretches one axis about the centre', () => {
    const d = grabEdge(1); // right edge, 20 from the centre
    const t = applyScaleDrag(d, { x: 80, y: 40 }, { proportional: false, fromCenter: true }, DOC);
    close(t.scale, 2);
    close(t.scaleY, 1);
    closePt(applyDocTransform({ x: 40, y: 40 }, t, DOC), { x: 40, y: 40 });
  });

  test('Alt + Shift + side handle scales proportionally about the centre', () => {
    const d = grabEdge(1);
    const t = applyScaleDrag(d, { x: 80, y: 40 }, { proportional: true, fromCenter: true }, DOC);
    close(t.scale, 2);
    close(t.scaleY, 2);
    closePt(applyDocTransform({ x: 40, y: 40 }, t, DOC), { x: 40, y: 40 });
  });
});

describe('under an existing rotation', () => {
  const ROT: DocTransform = { dx: 0, dy: 0, scale: 1, scaleY: 1, rotation: Math.PI / 6 };

  test('the pinned corner survives a rotated corner drag', () => {
    const d = grabCorner(2, ROT);
    const tl = applyDocTransform({ x: 20, y: 30 }, ROT, DOC);
    const br = applyDocTransform({ x: 60, y: 50 }, ROT, DOC);
    // Drag BR to twice its distance from the pinned TL.
    const p = { x: tl.x + (br.x - tl.x) * 2, y: tl.y + (br.y - tl.y) * 2 };
    const t = applyScaleDrag(d, p, NONE, DOC);
    close(t.scale, 2);
    close(t.rotation, ROT.rotation);
    closePt(applyDocTransform({ x: 20, y: 30 }, t, DOC), tl);
  });

  test('Alt keeps the centre fixed under rotation', () => {
    const d = grabEdge(1, ROT);
    const c = applyDocTransform({ x: 40, y: 40 }, ROT, DOC);
    const e = applyDocTransform({ x: 60, y: 40 }, ROT, DOC);
    const p = { x: c.x + (e.x - c.x) * 2, y: c.y + (e.y - c.y) * 2 };
    const t = applyScaleDrag(d, p, { proportional: false, fromCenter: true }, DOC);
    close(t.scale, 2);
    closePt(applyDocTransform({ x: 40, y: 40 }, t, DOC), c);
  });
});

describe('resolving the sticky toggles against the held keys', () => {
  const OFF = { uniform: false, fromCenter: false };
  const ON = { uniform: true, fromCenter: true };
  const no = { shift: false, alt: false };

  test('with both toggles off, the keys decide', () => {
    expect(resolveScaleMods(OFF, no)).toEqual({ proportional: false, fromCenter: false });
    expect(resolveScaleMods(OFF, { shift: true, alt: false })).toEqual({ proportional: true, fromCenter: false });
    expect(resolveScaleMods(OFF, { shift: false, alt: true })).toEqual({ proportional: false, fromCenter: true });
  });

  test('with the toggles on, no keys needed', () => {
    expect(resolveScaleMods(ON, no)).toEqual({ proportional: true, fromCenter: true });
  });

  test('a key INVERTS its toggle rather than repeating it', () => {
    expect(resolveScaleMods(ON, { shift: true, alt: false })).toEqual({ proportional: false, fromCenter: true });
    expect(resolveScaleMods(ON, { shift: false, alt: true })).toEqual({ proportional: true, fromCenter: false });
    expect(resolveScaleMods(ON, { shift: true, alt: true })).toEqual({ proportional: false, fromCenter: false });
  });

  test('a second finger during a pen drag counts as Shift', () => {
    expect(resolveScaleMods(OFF, { ...no, secondFinger: true }).proportional).toBe(true);
    expect(resolveScaleMods(ON, { ...no, secondFinger: true }).proportional).toBe(false);
    // Shift and a finger together are still one Shift, not two.
    expect(resolveScaleMods(OFF, { shift: true, alt: false, secondFinger: true }).proportional).toBe(true);
  });
});

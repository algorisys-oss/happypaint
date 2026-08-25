import { describe, expect, test } from 'bun:test';
import {
  loopArea,
  maskOutlinePath,
  simplifyLoop,
  tipOutlinePath,
  traceMaskContours,
} from './tip-outline';

/**
 * The brush-shape cursor's tracer. What matters to the artist: the outline must
 * follow the tip's real silhouette (so a leaf brush shows a leaf, not a circle),
 * separate blobs must stay separate, holes must survive, and a mask with nothing
 * in it must fall back to the plain ring rather than draw garbage.
 *
 * Run with `bun test` (from `frontend/`).
 */

/** Build a size² mask, filling the cells `on(x, y)` reports true for. */
const mask = (size: number, on: (x: number, y: number) => boolean, v = 255): Uint8Array => {
  const d = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (on(x, y)) d[y * size + x] = v;
  return d;
};

describe('traceMaskContours', () => {
  test('an empty mask has no outline', () => {
    expect(traceMaskContours(mask(8, () => false), 8, 128)).toEqual([]);
  });

  test('a single cell traces its four corners', () => {
    const loops = traceMaskContours(mask(8, (x, y) => x === 3 && y === 2), 8, 128);
    expect(loops.length).toBe(1);
    expect(loops[0].length).toBe(4);
    expect(new Set(loops[0].map((p) => `${p.x},${p.y}`))).toEqual(
      new Set(['3,2', '4,2', '4,3', '3,3']),
    );
  });

  test('a block traces one loop enclosing exactly its cells', () => {
    const loops = traceMaskContours(mask(8, (x, y) => x >= 2 && x < 6 && y >= 1 && y < 4), 8, 128);
    expect(loops.length).toBe(1);
    expect(loopArea(loops[0])).toBe(12); // 4×3 cells
  });

  test('two separated blobs stay two loops', () => {
    const loops = traceMaskContours(mask(9, (x, y) => y === 4 && (x === 1 || x === 7)), 9, 128);
    expect(loops.length).toBe(2);
  });

  test('a hole survives, wound the other way', () => {
    const loops = traceMaskContours(
      mask(9, (x, y) => x >= 1 && x < 8 && y >= 1 && y < 8 && !(x >= 3 && x < 6 && y >= 3 && y < 6)),
      9,
      128,
    );
    expect(loops.length).toBe(2);
    const areas = loops.map(loopArea).sort((a, b) => a - b);
    expect(areas[1]).toBe(49); // outer 7×7, clockwise
    expect(areas[0]).toBe(-9); // inner 3×3 hole, counter-clockwise
  });

  test('the threshold selects the covered region, not every non-zero texel', () => {
    const d = mask(8, (x, y) => x === 2 && y === 2, 60);
    d[3 * 8 + 3] = 250;
    const loops = traceMaskContours(d, 8, 128);
    expect(loops.length).toBe(1);
    expect(loops[0].some((p) => p.x === 3 && p.y === 3)).toBe(true);
  });
});

describe('simplifyLoop', () => {
  test('a straight run collapses to its corners', () => {
    const square = traceMaskContours(mask(8, (x, y) => x >= 1 && x < 6 && y >= 1 && y < 6), 8, 128)[0];
    expect(square.length).toBe(20); // one vertex per boundary cell edge
    expect(simplifyLoop(square, 0.9).length).toBe(4);
  });

  test('simplifying keeps the loop closed and its area', () => {
    const loop = traceMaskContours(mask(8, (x, y) => x >= 2 && x < 5 && y >= 2 && y < 7), 8, 128)[0];
    expect(loopArea(simplifyLoop(loop, 0.9))).toBeCloseTo(loopArea(loop), 6);
  });
});

describe('maskOutlinePath', () => {
  test('an empty mask has no path — the cursor keeps its ring', () => {
    expect(maskOutlinePath(mask(8, () => false), 8)).toBeNull();
  });

  test('a centred block becomes one closed subpath in the 0..1 box', () => {
    const d = maskOutlinePath(mask(8, (x, y) => x >= 2 && x < 6 && y >= 2 && y < 6), 8);
    expect(d).toBe('M0.2500 0.2500L0.7500 0.2500L0.7500 0.7500L0.2500 0.7500Z');
  });

  test('single-texel specks are dropped as unreadable', () => {
    const d = mask(16, (x, y) => x >= 4 && x < 10 && y >= 4 && y < 10);
    d[1 * 16 + 1] = 255; // a lone speck, below the min-area cut
    expect((maskOutlinePath(d, 16) ?? '').split('M').length - 1).toBe(1);
  });

  test('the contour sits at half coverage, like Photoshop', () => {
    // A ramp across the row: only the cells at ≥ 50% of the peak are enclosed.
    const size = 8;
    const d = new Uint8Array(size * size);
    for (let y = 3; y < 5; y++) for (let x = 0; x < size; x++) d[y * size + x] = (x + 1) * 32 - 1;
    const path = maskOutlinePath(d, size)!;
    expect(path).toContain('M0.5000 0.3750'); // x ≥ 4 ⇒ value ≥ 127 ≥ ½·255
  });
});

describe('tipOutlinePath', () => {
  test('procedural tips keep their exact geometric cursor', () => {
    expect(tipOutlinePath('round')).toBeNull();
    expect(tipOutlinePath('square')).toBeNull();
  });

  test('an unknown tip id falls back to the round tip, so no outline', () => {
    expect(tipOutlinePath('no-such-tip')).toBeNull();
  });

  test('an image tip traces a real silhouette', () => {
    const d = tipOutlinePath('leaf');
    expect(d).toBeTruthy();
    expect(d!.startsWith('M')).toBe(true);
    expect(d!.endsWith('Z')).toBe(true);
    // Every coordinate stays inside the 0..1 box the cursor scales.
    for (const n of d!.match(/[\d.]+/g)!) expect(Number(n)).toBeLessThanOrEqual(1);
  });

  test('the trace is memoised — the same string comes back', () => {
    expect(tipOutlinePath('star')).toBe(tipOutlinePath('star'));
  });
});

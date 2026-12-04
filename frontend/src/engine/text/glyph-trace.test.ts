import { describe, expect, test } from 'bun:test';
import { findCorners, fitLoop, marchingSquares, traceAlpha, type Cubic, type Pt } from './glyph-trace';

/** Coverage image of a shape given by a signed inside test, 4×4 supersampled. */
function render(w: number, h: number, inside: (x: number, y: number) => boolean): Uint8Array {
  const a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) if (inside(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)) n++;
      a[y * w + x] = Math.round((n / 16) * 255);
    }
  }
  return a;
}
const at = (c: Cubic, t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * c[0].x + 3 * u * u * t * c[1].x + 3 * u * t * t * c[2].x + t * t * t * c[3].x,
    y: u * u * u * c[0].y + 3 * u * u * t * c[1].y + 3 * u * t * t * c[2].y + t * t * t * c[3].y,
  };
};

describe('marching squares', () => {
  test('a disk gives one loop on its rim', () => {
    const a = render(60, 60, (x, y) => Math.hypot(x - 30, y - 30) < 20);
    const loops = marchingSquares(a, 60, 60);
    expect(loops.length).toBe(1);
    for (const p of loops[0]) expect(Math.abs(Math.hypot(p.x - 30, p.y - 30) - 20)).toBeLessThan(0.15);
  });

  test('a ring gives two loops (outer and the hole)', () => {
    const a = render(80, 80, (x, y) => {
      const r = Math.hypot(x - 40, y - 40);
      return r < 30 && r > 15;
    });
    expect(marchingSquares(a, 80, 80).length).toBe(2);
  });

  test('a shape touching the image edge still closes (padding)', () => {
    const a = render(20, 20, (x) => x < 10);
    const loops = marchingSquares(a, 20, 20);
    expect(loops.length).toBe(1);
  });
});

describe('fitting', () => {
  test('a disk fits within the tolerance with no corners', () => {
    const a = render(120, 120, (x, y) => Math.hypot(x - 60, y - 60) < 45);
    const [loop] = traceAlpha(a, 120, 120, 0.25);
    expect(loop.corner.every((c) => !c)).toBe(true);
    expect(loop.pieces.length).toBeLessThan(12);
    for (const c of loop.pieces) for (let t = 0; t <= 1; t += 0.1) expect(Math.abs(Math.hypot(at(c, t).x - 60, at(c, t).y - 60) - 45)).toBeLessThan(0.5);
  });

  test('a square has four corners and straight sides', () => {
    const a = render(60, 60, (x, y) => x > 10 && x < 50 && y > 10 && y < 50);
    const ms = marchingSquares(a, 60, 60)[0];
    expect(findCorners(ms).length).toBe(4);
    const loop = fitLoop(ms, 0.25);
    expect(loop.corner.filter(Boolean).length).toBe(4);
    // Every point of the fit lies on the square's outline.
    for (const c of loop.pieces) {
      for (let t = 0; t <= 1; t += 0.1) {
        const p = at(c, t);
        const d = Math.min(Math.abs(p.x - 10), Math.abs(p.x - 50), Math.abs(p.y - 10), Math.abs(p.y - 50));
        expect(d).toBeLessThan(0.6);
      }
    }
  });

  test('pieces join end to start, and the loop closes', () => {
    const a = render(80, 80, (x, y) => Math.hypot(x - 40, y - 40) < 30 && !(x > 40 && y > 40));
    const [loop] = traceAlpha(a, 80, 80);
    for (let i = 0; i < loop.pieces.length; i++) {
      const end = loop.pieces[i][3];
      const next = loop.pieces[(i + 1) % loop.pieces.length][0];
      expect(Math.hypot(end.x - next.x, end.y - next.y)).toBeLessThan(1e-9);
    }
  });
});

import { describe, expect, test } from 'bun:test';
import { contours, downsampleRGBA, loopArea, quantize, traceImage } from './image-trace';
import { flattenSubpath } from '../stroke/bezier-path';
import type { PathSpec } from '../stroke/bezier-path';
import { expectWithinBudget } from '../../../test-support/timing-budget';

/** w × h opaque white image; `paint(x, y)` returns a colour or null. */
function image(w: number, h: number, paint: (x: number, y: number) => [number, number, number, number?] | null): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = paint(x, y) ?? [255, 255, 255];
      out.set([c[0], c[1], c[2], c[3] ?? 255], (y * w + x) * 4);
    }
  return out;
}

/** Even-odd point-in-shape test on the flattened outline. */
function inside(spec: PathSpec, x: number, y: number): boolean {
  let hit = false;
  for (const sp of spec.subpaths) {
    const pts = flattenSubpath(sp);
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i];
      const b = pts[j];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
    }
  }
  return hit;
}

function shapeArea(spec: PathSpec): number {
  let s = 0;
  for (const sp of spec.subpaths) s += Math.abs(loopArea(flattenSubpath(sp)));
  return s;
}

describe('contours', () => {
  test('a filled square gives one loop around it, through pixel-edge midpoints', () => {
    const w = 10, h = 10;
    const f = new Uint8Array(w * h);
    for (let y = 2; y < 6; y++) for (let x = 3; x < 8; x++) f[y * w + x] = 255;
    const loops = contours(f, w, h, 128);
    expect(loops.length).toBe(1);
    // 5 × 4 pixels; marching squares through the boundary pixels' centres
    // and the edge midpoints cuts the corners: area 20 − 4·(½·½·½) = 19.5
    // (the crossing sits at 128/255 of the way, a hair from the midpoint).
    expect(Math.abs(loopArea(loops[0]))).toBeCloseTo(19.5, 1);
    const xs = loops[0].map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(3, 2);
    expect(Math.max(...xs)).toBeCloseTo(8, 2);
  });

  test('a ring gives an outer loop and a hole', () => {
    const w = 20, h = 20;
    const f = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const r = Math.hypot(x + 0.5 - 10, y + 0.5 - 10);
        if (r < 8 && r > 4) f[y * w + x] = 255;
      }
    expect(contours(f, w, h, 128).length).toBe(2);
  });

  test('an image edge closes the loop (padding)', () => {
    const f = new Uint8Array(4 * 4).fill(255);
    const loops = contours(f, 4, 4, 128);
    expect(loops.length).toBe(1);
    expect(Math.abs(loopArea(loops[0]))).toBeCloseTo(15.5, 1);
  });
});

describe('downsampleRGBA', () => {
  test('small images are untouched', () => {
    const d = image(4, 4, () => [10, 20, 30]);
    expect(downsampleRGBA(d, 4, 4, 100).factor).toBe(1);
  });

  test('averages colour weighted by alpha (no dark fringe)', () => {
    // 2 × 1: red opaque + a transparent black pixel → red at half alpha.
    const d = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0]);
    const r = downsampleRGBA(d, 2, 1, 1);
    expect(r.factor).toBe(2);
    expect(Array.from(r.data)).toEqual([255, 0, 0, 128]);
  });
});

describe('quantize', () => {
  test('two flat colours → two palette entries, every pixel labelled', () => {
    const d = image(20, 20, (x) => (x < 10 ? [200, 30, 30] : [30, 30, 200]));
    const { palette, labels } = quantize(d, 20, 20, 4);
    expect(palette.length).toBe(2);
    expect(labels.every((l) => l !== 255)).toBe(true);
    expect(labels[0]).not.toBe(labels[19]);
  });

  test('transparent pixels are not traced', () => {
    const d = image(4, 4, (x) => (x < 2 ? [0, 0, 0, 0] : [0, 0, 0]));
    const { labels } = quantize(d, 4, 4, 2);
    expect(labels[0]).toBe(255);
    expect(labels[3]).not.toBe(255);
  });
});

describe('traceImage', () => {
  test('black and white: a black disc on white becomes one black round shape', () => {
    const d = image(64, 64, (x, y) => (Math.hypot(x + 0.5 - 32, y + 0.5 - 32) < 20 ? [0, 0, 0] : null));
    const { specs, anchors } = traceImage(d, 64, 64, { mode: 'bw', tolerance: 0.5 });
    expect(specs.length).toBe(1);
    expect(specs[0].fill?.color).toEqual([0, 0, 0]);
    expect(specs[0].stroke).toBeUndefined();
    expect(inside(specs[0], 32, 32)).toBe(true);
    expect(inside(specs[0], 2, 2)).toBe(false);
    // π·20² ≈ 1257, within a pixel's width of the rim (2π·20 ≈ 126).
    expect(Math.abs(shapeArea(specs[0]) - Math.PI * 400)).toBeLessThan(60);
    // A circle needs a handful of cubics, not a point per pixel.
    expect(anchors).toBeLessThan(20);
  });

  test('colour: ignore white drops the paper; stacked shapes cover their area', () => {
    // White paper, a red square, a blue square inside it.
    const d = image(60, 60, (x, y) => {
      if (x >= 20 && x < 40 && y >= 20 && y < 40) return [20, 40, 220];
      if (x >= 10 && x < 50 && y >= 10 && y < 50) return [220, 30, 30];
      return null;
    });
    const { specs } = traceImage(d, 60, 60, { colours: 3, ignoreWhite: true });
    expect(specs.length).toBe(2);
    const [bottom, top] = specs;
    // Bottom = the largest colour (red), and it covers the blue too: no gap.
    expect(bottom.fill!.color[0]).toBeGreaterThan(0.8);
    expect(inside(bottom, 30, 30)).toBe(true);
    expect(inside(bottom, 15, 15)).toBe(true);
    expect(inside(bottom, 5, 5)).toBe(false);
    expect(top.fill!.color[2]).toBeGreaterThan(0.8);
    expect(inside(top, 30, 30)).toBe(true);
    expect(inside(top, 15, 15)).toBe(false);
    // Squares keep their corners.
    expect(top.subpaths[0].anchors.filter((a) => a.kind === 'corner').length).toBe(4);
  });

  test('colour without ignore white traces the paper as the bottom shape', () => {
    const d = image(40, 40, (x, y) => (x >= 10 && x < 30 && y >= 10 && y < 30 ? [0, 0, 0] : null));
    const { specs } = traceImage(d, 40, 40, { colours: 2, ignoreWhite: false });
    expect(specs.length).toBe(2);
    expect(specs[0].fill!.color).toEqual([1, 1, 1]);
  });

  test('noise drops specks smaller than the threshold', () => {
    const d = image(40, 40, (x, y) => {
      if (x === 3 && y === 3) return [0, 0, 0]; // a 1-px speck
      if (x >= 10 && x < 30 && y >= 10 && y < 30) return [0, 0, 0];
      return null;
    });
    expect(traceImage(d, 40, 40, { mode: 'bw', noise: 0 }).specs[0].subpaths.length).toBe(2);
    expect(traceImage(d, 40, 40, { mode: 'bw', noise: 4 }).specs[0].subpaths.length).toBe(1);
  });

  test('a downsampled trace comes back at document size', () => {
    const d = image(200, 200, (x, y) => (x >= 50 && x < 150 && y >= 50 && y < 150 ? [0, 0, 0] : null));
    const { specs } = traceImage(d, 200, 200, { mode: 'bw' }, 50 * 50);
    const xs = specs[0].subpaths[0].anchors.map((a) => a.x);
    expect(Math.min(...xs)).toBeGreaterThan(46);
    expect(Math.max(...xs)).toBeLessThan(154);
    expect(Math.abs(shapeArea(specs[0]) - 10000)).toBeLessThan(400);
  });

  test('an empty (transparent) image gives nothing', () => {
    const d = new Uint8Array(30 * 30 * 4);
    expect(traceImage(d, 30, 30).specs).toEqual([]);
    expect(traceImage(d, 30, 30, { mode: 'bw' }).specs).toEqual([]);
  });

  test('timing: a 2048² six-colour picture traces in under 4 s (≈1.8 s measured)', () => {
    const w = 2048, h = 2048;
    const pal: [number, number, number][] = [[240, 240, 235], [200, 40, 40], [40, 120, 200], [30, 30, 30], [240, 200, 40], [60, 160, 80]];
    const d = image(w, h, (x, y) => {
      const v = Math.sin(x / 61) * Math.cos(y / 47) + Math.sin((x + 2 * y) / 113);
      return pal[Math.min(5, Math.max(0, Math.floor((v + 2) * 1.5)))];
    });
    const t0 = performance.now();
    const { specs, anchors } = traceImage(d, w, h, { colours: 6 });
    const ms = performance.now() - t0;
    console.log(`image trace 2048²: ${ms.toFixed(0)} ms, ${specs.length} shapes, ${anchors} anchors`);
    expect(specs.length).toBeGreaterThanOrEqual(4);
    expectWithinBudget('traceImage 2048² six colours', ms, 4000);
    // The runner's own 5 s default would cut a loaded run short before the
    // budget above is judged (7.6 s at load 15, 2026-12-18); 60 s only stops a hang.
  }, 60_000);
});

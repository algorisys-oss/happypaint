import { describe, expect, test } from 'bun:test';
import { distanceToPaper, thin, traceCenterlines } from './centerline-trace';
import type { PathSpec } from '../stroke/bezier-path';

const W = 200;
const H = 160;

/** Ink of capsules (segment + radius), and optional per-capsule radius at each end. */
function ink(caps: { a: [number, number]; b: [number, number]; r: number; r2?: number }[], rgb: [number, number, number] = [0, 0, 0]) {
  const field = new Uint8Array(W * H);
  const rgba = new Uint8Array(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let hit = false;
      for (const c of caps) {
        const [ax, ay] = c.a;
        const [bx, by] = c.b;
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
        const r = c.r + ((c.r2 ?? c.r) - c.r) * t;
        if (Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) <= r) hit = true;
      }
      if (hit) {
        field[y * W + x] = 255;
        rgba.set([rgb[0], rgb[1], rgb[2], 255], (y * W + x) * 4);
      }
    }
  }
  return { field, rgba };
}

const OPTS = { noise: 8, tolerance: 1, corner: 60 };
const trace = (caps: Parameters<typeof ink>[0], rgb?: [number, number, number]) => {
  const { field, rgba } = ink(caps, rgb);
  return traceCenterlines(field, W, H, 127.5, rgba, OPTS, 1);
};
const ends = (s: PathSpec) => {
  const a = s.subpaths[0].anchors;
  return [a[0], a[a.length - 1]];
};

describe('centre-line trace (v0.252.13)', () => {
  test('distance to paper: 0 on paper, grows inward', () => {
    const m = new Uint8Array(9 * 9);
    for (let y = 2; y <= 6; y++) for (let x = 2; x <= 6; x++) m[y * 9 + x] = 1;
    const d = distanceToPaper(m, 9, 9);
    expect(d[0]).toBe(0);
    expect(d[2 * 9 + 2]).toBe(1);
    expect(d[4 * 9 + 4]).toBe(3);
  });

  test('thinning leaves a 1 px line with two neighbours along it', () => {
    const { field } = ink([{ a: [20, 50], b: [180, 90], r: 4 }]);
    const m = Uint8Array.from(field, (v) => (v ? 1 : 0));
    const s = thin(m, W, H);
    let ends = 0;
    let junctions = 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (!s[y * W + x]) continue;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && s[(y + dy) * W + x + dx]) n++;
        if (n === 1) ends++;
        if (n >= 3) junctions++;
      }
    }
    expect(ends).toBe(2);
    expect(junctions).toBe(0);
  });

  test('a straight line becomes one open stroke along its middle, its width', () => {
    const out = trace([{ a: [20, 60], b: [180, 60], r: 2.5 }]);
    expect(out.length).toBe(1);
    const s = out[0];
    expect(s.fill).toBeUndefined();
    expect(s.subpaths[0].closed).toBe(false);
    expect(s.stroke!.size).toBeGreaterThanOrEqual(4);
    expect(s.stroke!.size).toBeLessThanOrEqual(6);
    for (const a of s.subpaths[0].anchors) expect(Math.abs(a.y - 60)).toBeLessThan(1.2);
    const [p, q] = ends(s);
    expect(Math.min(p.x, q.x)).toBeLessThan(26);
    expect(Math.max(p.x, q.x)).toBeGreaterThan(174);
    expect(s.subpaths[0].anchors.length).toBeLessThanOrEqual(4);
  });

  test('a diagonal line is one stroke too', () => {
    expect(trace([{ a: [20, 20], b: [170, 140], r: 1.5 }]).length).toBe(1);
  });

  test('a T gives the bar as one stroke and the stem ending on it', () => {
    const out = trace([{ a: [20, 30], b: [180, 30], r: 2.5 }, { a: [100, 30], b: [100, 140], r: 2.5 }]);
    expect(out.length).toBe(2);
    const bar = out.find((s) => ends(s).every((p) => Math.abs(p.y - 30) < 3))!;
    const stem = out.find((s) => s !== bar)!;
    expect(bar).toBeDefined();
    const [p, q] = ends(bar);
    expect(Math.abs(p.x - q.x)).toBeGreaterThan(150);
    expect(ends(stem).some((e) => Math.hypot(e.x - 100, e.y - 30) < 4)).toBe(true);
  });

  test('a plus gives two crossing strokes', () => {
    expect(trace([{ a: [20, 80], b: [180, 80], r: 2.5 }, { a: [100, 10], b: [100, 150], r: 2.5 }]).length).toBe(2);
  });

  test('a Y keeps three branches (none runs straight through)', () => {
    const c: [number, number] = [100, 80];
    const arm = (deg: number): [number, number] => [100 + 60 * Math.cos((deg * Math.PI) / 180), 80 + 60 * Math.sin((deg * Math.PI) / 180)];
    expect(trace([{ a: c, b: arm(-90), r: 2.5 }, { a: c, b: arm(30), r: 2.5 }, { a: c, b: arm(150), r: 2.5 }]).length).toBe(3);
  });

  test('a ring gives one closed stroke', () => {
    const caps: { a: [number, number]; b: [number, number]; r: number }[] = [];
    const N = 72;
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * 2 * Math.PI;
      const a1 = ((k + 1) / N) * 2 * Math.PI;
      caps.push({ a: [100 + 50 * Math.cos(a0), 80 + 50 * Math.sin(a0)], b: [100 + 50 * Math.cos(a1), 80 + 50 * Math.sin(a1)], r: 2.5 });
    }
    const out = trace(caps);
    expect(out.length).toBe(1);
    expect(out[0].subpaths[0].closed).toBe(true);
    for (const a of out[0].subpaths[0].anchors) expect(Math.abs(Math.hypot(a.x - 100, a.y - 80) - 50)).toBeLessThan(1.5);
  });

  test('a tapering line gets a width profile, thick end first', () => {
    const out = trace([{ a: [20, 80], b: [180, 80], r: 6, r2: 1.5 }]);
    expect(out.length).toBe(1);
    const w = out[0].stroke!.widths!;
    expect(w).toBeDefined();
    const startX = out[0].subpaths[0].anchors[0].x;
    const [first, last] = startX < 100 ? [w[0].w, w[w.length - 1].w] : [w[w.length - 1].w, w[0].w];
    expect(first).toBeGreaterThan(last * 2);
  });

  test('a speck is dropped; ink colour is kept', () => {
    expect(trace([{ a: [50, 50], b: [51, 50], r: 1 }]).length).toBe(0);
    const out = trace([{ a: [20, 60], b: [180, 60], r: 2.5 }], [20, 40, 200]);
    const c = out[0].stroke!.color;
    expect(c[2]).toBeGreaterThan(0.7);
    expect(c[0]).toBeLessThan(0.15);
  });
});
